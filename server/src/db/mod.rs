//! The SQLite file: its tables, and bringing an older one up to date.

mod legacy_habits;
mod migrations;
pub mod names;
mod tables;

use std::fs::{self, DirBuilder, OpenOptions};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::Connection;

use crate::base::{Clock, Error, Result, Store};
use jiff::tz::TimeZone;

pub use legacy_habits::{LegacyEntry, LegacyHabit, convert_legacy_habit};
pub use migrations::{FIRST_AREAS, SCHEMA_VERSION, numeric, weights_to_percentages};
pub use names::*;
pub use tables::*;

/// How long to wait for another program (an `atlas import`) that is writing.
const BUSY: Duration = Duration::from_secs(5);

/// Opens the file, creating it with its folder or upgrading it as needed.
pub fn open(path: &Path, zone: &TimeZone, clock: Clock) -> Result<Connection> {
    keep_private(path);
    let db = Connection::open(path)?;
    db.busy_timeout(BUSY)?;
    let store = Store {
        db: &db,
        zone,
        clock,
    };
    if let Some(version) = migrations::stored_version(&store)?
        && version < SCHEMA_VERSION
    {
        copy_before_upgrade(&db, path, version)?;
    }
    prepare(db, zone, clock)
}

/// Only your own user may open the file: it holds your days and the Google sign-in. SQLite gives
/// its journal the same permissions. What fails here shows as SQLite's own error when it opens.
fn keep_private(path: &Path) {
    let folder = path.parent().unwrap_or(Path::new("."));
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
        let _ = DirBuilder::new().recursive(true).mode(0o700).create(folder);
        let _ = OpenOptions::new()
            .append(true)
            .create(true)
            .mode(0o600)
            .open(path);
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    let _ = DirBuilder::new().recursive(true).create(folder);
}

/// Leaves a copy of the file as it is beside it (`atlas.db.v25`): an upgrade can't be taken back.
/// Without the copy there is no upgrade.
fn copy_before_upgrade(db: &Connection, path: &Path, version: i64) -> Result<()> {
    let beside = |ending: &str| {
        let mut name = path.as_os_str().to_owned();
        name.push(ending);
        PathBuf::from(name)
    };
    let failed = |why: &dyn std::fmt::Display| {
        Error::Conflict(format!("could not keep a copy before the upgrade: {why}"))
    };
    // Written under another name first, so half a copy never looks like a whole one.
    let half = beside(".copying");
    match fs::remove_file(&half) {
        Err(why) if why.kind() != ErrorKind::NotFound => return Err(failed(&why)),
        _ => {}
    }
    // SQLite writes into an empty file as it is, so the copy is as private as the original.
    keep_private(&half);
    let name = half
        .to_str()
        .ok_or_else(|| failed(&"its path is not text"))?;
    db.execute("VACUUM INTO ?", [name])
        .map_err(|why| failed(&why))?;
    fs::rename(&half, beside(&format!(".v{version}"))).map_err(|why| failed(&why))
}

/// An empty database that lives as long as the connection, for tests.
#[cfg(test)]
pub fn open_in_memory(zone: &TimeZone, clock: Clock) -> Result<Connection> {
    prepare(Connection::open_in_memory()?, zone, clock)
}

fn prepare(db: Connection, zone: &TimeZone, clock: Clock) -> Result<Connection> {
    db.busy_timeout(BUSY)?;
    db.set_prepared_statement_cache_capacity(256);
    db.execute_batch("PRAGMA foreign_keys = ON")?;
    migrations::upgrade(&Store {
        db: &db,
        zone,
        clock,
    })?;
    Ok(db)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn version_of(path: &Path) -> i64 {
        let db = Connection::open(path).unwrap();
        db.query_row("SELECT version FROM schema_version", [], |row| row.get(0))
            .unwrap()
    }

    #[test]
    fn an_upgrade_leaves_a_private_copy_and_a_newer_file_is_not_touched() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("atlas.db");
        let open = || super::open(&path, &TimeZone::UTC, Clock::default());
        let names = || fs::read_dir(folder.path()).unwrap().count();
        drop(open().unwrap());
        drop(open().unwrap());
        assert_eq!(names(), 1, "nothing to upgrade, nothing to copy");

        let set = |version: i64| {
            let db = Connection::open(&path).unwrap();
            db.execute("UPDATE schema_version SET version = ?", [version])
                .unwrap();
        };
        // Twice: a copy from before takes the place of the one there.
        for _ in 0..2 {
            set(25);
            drop(open().unwrap());
        }
        let copy = folder.path().join("atlas.db.v25");
        assert_eq!((version_of(&path), version_of(&copy)), (SCHEMA_VERSION, 25));
        assert_eq!(names(), 2);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&copy).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }

        set(SCHEMA_VERSION + 1);
        let refused = open().unwrap_err().to_string();
        assert!(refused.contains("newer Atlas"), "{refused}");
        assert_eq!(version_of(&path), SCHEMA_VERSION + 1);
    }
}
