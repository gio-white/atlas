//! Reading and writing rows. `table!` turns a struct into a table's rows; `Store` runs the
//! statements and knows the time, so no rule asks the system for either.

use jiff::Timestamp;
use jiff::civil::DateTime;
use jiff::tz::TimeZone;
use rusqlite::{Connection, OptionalExtension, Params, ToSql, params_from_iter};
use serde_json::Map;

use super::instant::DAY_US;
use super::{Day, Error, Instant, Issue, Result, Value, minutes_between};

pub type Row<'a> = rusqlite::Row<'a>;

/// A stored row with an `id`. Implemented by `table!`.
pub trait Table: Sized {
    const NAME: &'static str;
    /// Every column but `id`.
    const COLUMNS: &'static [&'static str];
    fn read(row: &Row<'_>) -> rusqlite::Result<Self>;
    fn values(&self) -> Vec<&dyn ToSql>;
    /// Its columns by name, as an export writes them.
    fn to_fields(&self) -> Map<String, Value>;
    /// A new row from columns by name. One that can be empty may be left out.
    fn from_fields(fields: &Map<String, Value>) -> Result<Self, Issue>;
    fn id(&self) -> i64;
    fn set_id(&mut self, id: i64);
}

/// Declares a table: a struct with an `id` and a field per column, in the column's type.
macro_rules! table {
    ($($(#[$note:meta])* $name:ident = $table:literal { $($(#[$inner:meta])* $field:ident: $type:ty),+ $(,)? })+) => {$(
        $(#[$note])*
        #[derive(Clone, Debug)]
        pub struct $name { pub id: i64, $($(#[$inner])* pub $field: $type),+ }

        impl $crate::base::Table for $name {
            const NAME: &'static str = $table;
            const COLUMNS: &'static [&'static str] = &[$(stringify!($field)),+];

            fn read(row: &$crate::base::Row<'_>) -> rusqlite::Result<Self> {
                let mut at = 0;
                let id = row.get(at)?;
                Ok(Self { id, $($field: { at += 1; row.get(at)? }),+ })
            }

            fn values(&self) -> Vec<&dyn rusqlite::ToSql> {
                vec![$(&self.$field),+]
            }

            fn to_fields(&self) -> serde_json::Map<String, $crate::base::Value> {
                let mut fields = serde_json::Map::new();
                fields.insert("id".into(), self.id.into());
                $(fields.insert(stringify!($field).into(), serde_json::json!(self.$field));)+
                fields
            }

            fn from_fields(
                fields: &serde_json::Map<String, $crate::base::Value>,
            ) -> Result<Self, $crate::base::Issue> {
                Ok(Self { id: 0, $($field: $crate::base::column(fields, stringify!($field))?),+ })
            }

            fn id(&self) -> i64 { self.id }
            fn set_id(&mut self, id: i64) { self.id = id; }
        }
    )+};
}
pub(crate) use table;

/// What time it is. Tests hold it still.
#[derive(Clone, Copy, Debug, Default)]
pub struct Clock(pub Option<Instant>);

impl Clock {
    pub fn now(self) -> Instant {
        self.0
            .unwrap_or_else(|| Instant(Timestamp::now().as_microsecond()))
    }
}

/// The database, the clock, and the time zone your days are in.
pub struct Store<'a> {
    pub db: &'a Connection,
    pub zone: &'a TimeZone,
    pub clock: Clock,
}

impl Store<'_> {
    pub fn now(&self) -> Instant {
        self.clock.now()
    }

    pub fn today(&self) -> Day {
        self.day_of(self.now())
    }

    /// The local day an instant falls on.
    pub fn day_of(&self, instant: Instant) -> Day {
        self.local(instant).0
    }

    /// The local day and the minutes since its midnight, as a clock shows them.
    pub fn local(&self, instant: Instant) -> (Day, f64) {
        let (day, past) = self.wall(instant);
        (day, (past / 1_000_000) as f64 / 60.0)
    }

    /// The local day and the microseconds since its midnight, as a clock shows them.
    fn wall(&self, instant: Instant) -> (Day, i64) {
        wall(self.zone, instant)
    }

    /// A span cut at each local hour: (day, hour, minutes). It is cut in UTC, so the night the
    /// clocks change counts the minutes that passed, not those the clock on the wall skipped
    /// or repeated.
    pub fn hours(&self, start: Instant, end: Instant) -> Vec<(Day, usize, f64)> {
        const HOUR_US: i64 = 3_600_000_000;
        let mut cuts = Vec::new();
        if end <= start {
            return cuts;
        }
        let mut hour = Instant(start.0 - self.wall(start).1 % HOUR_US);
        while hour < end {
            let next = Instant(hour.0 + HOUR_US);
            let (day, past) = self.wall(hour);
            let minutes = minutes_between(hour.max(start), next.min(end));
            cuts.push((day, (past / HOUR_US) as usize, minutes));
            hour = next;
        }
        cuts
    }

    /// The instant a local day starts at.
    pub fn midnight(&self, day: Day) -> Instant {
        self.at(day, 0)
    }

    /// `minute` minutes after midnight on the clock of a local day. A time the clocks skip is
    /// moved on by what they skip; one that comes twice is the first.
    pub fn at(&self, day: Day, minute: i64) -> Instant {
        from_wall(self.zone, day.utc(minute))
    }

    /// The first instant of `start` and the first one after `end`.
    pub fn span(&self, start: Day, end: Day) -> (Instant, Instant) {
        (self.midnight(start), self.midnight(end + 1))
    }

    /// Runs `work` so that, when it fails, only its own writes are undone.
    pub fn attempt<T>(&self, work: impl FnOnce() -> Result<T>) -> Result<T> {
        self.db.execute_batch("SAVEPOINT attempt")?;
        let done = work();
        if done.is_err() {
            self.db.execute_batch("ROLLBACK TO attempt")?;
        }
        self.db.execute_batch("RELEASE attempt")?;
        done
    }

    /// What `work` would do: all of its writes are undone.
    pub fn pretend<T>(&self, work: impl FnOnce() -> Result<T>) -> Result<T> {
        self.db.execute_batch("SAVEPOINT pretend")?;
        let done = work();
        self.db
            .execute_batch("ROLLBACK TO pretend; RELEASE pretend")?;
        done
    }

    /// The rows of a table that `rest` (`WHERE … ORDER BY …`) picks.
    pub fn rows<T: Table>(&self, rest: &str, params: impl Params) -> Result<Vec<T>> {
        let mut statement = self.db.prepare_cached(&select::<T>(rest))?;
        let rows = statement.query_map(params, T::read)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn first<T: Table>(&self, rest: &str, params: impl Params) -> Result<Option<T>> {
        let mut statement = self.db.prepare_cached(&select::<T>(rest))?;
        Ok(statement.query_row(params, T::read).optional()?)
    }

    pub fn find<T: Table>(&self, id: i64) -> Result<Option<T>> {
        self.first("WHERE id = ?", [id])
    }

    /// The row with this id, or a 404 naming the table.
    pub fn need<T: Table>(&self, id: i64) -> Result<T> {
        self.find(id)?.ok_or_else(|| Error::no_id(T::NAME, id))
    }

    pub fn by_slug<T: Table>(&self, slug: &str) -> Result<Option<T>> {
        self.first("WHERE slug = ?", [slug])
    }

    /// The row with this slug, or a 404 naming the table.
    pub fn need_slug<T: Table>(&self, slug: &str) -> Result<T> {
        self.by_slug(slug)?
            .ok_or_else(|| Error::no_slug(T::NAME, slug))
    }

    /// Refuses a slug the table already has.
    pub fn free_slug<T: Table>(&self, slug: &str) -> Result<()> {
        match self.by_slug::<T>(slug)? {
            Some(_) => Err(Error::exists(T::NAME, slug)),
            None => Ok(()),
        }
    }

    /// Values a query picks, read by `read`.
    pub fn query<T>(
        &self,
        sql: &str,
        params: impl Params,
        read: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
    ) -> Result<Vec<T>> {
        let mut statement = self.db.prepare_cached(sql)?;
        let rows = statement.query_map(params, read)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn run(&self, sql: &str, params: impl Params) -> Result<usize> {
        Ok(self.db.prepare_cached(sql)?.execute(params)?)
    }

    /// Adds a row. An `id` of 0 takes the next one; any other is kept.
    pub fn insert<T: Table>(&self, row: &mut T) -> Result<()> {
        let id = row.id();
        let mut values = row.values();
        let mut columns: Vec<String> = T::COLUMNS
            .iter()
            .map(|name| format!("\"{name}\""))
            .collect();
        if id != 0 {
            values.push(&id);
            columns.push("id".into());
        }
        let marks = vec!["?"; columns.len()].join(", ");
        self.run(
            &format!(
                "INSERT INTO {} ({}) VALUES ({marks})",
                T::NAME,
                columns.join(", ")
            ),
            params_from_iter(values),
        )?;
        if id == 0 {
            row.set_id(self.db.last_insert_rowid());
        }
        Ok(())
    }

    /// `insert`, giving the row back with its id.
    pub fn add<T: Table>(&self, mut row: T) -> Result<T> {
        self.insert(&mut row)?;
        Ok(row)
    }

    /// Writes every column of a row that is already there.
    pub fn save<T: Table>(&self, row: &T) -> Result<()> {
        let columns: Vec<String> = T::COLUMNS
            .iter()
            .map(|name| format!("\"{name}\" = ?"))
            .collect();
        let id = row.id();
        let mut values = row.values();
        values.push(&id);
        self.run(
            &format!("UPDATE {} SET {} WHERE id = ?", T::NAME, columns.join(", ")),
            params_from_iter(values),
        )?;
        Ok(())
    }

    pub fn delete<T: Table>(&self, id: i64) -> Result<()> {
        self.run(&format!("DELETE FROM {} WHERE id = ?", T::NAME), [id])?;
        Ok(())
    }
}

fn select<T: Table>(rest: &str) -> String {
    let mut sql = format!("SELECT {0}.id", T::NAME);
    for column in T::COLUMNS {
        sql.push_str(&format!(", {}.\"{column}\"", T::NAME));
    }
    format!("{sql} FROM {} {rest}", T::NAME)
}

/// The local day an instant falls on.
pub fn local_day(zone: &TimeZone, instant: Instant) -> Day {
    wall(zone, instant).0
}

/// A date and time as text. Without an offset it is the time on the clock in `zone`.
pub fn local_instant(zone: &TimeZone, text: &str) -> Option<Instant> {
    match Instant::parse_wall(text)? {
        (wall, None) => Some(from_wall(zone, wall)),
        (wall, Some(offset)) => Some(Instant(wall.0 - offset)),
    }
}

/// The local day and the microseconds since its midnight, as a clock shows them.
fn wall(zone: &TimeZone, instant: Instant) -> (Day, i64) {
    let shift = zone.to_offset(timestamp(instant)).seconds();
    let wall = instant.0 + i64::from(shift) * 1_000_000;
    (Day(wall.div_euclid(DAY_US) as i32), wall.rem_euclid(DAY_US))
}

/// The instant a clock shows `wall`, which is written as if it were UTC.
fn from_wall(zone: &TimeZone, wall: Instant) -> Instant {
    let (day, hour, minute, second, micros) = wall.fields();
    let (year, month, date) = day.parts();
    let local = DateTime::new(
        year as i16,
        month as i8,
        date as i8,
        hour as i8,
        minute as i8,
        second as i8,
        micros as i32 * 1000,
    );
    local
        .ok()
        .and_then(|local| {
            let found = zone.to_ambiguous_timestamp(local).compatible().ok()?;
            Some(Instant(found.as_microsecond()))
        })
        // Only the first and last days of the calendar have no instant in every zone.
        .unwrap_or(wall)
}

fn timestamp(instant: Instant) -> Timestamp {
    Timestamp::from_microsecond(instant.0).unwrap_or(if instant.0 < 0 {
        Timestamp::MIN
    } else {
        Timestamp::MAX
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rome<T>(work: impl FnOnce(&Store<'_>) -> T) -> T {
        let db = Connection::open_in_memory().unwrap();
        let zone = TimeZone::get("Europe/Rome").unwrap();
        work(&Store {
            db: &db,
            zone: &zone,
            clock: Clock(Instant::parse("2026-12-23T23:30:00Z")),
        })
    }

    #[test]
    fn days_follow_the_time_zone() {
        rome(|store| {
            assert_eq!(store.today().to_string(), "2026-12-24");
            assert_eq!(store.local(store.now()).1, 30.0);
            let day = |text| Day::parse(text).unwrap();
            assert_eq!(
                store.midnight(day("2026-07-01")).to_string(),
                "2026-06-30T22:00:00Z"
            );
            // 23 and 25 hours: the clocks change.
            let (start, end) = store.span(day("2026-03-29"), day("2026-03-29"));
            assert_eq!(super::super::minutes_between(start, end), 23.0 * 60.0);
            let (start, end) = store.span(day("2026-10-25"), day("2026-10-25"));
            assert_eq!(super::super::minutes_between(start, end), 25.0 * 60.0);
            for (text, instant) in [
                ("2026-12-23 07:00:05 +0100", "2026-12-23T06:00:05Z"),
                ("2026-12-23T07:00:05", "2026-12-23T06:00:05Z"),
                ("2026-12-23", "2026-12-22T23:00:00Z"),
            ] {
                let read = local_instant(store.zone, text).unwrap();
                assert_eq!(read.to_string(), instant);
            }
            // 02:30 does not exist on the spring day; it comes twice on the autumn one.
            assert_eq!(
                store.at(day("2026-03-29"), 150).to_string(),
                "2026-03-29T01:30:00Z"
            );
            assert_eq!(
                store.at(day("2026-10-25"), 150).to_string(),
                "2026-10-25T00:30:00Z"
            );
        });
    }
}
