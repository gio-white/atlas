//! Screen Time from the phone: a day's apps and their minutes, and storing them as sessions.

use rusqlite::params;

use super::hash;
use crate::base::*;
use crate::db::*;
use crate::health::last_of_each;
use crate::screen;

/// How long an iPhone keeps Screen Time day by day.
const PHONE_KEEPS_DAYS: f64 = 28.0;
const UNSORTED_SLUG: &str = "not-sorted-yet";
const UNSORTED_NAME: &str = "Not sorted yet";

const HOURS: [&str; 7] = ["h", "hr", "hrs", "hour", "hours", "ore", "ora"];
const MINUTES: [&str; 7] = ["m", "min", "mins", "minute", "minutes", "minuti", "minuto"];
const SECONDS: [&str; 7] = [
    "s", "sec", "secs", "second", "seconds", "secondi", "secondo",
];

#[derive(Clone, Debug, PartialEq)]
pub struct AppMinutes {
    pub name: String,
    pub minutes: f64,
}

#[derive(Debug)]
pub struct ScreenDay {
    pub day: Day,
    pub device: String,
    pub apps: Vec<AppMinutes>,
}

// --- Reading ---------------------------------------------------------------------------------

/// Minutes in "1h 5m", "54m", or "30s", in English or Italian.
fn read_duration(text: &str) -> Option<f64> {
    let lower = text.trim().to_lowercase();
    let mut rest = lower.as_str();
    let mut amounts = [0; 3];
    for (amount, names) in amounts.iter_mut().zip([HOURS, MINUTES, SECONDS]) {
        let after = rest.trim_start_matches(|letter: char| letter.is_ascii_digit());
        let digits = &rest[..rest.len() - after.len()];
        let after = after.trim_start();
        let past = after.trim_start_matches(char::is_alphabetic);
        if !digits.is_empty() && names.contains(&&after[..after.len() - past.len()]) {
            *amount = digits.parse::<u32>().ok()?;
            rest = past.trim_start();
        }
    }
    let [hours, minutes, seconds] = amounts.map(f64::from);
    (rest.is_empty() && !lower.is_empty()).then_some(hours * 60.0 + minutes + seconds / 60.0)
}

/// A line of the Shortcuts action "Get App & Website Activity", such as "YouTube (54m)".
pub fn read_line(line: &str) -> Result<AppMinutes, String> {
    let line = line.trim();
    let parts = line
        .strip_suffix(')')
        .and_then(|line| line.rsplit_once('('));
    let (name, time) = parts
        .map(|(name, time)| (name.trim_end(), time))
        .filter(|(name, time)| !name.is_empty() && !time.contains(')'))
        .ok_or_else(|| format!("{} is not an app and its time", quoted(line)))?;
    let minutes = read_duration(time);
    Ok(AppMinutes {
        name: name.into(),
        minutes: minutes.ok_or_else(|| format!("{} is not a length of time", quoted(time)))?,
    })
}

/// A site such as "example.com": its time is already inside the browser's.
fn is_website(name: &str) -> bool {
    let part = |part: &str| {
        !part.is_empty()
            && part
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    };
    name.contains('.') && name.split('.').all(part)
}

/// Each app once, longest first, without websites and unused apps.
pub fn total_by_app(apps: Vec<AppMinutes>) -> Result<Vec<AppMinutes>, String> {
    let mut totals: Vec<AppMinutes> = Vec::new();
    for AppMinutes { name, minutes } in apps {
        if !(0.0..=MINUTES_A_DAY).contains(&minutes) {
            return Err(format!("{minutes:?} minutes of {name} don't fit in a day"));
        }
        if is_website(&name) || minutes == 0.0 {
            continue;
        }
        let same = |app: &&mut AppMinutes| app.name.to_lowercase() == name.to_lowercase();
        match totals.iter_mut().find(same) {
            Some(app) => app.minutes += minutes,
            None => totals.push(AppMinutes { name, minutes }),
        }
    }
    totals.sort_by(|one, other| other.minutes.total_cmp(&one.minutes));
    Ok(totals)
}

