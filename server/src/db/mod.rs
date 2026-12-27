//! The SQLite file: its tables, and bringing an older one up to date.

mod legacy_habits;
mod migrations;
pub mod names;
mod tables;

use std::fs::{self, DirBuilder, OpenOptions};
use std::path::Path;
use std::time::Duration;

use rusqlite::Connection;

use crate::base::{Clock, Result, Store};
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
    prepare(Connection::open(path)?, zone, clock)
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
