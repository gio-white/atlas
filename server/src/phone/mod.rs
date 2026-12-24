//! What your iPhone sends: sleep, health figures, workouts, and Screen Time. A delivery is the
//! same document whoever sends it, a Shortcut today and an Atlas app later. docs/domain/phone.md

mod apps;
mod history;
mod nights;
mod read;

use serde::Serialize;
use serde_json::json as object;
use sha2::{Digest, Sha256};

use crate::app::{Call, Route, Takes, delete, get, outside, post};
use crate::base::*;
use crate::db::*;
use crate::{health, screen, sleep};
use history::NOT_HEALTH_EXPORT;
use read::Reader;

const DELIVERY: Takes = Takes {
    most: 20 * 1024 * 1024,
    too_large: "the delivery is too large; send fewer days at a time",
    to_disk: false,
};
/// Your whole past can be far larger than memory should hold.
const HISTORY: Takes = Takes {
    most: 4 * 1024 * 1024 * 1024,
    too_large: "the file is too large",
    to_disk: true,
};
const DELIVERIES_KEPT: i64 = 30;
const PROBLEMS_KEPT: usize = 20;
const NAME_MOST: usize = 60;

pub fn routes() -> Vec<Route> {
    vec![
        get("/phone", |store, _| json(status(store)?)),
        outside("POST", "/phone/deliveries", |call| {
            // Kept even when the delivery itself is refused: the key was used.
            if !call.store(|store| use_key(store, sent_key(call.request)))? {
                let words = object!({"detail": "this needs a phone key"});
                let refused = json(words)?.status(401);
                return Ok(refused.header("www-authenticate", "Bearer"));
            }
            call.store(|store| json(receive(store, &call.request.body)?))
        })
        .takes(DELIVERY),
        post("/phone/keys", |store, ask| {
            let name: String = ask.body(|body| {
                let name: String = body.need("name")?;
                let (kind, words) = match name.chars().count() {
                    0 => ("string_too_short", "at least 1 character"),
                    long if long > NAME_MOST => ("string_too_long", "at most 60 characters"),
                    _ => return Ok(name),
                };
                Err(Issue::new(kind, format!("String should have {words}")).inside("name"))
            })?;
            created(add_key(store, &name)?)
        }),
        delete("/phone/keys/{id}", |store, ask| {
            let key: PhoneKey = store.need(ask.id()?)?;
            store.delete::<PhoneKey>(key.id)?;
            empty()
        }),
        outside("POST", "/phone/history", add_history).takes(HISTORY),
        delete("/phone/other-data", |store, _| {
            delete_other_data(store)?;
            empty()
        }),
    ]
}

// --- The key ---------------------------------------------------------------------------------

#[derive(Serialize)]
struct NewKey {
    id: i64,
    name: String,
    /// The secret itself: shown once, never stored.
    key: String,
}