// --- Storing ---------------------------------------------------------------------------------

/// Each day's totals replace what the phone sent for that day before: today's grow, and an app
/// that is no longer listed goes. Returns how many days are new or changed.
pub fn keep(store: &Store<'_>, days: Vec<ScreenDay>) -> Result<usize> {
    let mut book = AppBook::open(store)?;
    let mut devices: Vec<(String, Vec<ScreenDay>)> = Vec::new();
    for day in days {
        match devices.iter_mut().find(|(name, _)| *name == day.device) {
            Some((_, days)) => days.push(day),
            None => devices.push((day.device.clone(), vec![day])),
        }
    }
    let mut changed = 0;
    for (name, days) in devices {
        let device = device(store, &name)?;
        let days = last_of_each(days.into_iter().map(|sent| (sent.day, sent)));
        for sent in &days {
            if keep_day(store, &mut book, device.id, sent)? {
                changed += 1;
            }
        }
        let days: Vec<Day> = days.iter().map(|sent| sent.day).collect();
        move_complete_through(store, device, &days)?;
    }
    Ok(changed)
}

fn keep_day(store: &Store<'_>, book: &mut AppBook, device: i64, sent: &ScreenDay) -> Result<bool> {
    // Two names can be the same app: known by its name, and by its slug.
    let mut wanted: Vec<(ScreenApp, f64)> = Vec::new();
    for AppMinutes { name, minutes } in &sent.apps {
        let app = book.find(store, name)?;
        match wanted.iter_mut().find(|(known, _)| known.id == app.id) {
            Some((_, total)) => *total += minutes,
            None => wanted.push((app, *minutes)),
        }
    }
    let stored: Vec<ScreenSession> = store.rows(
        "WHERE source = ? AND device_id = ? AND occurred_on = ?",
        params![Source::Phone, device, sent.day],
    )?;
    let mut changed = false;
    for session in &stored {
        if !wanted.iter().any(|(app, _)| app.id == session.app_id) {
            screen::delete_session(store, session)?;
            changed = true;
        }
    }
    for (app, minutes) in wanted {
        let known = stored.iter().find(|session| session.app_id == app.id);
        if known.is_some_and(|session| session.minutes == minutes) {
            continue;
        }
        changed = true;
        match known {
            Some(session) => screen::change_minutes(store, session, minutes)?,
            None => screen::log_minutes(store, &app, device, sent.day, minutes, Source::Phone)?,
        }
    }
    Ok(changed)
}

/// Your apps by name, adding the ones Atlas hasn't seen.
struct AppBook(Vec<ScreenApp>);

impl AppBook {
    fn open(store: &Store<'_>) -> Result<Self> {
        store.rows("ORDER BY id", []).map(Self)
    }

    /// The app with this name, whatever its capitals, or with the slug the name gives.
    fn find(&mut self, store: &Store<'_>, name: &str) -> Result<ScreenApp> {
        let slug = slug_for(name);
        let named = |app: &&ScreenApp| app.name.to_lowercase() == name.to_lowercase();
        let known = self.0.iter().rev().find(named);
        if let Some(app) = known.or_else(|| self.0.iter().find(|app| app.slug == slug)) {
            return Ok(app.clone());
        }
        // An app shares its slug with its metric, so one of your metrics may already have it.
        let mut free = slug.clone();
        let mut number = 1;
        while store.by_slug::<Metric>(&free)?.is_some() {
            number += 1;
            free = format!("{slug}-{number}");
        }
        let app = screen::add_app_in(store, &unsorted(store)?, free, name.into())?;
        self.0.push(app.clone());
        Ok(app)
    }
}

fn slug_for(name: &str) -> String {
    // A name with no Latin letters, such as "微信", gives none.
    slug_from_name(name).unwrap_or_else(|_| format!("app-{}", &hash(name)[..8]))
}

