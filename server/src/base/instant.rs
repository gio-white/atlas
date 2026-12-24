//! Days and instants. An instant is UTC, in storage and over the API; a day is a local date.
//! Turning one into the other takes the time zone, which `Store` holds.

use std::fmt::{self, Display};
use std::ops::{Add, Sub};

use rusqlite::ToSql;
use rusqlite::types::{Assign, FromSql, FromSqlError, FromSqlResult, ValueRef};
use serde::{Serialize, Serializer};

use super::{Field, Issue, Value, names};

pub const MINUTES_A_DAY: f64 = 1440.0;
pub const DAY_US: i64 = 86_400_000_000;

names! {
    Period { Day = "day", Week = "week", Month = "month" }
}

impl Period {
    /// The first and last day of the day, Monday–Sunday week, or calendar month holding `day`.
    pub fn around(self, day: Day) -> (Day, Day) {
        match self {
            Self::Day => (day, day),
            Self::Week => {
                let monday = day - (day.weekday() - 1);
                (monday, monday + 6)
            }
            Self::Month => {
                let (year, month, _) = day.parts();
                let next = if month == 12 {
                    Day::from_parts(year + 1, 1, 1)
                } else {
                    Day::from_parts(year, month + 1, 1)
                };
                (Day::from_parts(year, month, 1), next - 1)
            }
        }
    }
}

/// A local date, as days since 1970-01-01.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Day(pub i32);

impl Day {
    /// Days from civil (Howard Hinnant's algorithm). The parts must name a real date.
    pub fn from_parts(year: i32, month: i32, day: i32) -> Self {
        let y = if month <= 2 { year - 1 } else { year };
        let era = y.div_euclid(400);
        let yoe = y.rem_euclid(400);
        let doy = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        Self(era * 146_097 + doe - 719_468)
    }

    /// (year, month, day).
    pub fn parts(self) -> (i32, i32, i32) {
        let z = self.0 + 719_468;
        let era = z.div_euclid(146_097);
        let doe = z.rem_euclid(146_097);
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let month = if mp < 10 { mp + 3 } else { mp - 9 };
        (
            yoe + era * 400 + i32::from(month <= 2),
            month,
            doy - (153 * mp + 2) / 5 + 1,
        )
    }

    /// 1 (Monday) to 7 (Sunday).
    pub fn weekday(self) -> i32 {
        (self.0 + 3).rem_euclid(7) + 1
    }

    /// `YYYY-MM-DD`.
    pub fn parse(text: &str) -> Option<Self> {
        let bytes = text.as_bytes();
        if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
            return None;
        }
        let year = digits(&bytes[..4])? as i32;
        let month = digits(&bytes[5..7])? as i32;
        let day = digits(&bytes[8..])? as i32;
        if year < 1 || !(1..=12).contains(&month) || day < 1 {
            return None;
        }
        let found = Self::from_parts(year, month, day);
        (found.parts() == (year, month, day)).then_some(found)
    }

    /// The moment `minutes` after its midnight in UTC.
    pub fn utc(self, minutes: i64) -> Instant {
        Instant(i64::from(self.0) * DAY_US).plus_minutes(minutes)
    }

    /// Every day from this one to `last`, both included.
    pub fn to(self, last: Self) -> impl DoubleEndedIterator<Item = Self> + ExactSizeIterator {
        (self.0..last.0.max(self.0 - 1) + 1).map(Self)
    }
}

impl Add<i32> for Day {
    type Output = Self;
    fn add(self, days: i32) -> Self {
        Self(self.0.saturating_add(days))
    }
}

impl Sub<i32> for Day {
    type Output = Self;
    fn sub(self, days: i32) -> Self {
        Self(self.0.saturating_sub(days))
    }
}

impl Sub for Day {
    type Output = i32;
    fn sub(self, other: Self) -> i32 {
        self.0 - other.0
    }
}

impl Display for Day {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (year, month, day) = self.parts();
        write!(out, "{year:04}-{month:02}-{day:02}")
    }
}

/// A moment, as microseconds since 1970 UTC.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Instant(pub i64);

impl Instant {
    /// `YYYY-MM-DD[T ]HH:MM[:SS[.ffffff]]` with an optional `Z` or offset; without one it is
    /// UTC. A date alone is its midnight.
    pub fn parse(text: &str) -> Option<Self> {
        let (wall, offset) = Self::parse_wall(text)?;
        Some(Self(wall.0 - offset.unwrap_or(0)))
    }

