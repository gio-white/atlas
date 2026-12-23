//! Dates as Python ordinals (`date.toordinal()`) and instants as microseconds since 1970 UTC.
//! No time zone is read here: Python passes the instant each local day starts at, so both sides
//! share one source for clock changes.

use pyo3::exceptions::PyValueError;
use pyo3::PyResult;

const SECONDS_A_MINUTE: f64 = 60.0;
pub const HOUR_US: i64 = 3_600_000_000;
const DAY_US: i64 = 24 * HOUR_US;
/// `date(1970, 1, 1).toordinal()`.
const EPOCH_ORDINAL: i32 = 719_163;

/// `YYYY-MM-DD`, as SQLite stores a date, to its ordinal.
pub fn parse_date(text: &str) -> PyResult<i32> {
    let bytes = text.as_bytes();
    if bytes.len() < 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return Err(bad(text));
    }
    let year = digits(&bytes[0..4]).ok_or_else(|| bad(text))?;
    let month = digits(&bytes[5..7]).ok_or_else(|| bad(text))?;
    let day = digits(&bytes[8..10]).ok_or_else(|| bad(text))?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return Err(bad(text));
    }
    Ok(ordinal(year as i32, month as i32, day as i32))
}

/// `YYYY-MM-DD HH:MM:SS[.ffffff]`, UTC without a zone as SQLite stores it, to microseconds.
pub fn parse_instant(text: &str) -> PyResult<i64> {
    let day = parse_date(text)?;
    let bytes = text.as_bytes();
    if bytes.len() < 19 || bytes[13] != b':' || bytes[16] != b':' {
        return Err(bad(text));
    }
    let hour = digits(&bytes[11..13]).ok_or_else(|| bad(text))?;
    let minute = digits(&bytes[14..16]).ok_or_else(|| bad(text))?;
    let second = digits(&bytes[17..19]).ok_or_else(|| bad(text))?;
    let mut micros = 0;
    if bytes.len() > 19 {
        let fraction = &bytes[20..];
        if bytes[19] != b'.' || fraction.is_empty() || fraction.len() > 6 {
            return Err(bad(text));
        }
        micros = digits(fraction).ok_or_else(|| bad(text))?;
        for _ in fraction.len()..6 {
            micros *= 10;
        }
    }
    let seconds = ((hour * 60) + minute) * 60 + second;
    Ok(i64::from(day - EPOCH_ORDINAL) * DAY_US + seconds * 1_000_000 + micros)
}

/// Minutes between two instants, by the same steps as Python's `total_seconds() / 60`.
pub fn minutes(start: i64, end: i64) -> f64 {
    ((end - start) as f64 / 1e6) / SECONDS_A_MINUTE
}

/// 1 (Monday) to 7 (Sunday), as `date.isoweekday()`.
pub fn iso_weekday(day: i32) -> u32 {
    ((day - 1).rem_euclid(7) + 1) as u32
}

pub fn week_of(day: i32) -> (i32, i32) {
    let monday = day - (iso_weekday(day) as i32 - 1);
    (monday, monday + 6)
}

pub fn month_of(day: i32) -> (i32, i32) {
    let (year, month) = year_month(day);
    let start = ordinal(year, month, 1);
    let next = if month == 12 {
        ordinal(year + 1, 1, 1)
    } else {
        ordinal(year, month + 1, 1)
    };
    (start, next - 1)
}

/// Days from civil (Howard Hinnant's algorithm), moved to Python's ordinals.
fn ordinal(year: i32, month: i32, day: i32) -> i32 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let doy = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468 + EPOCH_ORDINAL
}

fn year_month(day: i32) -> (i32, i32) {
    let z = day - EPOCH_ORDINAL + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i32::from(month <= 2);
    (year, month)
}

fn digits(bytes: &[u8]) -> Option<i64> {
    let mut value = 0;
    for byte in bytes {
        if !byte.is_ascii_digit() {
            return None;
        }
        value = value * 10 + i64::from(byte - b'0');
    }
    Some(value)
}

fn bad(text: &str) -> pyo3::PyErr {
    PyValueError::new_err(format!("not a stored date or time: {text:?}"))
}
