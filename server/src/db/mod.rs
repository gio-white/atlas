//! The SQLite file: its tables, and bringing an older one up to date.

mod legacy_habits;
mod migrations;
pub mod names;
mod tables;

use std::path::Path;
use std::time::Duration;

use rusqlite::Connection;

use crate::base::{Clock, Result, Store};
use jiff::tz::TimeZone;

pub use legacy_habits::{LegacyEntry, LegacyHabit, LegacyRule, convert_legacy_habit};
pub use migrations::{SCHEMA_VERSION, numeric, weights_to_percentages};
pub use names::*;
pub use tables::*;

/// How long to wait for another program (an `atlas import`) that is writing.
const BUSY: Duration = Duration::from_secs(5);

/// Opens the file, creating it with its folder or upgrading it as needed.
pub fn open(path: &Path, zone: &TimeZone, clock: Clock) -> Result<Connection> {
    if let Some(folder) = path.parent() {
        // A folder that cannot be made shows as SQLite's own error just below.
        let _ = std::fs::create_dir_all(folder);
    }
    prepare(Connection::open(path)?, zone, clock)
}

/// An empty database that lives as long as the connection, for tests.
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