    /// The time as written, as if it were UTC, and its offset in microseconds if it has one.
    pub fn parse_wall(text: &str) -> Option<(Self, Option<i64>)> {
        let day = Day::parse(text.get(..10)?)?;
        let start = i64::from(day.0) * DAY_US;
        let rest = &text[10..];
        if rest.is_empty() {
            return Some((Self(start), None));
        }
        let rest = rest.strip_prefix(['T', 't', ' ', '_'])?;
        let (clock, offset) = match rest.find(['Z', 'z', '+', '-']) {
            None => (rest, None),
            Some(at) if matches!(rest.as_bytes()[at], b'Z' | b'z') => {
                (rest[at + 1..].is_empty().then_some(&rest[..at])?, Some(0))
            }
            Some(at) => {
                let digits_only = rest[at + 1..].replace(':', "");
                let (hours, minutes) = match digits_only.len() {
                    2 => (digits(digits_only.as_bytes())?, 0),
                    4 => (
                        digits(&digits_only.as_bytes()[..2])?,
                        digits(&digits_only.as_bytes()[2..])?,
                    ),
                    _ => return None,
                };
                if hours > 23 || minutes > 59 {
                    return None;
                }
                let size = (hours * 60 + minutes) * 60_000_000;
                let west = rest.as_bytes()[at] == b'-';
                (&rest[..at], Some(if west { -size } else { size }))
            }
        };
        Some((Self(start + clock_micros(clock.trim_end())?), offset))
    }

    /// The text SQLite holds: UTC without saying so, always with microseconds.
    pub fn stored(self) -> String {
        let (day, hour, minute, second, micros) = self.fields();
        format!("{day} {hour:02}:{minute:02}:{second:02}.{micros:06}")
    }

    pub fn plus_minutes(self, minutes: i64) -> Self {
        Self(self.0 + minutes * 60_000_000)
    }

    /// UTC day, hour, minute, second, microsecond.
    pub fn fields(self) -> (Day, i64, i64, i64, i64) {
        let day = Day(self.0.div_euclid(DAY_US) as i32);
        let left = self.0.rem_euclid(DAY_US);
        let seconds = left / 1_000_000;
        (
            day,
            seconds / 3600,
            seconds / 60 % 60,
            seconds % 60,
            left % 1_000_000,
        )
    }
}

/// ISO 8601 with `Z`; the fraction only when there is one.
impl Display for Instant {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (day, hour, minute, second, micros) = self.fields();
        write!(out, "{day}T{hour:02}:{minute:02}:{second:02}")?;
        if micros != 0 {
            write!(out, ".{micros:06}")?;
        }
        out.write_str("Z")
    }
}

pub fn minutes_between(start: Instant, end: Instant) -> f64 {
    ((end.0 - start.0) as f64 / 1e6) / 60.0
}

/// `HH:MM[:SS[.ffffff]]` in microseconds after midnight.
fn clock_micros(text: &str) -> Option<i64> {
    let (clock, fraction) = match text.split_once(['.', ',']) {
        Some((clock, fraction)) => (clock, Some(fraction)),
        None => (text, None),
    };
    let mut parts = clock.split(':');
    let mut two = || {
        parts
            .next()
            .filter(|part| part.len() == 2)
            .and_then(|part| digits(part.as_bytes()))
    };
    let (hour, minute) = (two()?, two()?);
    let second = if clock.len() > 5 { two()? } else { 0 };
    if parts.next().is_some() || hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    let micros = match fraction {
        None => 0,
        Some(_) if clock.len() < 8 => return None,
        Some(fraction) if fraction.is_empty() || fraction.len() > 9 => return None,
        Some(fraction) => {
            digits(fraction.as_bytes())?;
            digits(format!("{fraction:0<6}").get(..6)?.as_bytes())?
        }
    };
    Some(((hour * 60 + minute) * 60 + second) * 1_000_000 + micros)
}

fn digits(bytes: &[u8]) -> Option<i64> {
    let mut value = 0;
    for byte in bytes {
        if !byte.is_ascii_digit() {
            return None;
        }
        value = value * 10 + i64::from(byte - b'0');
    }
    (!bytes.is_empty()).then_some(value)
}

/// A time on the clock, without a day, in microseconds after midnight.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct TimeText(pub i64);

impl TimeText {
    pub fn of(hour: i64, minute: i64) -> Self {
        Self((hour * 60 + minute) * 60_000_000)
    }

    pub fn parse(text: &str) -> Option<Self> {
        clock_micros(text.strip_suffix('Z').unwrap_or(text)).map(Self)
    }

    pub fn minutes(self) -> i64 {
        self.0 / 60_000_000
    }
}

/// `HH:MM:SS`; the fraction only when there is one.
impl Display for TimeText {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        let text = Instant(self.0).to_string();
        out.write_str(text[11..].trim_end_matches('Z'))
    }
}

impl ToSql for TimeText {
    fn to_sql(&self, to: Assign<'_>) -> rusqlite::Result<()> {
        to.assign_transient_text(&Instant(self.0).stored()[11..])
    }
}

