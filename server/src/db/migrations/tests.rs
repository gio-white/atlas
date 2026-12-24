//! Databases as earlier versions of Atlas left them (`tests/upgrades/vNN.sql`, by schema
//! version), upgraded, against what they held after the same upgrade by the server Atlas had
//! before this one (`vNN.txt`). `UPDATE_UPGRADES=1 cargo test upgrades` writes that again.

use std::path::Path;

use jiff::tz::TimeZone;
use rusqlite::Connection;
use rusqlite::types::ValueRef;

use super::*;
use crate::base::{Clock, Instant};

/// Every table that holds something, but for the version, as "table: column=value, ...".
fn contents(db: &Connection) -> String {
    let mut text = String::new();
    let names = "SELECT name FROM sqlite_master WHERE type = 'table'
                 AND name <> 'schema_version' ORDER BY name";
    let mut names = db.prepare(names).unwrap();
    let names = names.query_map([], |row| row.get(0)).unwrap();
    for table in names.map(Result::<String, _>::unwrap) {
        let mut rows = db.prepare(&format!("SELECT * FROM {table}")).unwrap();
        let columns: Vec<String> = rows.column_names().map(str::to_owned).collect();
        let mut rows = rows.query([]).unwrap();
        while let Some(row) = rows.next().unwrap() {
            let shown = columns.iter().enumerate().filter_map(|(at, column)| {
                let value = match row.get_ref(at).unwrap() {
                    ValueRef::Null => return None,
                    ValueRef::Text(text) => String::from_utf8_lossy(text).into_owned(),
                    ValueRef::Integer(number) => number.to_string(),
                    ValueRef::Real(number) => number.to_string(),
                    ValueRef::Blob(bytes) => format!("{} bytes", bytes.len()),
                };
                Some(format!("{column}={value}"))
            });
            let shown: Vec<String> = shown.collect();
            text += &format!("{table}: {}\n", shown.join(", "));
        }
    }
    text
}

#[test]
fn upgrades_from_every_shape_the_database_had() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/upgrades");
    let clock = Clock(Instant::parse("2026-12-24T12:00:00Z"));
    let zone = TimeZone::get("Europe/Rome").unwrap();
    for version in ["v04", "v08", "v09", "v10", "v11", "v12", "v14", "v19"] {
        let old = std::fs::read_to_string(folder.join(format!("{version}.sql"))).unwrap();
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("PRAGMA foreign_keys = OFF").unwrap();
        db.execute_batch(&old).unwrap();
        let store = Store {
            db: &db,
            zone: &zone,
            clock,
        };
        upgrade(&store).unwrap();
        assert_eq!(stored_version(&store).unwrap(), Some(SCHEMA_VERSION));
        let is = contents(&db);
        let file = folder.join(format!("{version}.txt"));
        if std::env::var_os("UPDATE_UPGRADES").is_some() {
            std::fs::write(&file, &is).unwrap();
        }
        let was = std::fs::read_to_string(&file).unwrap();
        assert_eq!(is, was, "{version}");
        // Opening it again changes nothing.
        upgrade(&store).unwrap();
        assert_eq!(contents(&db), is, "{version}, opened again");
    }
}
