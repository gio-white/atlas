//! Reading a delivery: docs/data-sources/phone-format.md. Each record is read on its own, and
//! what is wrong with one is said in words, for you to fix.

use jiff::tz::TimeZone;

use super::apps::{AppMinutes, ScreenDay, read_line, total_by_app};
use super::nights::{Piece, PieceKind};
use crate::base::*;
use crate::db::*;
use crate::health::{Figure, Workout};

const FORMAT_VERSION: f64 = 1.0;
const DEFAULT_DEVICE: &str = "iPhone";
const SENDER_MOST: usize = 60;
const SECTIONS: [&str; 6] = ["format", "sender", "sleep", "days", "workouts", "screen"];

type Record = serde_json::Map<String, Value>;
/// What is wrong with a record, in words.
type Read<T> = std::result::Result<T, String>;

#[derive(Debug, Default)]
pub struct Delivery {
    pub sender: String,
    pub pieces: Vec<Piece>,
    pub figures: Vec<Figure>,
    pub workouts: Vec<Workout>,
    pub screen: Vec<ScreenDay>,
    pub problems: Vec<String>,
}

pub struct Reader<'a> {
    pub zone: &'a TimeZone,
    pub now: Instant,
}

impl Reader<'_> {
    pub fn delivery(&self, body: &[u8]) -> Result<Delivery> {
        let not_json = |_| Error::invalid("the delivery is not JSON");
        let sent: Value = serde_json::from_slice(&with_line_breaks(body)).map_err(not_json)?;
        let Value::Object(mut sent) = sent else {
            return Err(Error::invalid("the delivery must be a JSON object"));
        };
        if sent.get("format").and_then(Value::as_f64) != Some(FORMAT_VERSION) {
            return Err(Error::invalid(r#"the delivery needs "format": 1"#));
        }
        let mut problems = Vec::new();
        let sender = optional_text(&sent, "sender");
        let sender: String = sender
            .unwrap_or(DEFAULT_DEVICE)
            .chars()
            .take(SENDER_MOST)
            .collect();
        let mut unknown: Vec<&String> = sent
            .keys()
            .filter(|name| !SECTIONS.contains(&name.as_str()))
            .collect();
        unknown.sort();
        for name in unknown {
            problems.push(format!("{name}: Atlas doesn't know this section"));
        }
        Ok(Delivery {
            sender,
            pieces: section(&mut sent, "sleep", &mut problems, |item| self.piece(item)),
            figures: section(&mut sent, "days", &mut problems, |item| self.figure(item)),
            workouts: section(&mut sent, "workouts", &mut problems, |item| {
                self.workout(item)
            }),
            screen: section(&mut sent, "screen", &mut problems, |item| {
                self.screen_day(item)
            }),
            problems,
        })
    }

    fn piece(&self, item: &Record) -> Read<Piece> {
        let (started_at, ended_at) = self.interval(text(item, "start")?, text(item, "end")?)?;
        Ok(Piece {
            kind: PieceKind::read(text(item, "stage")?)?,
            started_at,
            ended_at,
            device: optional_text(item, "device").unwrap_or_default().into(),
        })
    }

    fn figure(&self, item: &Record) -> Read<Figure> {
        let name = text(item, "kind")?;
        let kind = HealthKind::of(name).ok_or_else(|| format!("unknown kind {}", quoted(name)))?;
        Ok(Figure {
            kind,
            day: self.day(item)?,
            value: kind.convert(number(item, "value")?, optional_text(item, "unit"))?,
        })
    }

    fn workout(&self, item: &Record) -> Read<Workout> {
        let (started_at, ended_at) = self.interval(text(item, "start")?, text(item, "end")?)?;
        Ok(Workout {
            activity: activity_name(text(item, "activity")?)?,
            started_at,
            ended_at,
            energy_kcal: optional_number(item, "energy_kcal")?,
            distance_km: optional_number(item, "distance_km")?,
        })
    }

    /// The day's apps, as `apps` or as the `lines` Apple's own Shortcuts action writes.
    fn screen_day(&self, item: &Record) -> Read<ScreenDay> {
        let apps = if let Some(lines) = optional_text(item, "lines") {
            lines
                .split([
                    '\n', '\r', '\u{b}', '\u{c}', '\u{85}', '\u{2028}', '\u{2029}',
                ])
                .filter(|line| !line.trim().is_empty())
                .map(read_line)
                .collect::<Read<Vec<_>>>()?
        } else {
            let listed = item.get("apps").and_then(Value::as_array);
            let listed: Option<Vec<&Record>> =
                listed.and_then(|apps| apps.iter().map(Value::as_object).collect());
            listed
                .ok_or("it needs a list of apps")?
                .into_iter()
                .map(|app| {
                    Ok(AppMinutes {
                        name: text(app, "name")?.into(),
                        minutes: number(app, "minutes")?,
                    })
                })
                .collect::<Read<Vec<_>>>()?
        };
        let apps = total_by_app(apps)?;
        if apps.is_empty() {
            return Err("it has no app with any time, so the day was left as it was".into());
        }
        Ok(ScreenDay {
            day: self.day(item)?,
            device: optional_text(item, "device")
                .unwrap_or(DEFAULT_DEVICE)
                .into(),
            apps,
        })
    }

    /// A start and an end, when they can be right.
    pub fn interval(&self, start: &str, end: &str) -> Read<(Instant, Instant)> {
        let (start, end) = (self.instant(start)?, self.instant(end)?);
        if end <= start {
            return Err("it ends before it starts".into());
        }
        if minutes_between(start, end) > MINUTES_A_DAY {
            return Err("it is longer than a day".into());
        }
        if minutes_between(self.now, end) > MINUTES_A_DAY {
            return Err("it is in the future".into());
        }
        Ok((start, end))
    }

    fn instant(&self, text: &str) -> Read<Instant> {
        local_instant(self.zone, text.trim())
            .ok_or_else(|| format!("{} is not a date and time", quoted(text)))
    }

    /// A local day, given as a day or as any moment in it.
    fn day(&self, item: &Record) -> Read<Day> {
        let text = text(item, "day")?;
        let day = match Day::parse(text) {
            Some(day) => day,
            None => self.day_of(self.instant(text)?),
        };
        // A day of grace: the phone may be a time zone ahead of Atlas.
        if day > self.day_of(self.now) + 1 {
            return Err("it is in the future".into());
        }
        Ok(day)
    }

    pub fn day_of(&self, instant: Instant) -> Day {
        local_day(self.zone, instant)
    }
}

/// Every record of a section that can be read; the others are named in `problems`.
fn section<T>(
    sent: &mut Record,
    name: &str,
    problems: &mut Vec<String>,
    read: impl Fn(&Record) -> Read<T>,
) -> Vec<T> {
    let items = match sent.shift_remove(name) {
        None | Some(Value::Null) => return Vec::new(),
        Some(Value::Array(items)) => items,
        // A Shortcut with nothing to send sends an empty text or dictionary.
        Some(Value::String(text)) if text.is_empty() => return Vec::new(),
        Some(Value::Object(fields)) if fields.is_empty() => return Vec::new(),
        Some(_) => {
            problems.push(format!("{name}: it must be a list"));
            return Vec::new();
        }
    };
    let mut found = Vec::with_capacity(items.len());
    for (index, item) in items.iter().enumerate() {
        let item = item.as_object().ok_or("it must be an object".to_owned());
        match item.and_then(&read) {
            Ok(record) => found.push(record),
            Err(why) => problems.push(format!("{name} {}: {why}", index + 1)),
        }
    }
    found
}

/// The document in strict JSON. A Shortcut puts Apple's lines into a text as they are, so the
/// line breaks (and other control characters) in one are escaped here.
fn with_line_breaks(body: &[u8]) -> Vec<u8> {
    let body = body.strip_prefix(b"\xef\xbb\xbf").unwrap_or(body);
    let mut strict = Vec::with_capacity(body.len());
    let (mut in_text, mut escaped) = (false, false);
    for byte in body {
        match byte {
            0..0x20 if in_text => strict.extend(format!("\\u{byte:04x}").bytes()),
            _ => strict.push(*byte),
        }
        match byte {
            b'"' if !escaped => in_text = !in_text,
            _ => {}
        }
        escaped = in_text && *byte == b'\\' && !escaped;
    }
    strict
}

fn text<'a>(item: &'a Record, key: &str) -> Read<&'a str> {
    optional_text(item, key).ok_or_else(|| format!("'{key}' is missing"))
}