fn hash(text: &str) -> String {
    let digest = Sha256::digest(text);
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn add_key(store: &Store<'_>, name: &str) -> Result<NewKey> {
    let name =
        clean(Some(name)).ok_or_else(|| Error::invalid("name must be a non-empty string"))?;
    let key = format!("atlas_{}", random(32)?);
    let row = store.add(PhoneKey {
        id: 0,
        name,
        key_hash: hash(&key),
        created_at: store.now(),
        last_used_at: None,
    })?;
    Ok(NewKey {
        id: row.id,
        name: row.name,
        key,
    })
}

/// The key in `Authorization: Bearer …`, empty when there is none.
fn sent_key(ask: &Request) -> &str {
    match ask.header("authorization").split_once(' ') {
        Some((scheme, key)) if scheme.eq_ignore_ascii_case("bearer") => key.trim(),
        _ => "",
    }
}

/// Whether `key` is one of yours. Notes when it was last used. Looking up its hash tells nobody
/// how much of a guess was right.
fn use_key(store: &Store<'_>, key: &str) -> Result<bool> {
    let known: Option<PhoneKey> = store.first("WHERE key_hash = ?", [hash(key)])?;
    let Some(mut known) = known else {
        return Ok(false);
    };
    known.last_used_at = Some(store.now());
    store.save(&known)?;
    Ok(true)
}

// --- A delivery ------------------------------------------------------------------------------

#[derive(Serialize)]
struct DeliveryOut {
    received_at: Instant,
    sender: String,
    /// What is new or changed.
    counts: Json<Value>,
    problems: Json<Vec<String>>,
}

impl From<PhoneDelivery> for DeliveryOut {
    fn from(row: PhoneDelivery) -> Self {
        Self {
            received_at: row.received_at,
            sender: row.sender,
            counts: row.counts,
            problems: row.problems,
        }
    }
}

/// Stores what a delivery brings. A record that can't be read is left out and named in
/// `problems`; the rest is kept. Sending the same thing twice changes nothing.
fn receive(store: &Store<'_>, body: &[u8]) -> Result<DeliveryOut> {
    let reader = Reader {
        zone: store.zone,
        now: store.now(),
    };
    let delivery = reader.delivery(body)?;
    let counts = object!({
        "nights": nights::keep(store, nights::build(delivery.pieces))?,
        "figures": health::keep_figures(store, delivery.figures, true)?,
        "workouts": health::keep_workouts(store, delivery.workouts)?,
        "screen_days": apps::keep(store, delivery.screen)?,
    });
    let mut problems = delivery.problems;
    if problems.len() > PROBLEMS_KEPT {
        let more = problems.len() - PROBLEMS_KEPT;
        problems.truncate(PROBLEMS_KEPT);
        problems.push(format!("and {more} more"));
    }
    let row = store.add(PhoneDelivery {
        id: 0,
        received_at: store.now(),
        sender: delivery.sender,
        counts: Json(counts),
        problems: Json(problems),
    })?;
    store.run(
        "DELETE FROM phone_delivery WHERE id NOT IN
             (SELECT id FROM phone_delivery ORDER BY id DESC LIMIT ?)",
        [DELIVERIES_KEPT],
    )?;
    Ok(row.into())
}

// --- The past --------------------------------------------------------------------------------

#[derive(Serialize)]
struct HistoryOut {
    saved: bool,
    counts: Value,
    first_day: Option<Day>,
    last_day: Option<Day>,
    /// Records Atlas wanted but could not read.
    skipped: usize,
}

/// Reads a Health export. Without `save` it only says what would be new: everything is stored
/// and then undone, so the preview can't differ from the real thing.
fn add_history(call: &Call<'_>) -> Result<Reply> {
    let save = call.request.flag("save")?;
    let file = call.request.file_body.as_ref();
    let file = file.ok_or_else(|| Error::invalid(NOT_HEALTH_EXPORT))?;
    let reader = Reader {
        zone: &call.app.settings.zone,
        now: call.clock.now(),
    };
    // Before the database is opened: a large file takes seconds.
    let history = history::read(file, &reader)?;
    let nights = nights::build(history.pieces);
    let days: Vec<Day> = nights
        .iter()
        .map(|night| reader.day_of(night.ended_at))
        .chain(history.figures.iter().map(|figure| figure.day))
        .chain(
            history
                .workouts
                .iter()
                .map(|workout| reader.day_of(workout.started_at)),
        )
        .collect();
    let counts = call.store(|store| {
        let keep = || {
            Ok(object!({
                "nights": nights::keep(store, nights)?,
                // What the phone sent itself is better than what is added up from the file.
                "figures": health::keep_figures(store, history.figures, false)?,
                "workouts": health::keep_workouts(store, history.workouts)?,
            }))
        };
        if save { keep() } else { store.pretend(keep) }
    })?;
    json(HistoryOut {
        saved: save,
        counts,
        first_day: days.iter().min().copied(),
        last_day: days.iter().max().copied(),
        skipped: history.skipped,
    })
}

// --- Settings --------------------------------------------------------------------------------

#[derive(Serialize)]
struct KeyOut {
    id: i64,
    name: String,
    created_at: Instant,
    last_used_at: Option<Instant>,
}

#[derive(Serialize)]
struct FigureOut {
    kind: HealthKind,
    unit: &'static str,
    days: i64,
    latest_day: Day,
    latest_value: f64,
}

#[derive(Serialize)]
struct Status {
    keys: Vec<KeyOut>,
    last_delivery: Option<DeliveryOut>,
    nights: i64,
    screen_days: i64,
    workouts: i64,
    figures: Vec<FigureOut>,
    /// Nights that came from somewhere else, such as the sample data.
    other_nights: i64,
    other_screen_sessions: i64,
}

fn status(store: &Store<'_>) -> Result<Status> {
    let count = |what: &str| -> Result<i64> {
        let sql = format!("SELECT count({what}");
        Ok(store.db.query_row(&sql, [], |row| row.get(0))?)
    };
    let mut figures = Vec::new();
    for kind in HealthKind::ALL {
        let latest: Option<HealthDay> =
            store.first("WHERE kind = ? ORDER BY day DESC LIMIT 1", [kind])?;
        if let Some(latest) = latest {
            figures.push(FigureOut {
                kind: *kind,
                unit: kind.unit(),
                days: store.db.query_row(
                    "SELECT count(*) FROM health_day WHERE kind = ?",
                    [kind],
                    |row| row.get(0),
                )?,
                latest_day: latest.day,
                latest_value: latest.value,
            });
        }
    }
    let keys: Vec<PhoneKey> = store.rows("ORDER BY id", [])?;
    let last: Option<PhoneDelivery> = store.first("ORDER BY id DESC LIMIT 1", [])?;
    Ok(Status {
        keys: keys
            .into_iter()
            .map(|key| KeyOut {
                id: key.id,
                name: key.name,
                created_at: key.created_at,
                last_used_at: key.last_used_at,
            })
            .collect(),
        last_delivery: last.map(DeliveryOut::from),
        nights: count("*) FROM sleep_session WHERE source = 'PHONE'")?,
        screen_days: count("DISTINCT occurred_on) FROM screen_session WHERE source = 'PHONE'")?,
        workouts: count("*) FROM health_workout")?,
        figures,
        other_nights: count("*) FROM sleep_session WHERE source <> 'PHONE'")?,
        other_screen_sessions: count("*) FROM screen_session WHERE source <> 'PHONE'")?,
    })
}

/// Deletes the nights and app sessions that didn't come from your iPhone (the sample data), and
/// sets aside the devices they leave empty, which would otherwise keep screen-time habits
/// waiting for data that never comes.
fn delete_other_data(store: &Store<'_>) -> Result<()> {
    for night in store.rows::<SleepSession>("WHERE source <> 'PHONE'", [])? {
        sleep::delete_night(store, night.id)?;
    }
    for session in store.rows::<ScreenSession>("WHERE source <> 'PHONE'", [])? {
        screen::delete_session(store, &session)?;
    }
    store.run(
        "UPDATE screen_device SET archived_at = ?, complete_through = NULL
         WHERE archived_at IS NULL AND id NOT IN
             (SELECT device_id FROM screen_session WHERE device_id IS NOT NULL)",
        [store.now()],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests;