impl FromSql for TimeText {
    fn column_result(value: ValueRef<'_>) -> FromSqlResult<Self> {
        let text = value.as_str()?;
        Self::parse(text)
            .ok_or_else(|| FromSqlError::Other(format!("not a clock time: {text}").into()))
    }
}

impl Field for TimeText {
    fn read(value: &Value) -> Result<Self, Issue> {
        value
            .as_str()
            .and_then(Self::parse)
            .ok_or_else(|| Issue::new("time_parsing", "Input should be in a valid time format"))
    }
}

macro_rules! sent_as_text {
    ($($name:ident),+) => {$(
        impl Serialize for $name {
            fn serialize<S: Serializer>(&self, out: S) -> Result<S::Ok, S::Error> {
                out.collect_str(self)
            }
        }
    )+};
}
sent_as_text!(Day, Instant, TimeText);

impl ToSql for Day {
    fn to_sql(&self, to: Assign<'_>) -> rusqlite::Result<()> {
        to.assign_transient_text(self.to_string())
    }
}

impl FromSql for Day {
    fn column_result(value: ValueRef<'_>) -> FromSqlResult<Self> {
        let text = value.as_str()?;
        Self::parse(text).ok_or_else(|| FromSqlError::Other(format!("not a date: {text}").into()))
    }
}

impl ToSql for Instant {
    fn to_sql(&self, to: Assign<'_>) -> rusqlite::Result<()> {
        to.assign_transient_text(self.stored())
    }
}

impl FromSql for Instant {
    fn column_result(value: ValueRef<'_>) -> FromSqlResult<Self> {
        let text = value.as_str()?;
        Self::parse(text).ok_or_else(|| FromSqlError::Other(format!("not a time: {text}").into()))
    }
}

/// A year typed halfway (0202 for 2026) or a mistake such as 20026 is refused: worked with, it
/// would have every view count through centuries of days.
fn in_range(day: Day) -> Result<(), Issue> {
    if (1900..=2199).contains(&day.parts().0) {
        return Ok(());
    }
    Err(Issue::new(
        "out_of_range",
        "the year must be from 1900 to 2199",
    ))
}

impl Field for Day {
    fn read(value: &Value) -> Result<Self, Issue> {
        let day = value.as_str().and_then(Self::parse).ok_or_else(|| {
            Issue::new("date_from_datetime_parsing", "Input should be a valid date")
        })?;
        in_range(day)?;
        Ok(day)
    }
}

impl Field for Instant {
    fn read(value: &Value) -> Result<Self, Issue> {
        let moment = value
            .as_str()
            .and_then(Self::parse)
            .ok_or_else(|| Issue::new("datetime_parsing", "Input should be a valid datetime"))?;
        in_range(moment.fields().0)?;
        Ok(moment)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days() {
        let day = Day::parse("2026-12-24").unwrap();
        assert_eq!(day.to_string(), "2026-12-24");
        assert_eq!(day.weekday(), 4);
        assert_eq!((day + 8).to_string(), "2027-01-01");
        let (start, end) = Period::Week.around(day);
        assert_eq!(
            (start.to_string(), end.to_string()),
            ("2026-12-21".into(), "2026-12-27".into())
        );
        let (start, end) = Period::Month.around(Day::parse("2028-02-10").unwrap());
        assert_eq!(end - start, 28);
        for bad in [
            "2026-02-29",
            "2026-13-01",
            "2026-1-01",
            "0000-01-01",
            "2026-01-00",
            "",
        ] {
            assert_eq!(Day::parse(bad), None, "{bad}");
        }
        assert_eq!(day.to(day - 3).count(), 0);
        assert_eq!(day.to(day + 2).count(), 3);
    }

    #[test]
    fn instants() {
        let same = Instant::parse("2026-12-24T01:30:00Z").unwrap();
        for text in [
            "2026-12-24T02:30:00+01:00",
            "2026-12-24 01:30:00.000000",
            "2026-12-24T01:30",
            "2026-12-23T20:30:00-0500",
            "2026-12-24T01:30:00.000Z",
        ] {
            assert_eq!(Instant::parse(text), Some(same), "{text}");
        }
        assert_eq!(same.to_string(), "2026-12-24T01:30:00Z");
        assert_eq!(same.stored(), "2026-12-24 01:30:00.000000");
        assert_eq!(
            Instant(same.0 + 5).to_string(),
            "2026-12-24T01:30:00.000005Z"
        );
        for bad in [
            "2026-12-24T25:00",
            "2026-12-24T1:00",
            "2026-12-24T01:00:00Zx",
            "x",
        ] {
            assert_eq!(Instant::parse(bad), None, "{bad}");
        }
        assert_eq!(Instant(-1).stored(), "1969-12-31 23:59:59.999999");
    }
}