fn optional_text<'a>(item: &'a Record, key: &str) -> Option<&'a str> {
    let text = item.get(key).and_then(Value::as_str).map(str::trim);
    text.filter(|text| !text.is_empty())
}

/// A number, or one written as text: Shortcuts often sends "8123".
fn number(item: &Record, key: &str) -> Read<f64> {
    let number = match item.get(key) {
        Some(Value::Number(number)) => number.as_f64(),
        Some(Value::String(text)) => Some(
            text.trim()
                .parse()
                .map_err(|_| format!("'{key}' is not a number: {}", quoted(text)))?,
        ),
        _ => None,
    };
    let number = number.ok_or_else(|| format!("'{key}' is missing"))?;
    if !(-1e9 < number && number < 1e9) {
        return Err(format!("'{key}' is not a possible number"));
    }
    Ok(number)
}

fn optional_number(item: &Record, key: &str) -> Read<Option<f64>> {
    if item
        .get(key)
        .is_none_or(|sent| sent.is_null() || sent == "")
    {
        return Ok(None);
    }
    let number = number(item, key)?;
    if number < 0.0 {
        return Err(format!("'{key}' is below zero"));
    }
    Ok(Some(number))
}

/// Apple's code for an activity in words: `HKWorkoutActivityTypeCoreTraining` is "Core
/// training". A name already in words only gets its capital.
pub fn activity_name(text: &str) -> Read<String> {
    let text = text.trim();
    let words = split_words(text.strip_prefix("HKWorkoutActivityType").unwrap_or(text));
    let mut letters = words.chars();
    let first = letters.next().ok_or("a workout has no activity")?;
    Ok(first.to_uppercase().collect::<String>() + &letters.as_str().to_lowercase())
}

