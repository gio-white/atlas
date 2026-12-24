//! Capture: from what you said or typed to items filed in Atlas. It is kept as it came in, split
//! into proposed items in the background (`work.rs`), and each item waits for you, except notes
//! and habit ticks, which are filed at once with an undo (`filing.rs`). docs/domain/capture.md

mod filing;
mod local;
mod model;
mod pattern;
mod rules;
mod speech;
mod when;
mod work;

use rusqlite::OptionalExtension;
use serde::Serialize;

use crate::app::{Call, Route, get, outside, patch, post};
use crate::base::*;
use crate::db::*;
use crate::notes::named;
use rules::Thing;
#[cfg(test)]
pub use work::work;
pub use work::{Queue, start};

const TEXT_MOST: usize = 8000;
/// About ten minutes of 16 kHz mono WAV, far longer than a capture.
const AUDIO_MOST: usize = 20 * 1024 * 1024;

pub fn routes() -> Vec<Route> {
    vec![
        get("/captures", |store, ask| {
            let rest = "ORDER BY created_at DESC, id DESC LIMIT 50";
            let open = "status != 'READY' OR id IN
                (SELECT capture_id FROM capture_item WHERE state = 'PROPOSED')";
            let rows: Vec<Capture> = match ask.flag("include_done")? {
                true => store.rows(rest, [])?,
                false => store.rows(&format!("WHERE {open} {rest}"), [])?,
            };
            let rows = rows.into_iter();
            json(
                rows.map(|row| CaptureOut::of(store, row))
                    .collect::<Result<Vec<_>>>()?,
            )
        }),
        outside("POST", "/captures", |call| {
            let (text, day) = call.request.loose_body(|body| {
                let text: String = body.need("text")?;
                if text.is_empty() {
                    let words = "String should have at least 1 character";
                    return Err(Issue::new("string_too_short", words).inside("text"));
                }
                Ok((text, body.get("occurred_on")?))
            })?;
            let capture = call.store(|store| {
                let row = Capture {
                    transcript_raw: checked_text(&text)?,
                    ..new_capture(store, CaptureSource::Text, CaptureStatus::Parsing, day)
                };
                CaptureOut::of(store, store.add(row)?)
            })?;
            working(call, created(capture)?)
        }),
        outside("POST", "/captures/voice", |call| {
            let file = call.request.file("file")?;
            let seconds: Option<f64> = call.request.form("seconds")?;
            let day = call.request.form("occurred_on")?;
            let kind = file
                .kind
                .split(';')
                .next()
                .unwrap_or("")
                .trim()
                .to_lowercase();
            if file.bytes.is_empty() {
                return Err(Error::invalid("the recording is empty"));
            }
            if file.bytes.len() > AUDIO_MOST {
                return Err(Error::invalid(
                    "a recording holds at most about ten minutes",
                ));
            }
            if !kind.starts_with("audio/") {
                return Err(Error::invalid("a voice capture must be an audio file"));
            }
            let capture = call.store(|store| {
                let row = store.add(Capture {
                    audio_type: Some(kind),
                    audio_seconds: seconds
                        .filter(|long| *long > 0.0)
                        .map(|long| fixed(long, 1)),
                    ..new_capture(store, CaptureSource::Voice, CaptureStatus::Recorded, day)
                })?;
                keep_recording(store, row.id, Some(&file.bytes))?;
                CaptureOut::of(store, row)
            })?;
            working(call, created(capture)?)
        }),
        outside("POST", "/captures/warm", |call| {
            // Sent when you start speaking: the models load while you talk.
            call.app.captures.warm(call.clock);
            empty()
        }),
        outside("POST", "/captures/convert-waiting", |call| {
            let converting = call.store(|store| {
                let waiting = CaptureStatus::Recorded;
                store.run(
                    "UPDATE capture SET error = NULL WHERE status = ?",
                    [waiting],
                )
            })?;
            working(call, json(serde_json::json!({ "converting": converting }))?)
        }),
        get("/captures/{id}/audio", |store, ask| {
            let id = ask.id()?;
            let row: Capture = store.need(id)?;
            match (recording(store, id)?, row.audio_type) {
                (Some(audio), Some(kind)) => Ok(Reply::bytes(kind, audio)),
                _ => Err(Error::no_id("capture recording", id)),
            }
        }),
        get("/captures/{id}", |store, ask| {
            json(CaptureOut::of(store, store.need(ask.id()?)?)?)
        }),
        outside("POST", "/captures/{id}/retry", |call| {
            let text: Option<String> = call.request.loose_body(|body| body.get("text"))?;
            let capture = call.store(|store| {
                CaptureOut::of(store, retry(store, call.request.id()?, text.as_deref())?)
            })?;
            working(call, json(capture)?)
        }),
        post("/captures/{id}/approve-all", |store, ask| {
            let capture: Capture = store.need(ask.id()?)?;
            filing::file_waiting(store, &capture, ItemState::Approved, |_| true)?;
            json(CaptureOut::of(store, capture)?)
        }),
        post("/captures/{id}/discard", |store, ask| {
            json(CaptureOut::of(store, discard(store, ask.id()?)?)?)
        }),
        patch("/capture-items/{id}", |store, ask| {
            let change = ask.loose_body(filing::Correction::read)?;
            let item = filing::correct(store, ask.id()?, change)?;
            json(CaptureOut::of(store, store.need(item.capture_id)?)?)
        }),
        decided("approve", filing::approve),
        decided("discard", filing::discard),
        decided("undo", filing::undo),
    ]
}