fn unsorted(store: &Store<'_>) -> Result<ScreenCategory> {
    match store.by_slug(UNSORTED_SLUG)? {
        Some(category) => Ok(category),
        None => store.add(ScreenCategory {
            id: 0,
            slug: UNSORTED_SLUG.into(),
            name: UNSORTED_NAME.into(),
            judgment: ScreenJudgment::Neutral,
            archived_at: None,
        }),
    }
}

/// The device with this name, in use again if it was set aside, or a new one.
fn device(store: &Store<'_>, name: &str) -> Result<ScreenDevice> {
    let slug = slug_for(name);
    let same = |device: &ScreenDevice| {
        device.slug == slug || device.name.to_lowercase() == name.to_lowercase()
    };
    let known = store.rows::<ScreenDevice>("ORDER BY id", [])?;
    let Some(mut device) = known.into_iter().find(same) else {
        return store.add(ScreenDevice {
            id: 0,
            slug,
            name: name.into(),
            archived_at: None,
            complete_through: None,
        });
    };
    if device.archived_at.take().is_some() {
        store.save(&device)?;
    }
    Ok(device)
}

/// Moves "complete up to" over the finished days that follow on from it without a gap, so a
/// missing day is never taken for a day without screen time. A gap the phone can no longer fill
/// is stepped over.
fn move_complete_through(store: &Store<'_>, mut device: ScreenDevice, days: &[Day]) -> Result<()> {
    let Some(first) = days.iter().min().copied() else {
        return Ok(());
    };
    let current = device.complete_through;
    let mut day = current.map_or(first, |current| store.day_of(current));
    if let Some(current) = current
        && !days.contains(&day)
    {
        if minutes_between(current, store.now()) < PHONE_KEEPS_DAYS * MINUTES_A_DAY {
            return Ok(());
        }
        day = first;
    }
    while days.contains(&day) && store.midnight(day + 1) <= store.now() {
        day = day + 1;
    }
    let through = store.midnight(day);
    if days.contains(&(day - 1)) && current.is_none_or(|current| through > current) {
        device.complete_through = Some(through);
        store.save(&device)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app(name: &str, minutes: f64) -> AppMinutes {
        AppMinutes {
            name: name.into(),
            minutes,
        }
    }

    #[test]
    fn durations() {
        for (text, minutes) in [
            ("54m", 54.0),
            ("1h 5m", 65.0),
            ("1h5m", 65.0),
            ("2h", 120.0),
            ("30s", 0.5),
            ("1 h 5 min", 65.0),
            ("1 hr 2 min", 62.0),
            ("2 Ore 3 minuti", 123.0),
            ("0m", 0.0),
        ] {
            assert_eq!(read_duration(text), Some(minutes), "{text}");
        }
        for text in ["", "soon", "5", "5m 1h", "1h 5", "1x", "h"] {
            assert_eq!(read_duration(text), None, "{text}");
        }
    }

    #[test]
    fn lines() {
        assert_eq!(read_line(" YouTube (54m)"), Ok(app("YouTube", 54.0)));
        assert_eq!(
            read_line("Notes (beta) (1h)"),
            Ok(app("Notes (beta)", 60.0))
        );
        for line in ["YouTube 54m", "(54m)", "YouTube (54m) x", "YouTube (5)m)"] {
            assert!(read_line(line).is_err(), "{line}");
        }
    }

    #[test]
    fn websites_are_left_out_and_an_app_counts_once() {
        assert!(is_website("example.com") && !is_website("Booking.com"));
        let sent = vec![
            app("Safari", 20.0),
            app("example.com", 15.0),
            app("YouTube", 30.0),
            app("safari", 5.0),
            app("Clock", 0.0),
        ];
        let totals = total_by_app(sent).unwrap();
        assert_eq!(totals, [app("YouTube", 30.0), app("Safari", 25.0)]);
        assert!(total_by_app(vec![app("YouTube", 2000.0)]).is_err());
    }
}