/// "AsleepCore" as "Asleep Core"; words already apart and "REM" stay as they are.
pub fn split_words(text: &str) -> String {
    let mut words = String::with_capacity(text.len() + 4);
    let mut after_small = false;
    for letter in text.chars() {
        if letter.is_uppercase() && after_small {
            words.push(' ');
        }
        words.push(letter);
        after_small = letter.is_lowercase();
    }
    words
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn line_breaks_inside_a_text_are_read() {
        let zone = TimeZone::get("Europe/Rome").unwrap();
        let reader = Reader {
            zone: &zone,
            now: Instant::parse("2026-12-23T11:00:00Z").unwrap(),
        };
        let body = b"{\"format\": 1,\n \"sender\": \"a \\\"b\\\\\", \"screen\": [{\"day\": \
            \"2026-12-22\", \"lines\": \"YouTube (5m)\nSafari (4m)\"}]}";
        let delivery = reader.delivery(body).unwrap();
        let names: Vec<_> = delivery.screen[0]
            .apps
            .iter()
            .map(|app| &app.name)
            .collect();
        assert_eq!(names, ["YouTube", "Safari"]);
        assert_eq!(delivery.sender, "a \"b\\");
        assert!(delivery.problems.is_empty());
    }

    #[test]
    fn apples_names_in_words() {
        let name = |text| activity_name(text).unwrap();
        assert_eq!(name("HKWorkoutActivityTypeCoreTraining"), "Core training");
        assert_eq!(name("running"), "Running");
        assert!(activity_name("HKWorkoutActivityType").is_err());
        assert_eq!(split_words("AsleepREM"), "Asleep REM");
        assert_eq!(split_words("InBed"), "In Bed");
    }
}