/// A decision about one item, answered with its capture.
fn decided(word: &str, decide: fn(&Store<'_>, &mut CaptureItem) -> Result<()>) -> Route {
    post(
        &format!("/capture-items/{{id}}/{word}"),
        move |store, ask| {
            let mut item = filing::item(store, ask.id()?)?;
            decide(store, &mut item)?;
            store.save(&item)?;
            json(CaptureOut::of(store, store.need(item.capture_id)?)?)
        },
    )
}

/// Answers now, and has the capture worked on in the background.
fn working(call: &Call<'_>, reply: Reply) -> Result<Reply> {
    call.app.captures.wake(call.clock);
    Ok(reply)
}

fn new_capture(
    store: &Store<'_>,
    source: CaptureSource,
    status: CaptureStatus,
    day: Option<Day>,
) -> Capture {
    Capture {
        id: 0,
        source,
        status,
        transcript_raw: String::new(),
        transcript_clean: None,
        language: None,
        parser: None,
        error: None,
        audio_type: None,
        audio_seconds: None,
        occurred_on: day.unwrap_or_else(|| store.today()),
        created_at: store.now(),
        updated_at: store.now(),
    }
}

fn checked_text(text: &str) -> Result<String> {
    let text = clean(Some(text));
    let text = text.ok_or_else(|| Error::invalid("say or type something to capture"))?;
    if text.chars().count() > TEXT_MOST {
        return Err(Error::Invalid(format!(
            "a capture holds at most {TEXT_MOST} characters"
        )));
    }
    Ok(text)
}

fn recording(store: &Store<'_>, id: i64) -> Result<Option<Vec<u8>>> {
    let sql = "SELECT audio_bytes FROM capture WHERE id = ?";
    let mut query = store.db.prepare_cached(sql)?;
    Ok(query
        .query_row([id], |row| row.get(0))
        .optional()?
        .flatten())
}

/// Stores a capture's recording, or drops it.
fn keep_recording(store: &Store<'_>, id: i64, audio: Option<&[u8]>) -> Result<()> {
    let sql = "UPDATE capture SET audio_bytes = ? WHERE id = ?";
    store.run(sql, rusqlite::params![audio, id])?;
    Ok(())
}

/// Saves the capture without its recording.
fn save_without_recording(store: &Store<'_>, capture: &mut Capture) -> Result<()> {
    capture.audio_type = None;
    keep_recording(store, capture.id, None)?;
    store.save(capture)
}

/// Has a capture worked on again: with the text you corrected, or from its recording.
fn retry(store: &Store<'_>, id: i64, text: Option<&str>) -> Result<Capture> {
    let mut capture: Capture = store.need(id)?;
    capture.status = CaptureStatus::Parsing;
    if let Some(text) = text {
        capture.transcript_raw = checked_text(text)?;
    } else if capture.audio_type.is_some() && capture.transcript_raw.is_empty() {
        capture.status = CaptureStatus::Recorded;
    }
    capture.error = None;
    capture.updated_at = store.now();
    if text.is_some() {
        // Text you typed for a recording replaces it.
        save_without_recording(store, &mut capture)?;
    } else {
        store.save(&capture)?;
    }
    Ok(capture)
}

/// Discards every item still waiting, or a capture still waiting or being worked on, with its
/// recording. Filed items stay filed.
fn discard(store: &Store<'_>, id: i64) -> Result<Capture> {
    let mut capture: Capture = store.need(id)?;
    for mut item in items(store, id)? {
        if item.state == ItemState::Proposed {
            filing::discard(store, &mut item)?;
            store.save(&item)?;
        }
    }
    if capture.status != CaptureStatus::Ready {
        capture.status = CaptureStatus::Ready;
        save_without_recording(store, &mut capture)?;
    }
    Ok(capture)
}

fn items(store: &Store<'_>, capture: i64) -> Result<Vec<CaptureItem>> {
    store.rows("WHERE capture_id = ? ORDER BY position, id", [capture])
}

// --- What is shown -----------------------------------------------------------------------------

#[derive(Serialize)]
struct CaptureOut {
    id: i64,
    source: CaptureSource,
    status: CaptureStatus,
    transcript_raw: String,
    transcript_clean: Option<String>,
    parser: Option<String>,
    error: Option<String>,
    occurred_on: Day,
    created_at: Instant,
    /// It is still being worked on, it failed, or an item waits for you.
    needs_review: bool,
    has_audio: bool,
    audio_seconds: Option<f64>,
    language: Option<String>,
    items: Vec<ItemOut>,
}

impl CaptureOut {
    fn of(store: &Store<'_>, capture: Capture) -> Result<Self> {
        let items = items(store, capture.id)?;
        let waiting = items.iter().any(|item| item.state == ItemState::Proposed);
        let items = items.into_iter().map(|item| ItemOut::of(store, item));
        Ok(Self {
            id: capture.id,
            source: capture.source,
            status: capture.status,
            transcript_raw: capture.transcript_raw,
            transcript_clean: capture.transcript_clean,
            parser: capture.parser,
            error: capture.error,
            occurred_on: capture.occurred_on,
            created_at: capture.created_at,
            needs_review: waiting || capture.status != CaptureStatus::Ready,
            has_audio: capture.audio_type.is_some(),
            audio_seconds: capture.audio_seconds,
            language: capture.language,
            items: items.collect::<Result<_>>()?,
        })
    }
}

#[derive(Serialize)]
struct ItemOut {
    id: i64,
    capture_id: i64,
    position: i64,
    kind: ItemKind,
    state: ItemState,
    title: String,
    body: Option<String>,
    span: Option<String>,
    when_words: Option<String>,
    due_on: Option<Day>,
    start_time: Option<TimeText>,
    end_time: Option<TimeText>,
    priority: Option<TaskPriority>,
    target: Option<String>,
    target_label: Option<String>,
    value: Option<f64>,
    place: Option<PlaceOut>,
    candidates: Vec<Value>,
    corrections: Vec<String>,
    result_kind: Option<String>,
    result_id: Option<i64>,
    decided_at: Option<Instant>,
}

#[derive(Serialize)]
struct PlaceOut {
    kind: PlaceKind,
    key: String,
    label: String,
    score: Option<f64>,
}

impl ItemOut {
    fn of(store: &Store<'_>, item: CaptureItem) -> Result<Self> {
        let candidates = item.candidates.map(|list| list.0).unwrap_or_default();
        let place = match (item.place_kind, item.place_key) {
            (Some(kind), Some(key)) => {
                let then = candidates
                    .iter()
                    .find(|place| place["kind"] == kind.word() && place["key"] == key.as_str())
                    .and_then(|place| place["label"].as_str());
                let label = called(store, Thing::Place(kind), &key)?;
                let label = label.or(then.map(str::to_owned)).unwrap_or_default();
                Some(PlaceOut {
                    kind,
                    key,
                    label,
                    score: None,
                })
            }
            _ => None,
        };
        let target_label = match (item.kind.acts_on(), &item.target) {
            (Some(thing), Some(key)) => called(store, thing, key)?,
            _ => None,
        };
        Ok(Self {
            id: item.id,
            capture_id: item.capture_id,
            position: item.position,
            kind: item.kind,
            state: item.state,
            title: item.title,
            body: item.body,
            span: item.span,
            when_words: item.when_words,
            due_on: item.due_on,
            start_time: item.start_time,
            end_time: item.end_time,
            priority: item.priority,
            target: item.target,
            target_label,
            value: item.value,
            place,
            candidates,
            corrections: item.corrections.map(|list| list.0).unwrap_or_default(),
            result_kind: item.result_kind,
            result_id: item.result_id,
            decided_at: item.decided_at,
        })
    }
}

/// What a place or target is called now, so a rename shows. None when it is gone.
fn called(store: &Store<'_>, thing: Thing, key: &str) -> Result<Option<String>> {
    Ok(match thing {
        Thing::Metric => store.by_slug::<Metric>(key)?.map(|metric| metric.name),
        Thing::Place(PlaceKind::Habit) => store.by_slug::<Habit>(key)?.map(|habit| habit.name),
        Thing::Place(kind) => match key.parse() {
            Ok(id) => named(store, (kind, id))?.map(|item| item.label),
            Err(_) => None,
        },
    })
}
