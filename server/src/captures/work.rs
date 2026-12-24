//! Turning captures into items, in the background and one at a time: two at once would only slow
//! each other down, and could need twice the memory on a small laptop. What is left to do is read
//! from the database, so a restart goes on where it stopped. The database is never held while a
//! model server works.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, OnceLock};
use std::thread;

use serde_json::json;

use super::rules::{Catalog, Known, Proposal, Thing, clean_transcript, propose};
use super::{TEXT_MOST, filing, items, model, recording, save_without_recording, speech};
use crate::app::App;
use crate::base::*;
use crate::db::*;
use crate::habits::check_today;

/// Wakes the two threads that work on captures. Before `start`, nothing is woken.
#[derive(Default)]
pub struct Queue {
    wake: OnceLock<Sender<Clock>>,
    warm: OnceLock<Sender<Clock>>,
    working: AtomicBool,
}

impl Queue {
    /// There is a capture to work on.
    pub fn wake(&self, clock: Clock) {
        send(&self.wake, clock);
    }

    /// You started speaking: have the models loaded by the time you finish.
    pub fn warm(&self, clock: Clock) {
        send(&self.warm, clock);
    }
}

fn send(to: &OnceLock<Sender<Clock>>, clock: Clock) {
    if let Some(to) = to.get() {
        // It only fails while Atlas is stopping.
        let _ = to.send(clock);
    }
}

/// Starts working on captures, first those that were interrupted when Atlas stopped.
pub fn start(app: &Arc<App>) {
    let waiting = run(app, "atlas-captures", work);
    let speaking = run(app, "atlas-warm-models", warm);
    let _ = waiting.send(Clock::default());
    let _ = app.captures.wake.set(waiting);
    let _ = app.captures.warm.set(speaking);
}

/// A thread that does `job` each time it is woken. Being woken many times while it works counts
/// as once.
fn run(app: &Arc<App>, name: &str, job: fn(&App, Clock)) -> Sender<Clock> {
    let (sender, woken): (_, Receiver<Clock>) = channel();
    let app = app.clone();
    let thread = thread::Builder::new().name(name.into());
    let started = thread.spawn(move || {
        while let Ok(clock) = woken.recv() {
            let clock = woken.try_iter().last().unwrap_or(clock);
            job(&app, clock);
        }
    });
    if let Err(error) = started {
        eprintln!("captures will wait: could not start {name}: {error}");
    }
    sender
}

/// Works on every capture that waits, oldest first. A recording kept because it could not be
/// converted says why in `error`, and waits for you to ask again.
pub fn work(app: &App, clock: Clock) {
    let next = || {
        app.store(clock, |store| {
            store.first::<Capture>(
                "WHERE status IN ('TRANSCRIBING', 'PARSING')
                    OR (status = 'RECORDED' AND error IS NULL)
                 ORDER BY created_at, id",
                [],
            )
        })
    };
    app.captures.working.store(true, Ordering::Relaxed);
    while let Ok(Some(capture)) = next() {
        let id = capture.id;
        let done = catch_unwind(AssertUnwindSafe(|| turn_into_items(app, clock, capture)));
        let why = match done {
            Ok(Ok(())) => continue,
            Ok(Err(error)) => error.to_string(),
            Err(_) => "something went wrong in Atlas".into(),
        };
        let failed = app.store(clock, |store| {
            let mut capture: Capture = store.need(id)?;
            capture.status = CaptureStatus::Failed;
            capture.error = Some(cut(&format!("Couldn't split this capture: {why}"), 500));
            capture.updated_at = store.now();
            store.save(&capture)
        });
        if failed.is_err() {
            // The database refuses: trying the same capture again and again would not help.
            break;
        }
    }
    app.captures.working.store(false, Ordering::Relaxed);
}

/// Has both servers load their model. One that is down is left for the capture itself to report.
fn warm(app: &App, clock: Clock) {
    if let Some(server) = &app.settings.speech {
        speech::warm(server);
    }
    if let Some(server) = &app.settings.model
        && !app.captures.working.load(Ordering::Relaxed)
        && let Ok(catalog) = app.store(clock, catalog)
    {
        model::warm(server, &catalog);
    }
}

fn turn_into_items(app: &App, clock: Clock, capture: Capture) -> Result<()> {
    let capture = match capture.audio_type {
        Some(_) if capture.transcript_raw.is_empty() => match hear(app, clock, capture)? {
            None => return Ok(()),
            Some(capture) => capture,
        },
        _ => capture,
    };
    split(app, clock, &capture)
}

/// Changes a capture a server worked on, unless you discarded or replaced it in the meantime.
fn update<T>(
    app: &App,
    clock: Clock,
    before: &Capture,
    change: impl FnOnce(&Store<'_>, &mut Capture) -> Result<T>,
) -> Result<Option<T>> {
    app.store(clock, |store| {
        let mut capture: Capture = store.need(before.id)?;
        let (status, text) = (capture.status, &capture.transcript_raw);
        if (status, text) != (before.status, &before.transcript_raw) {
            return Ok(None);
        }
        capture.updated_at = store.now();
        change(store, &mut capture).map(Some)
    })
}

/// Turns a recording into text and drops it. When that cannot be done the recording stays, with
/// the reason, to be converted later.
fn hear(app: &App, clock: Clock, mut capture: Capture) -> Result<Option<Capture>> {
    let audio = app.store(clock, |store| {
        capture.status = CaptureStatus::Transcribing;
        store.save(&capture)?;
        recording(store, capture.id)
    })?;
    let heard = match &app.settings.speech {
        None => Err(
            "No speech server is set up (ATLAS_SPEECH_URL), so the recording is kept until \
             there is one."
                .to_owned(),
        ),
        Some(server) => {
            let kind = capture.audio_type.as_deref().unwrap_or("audio/wav");
            speech::transcribe(server, &audio.unwrap_or_default(), kind).map_err(|why| {
                if why.starts_with("could not reach") {
                    return "The speech server isn't answering, so the recording is kept. \
                            Convert it once it runs."
                        .to_owned();
                }
                let (first, rest) = why.split_at(1);
                format!("{}{rest}, so the recording is kept.", first.to_uppercase())
            })
        }
    };
    let ready = update(app, clock, &capture, |store, capture| match heard {
        Ok(heard) => {
            capture.transcript_raw = cut(&heard.text, TEXT_MOST);
            capture.language = heard.language;
            capture.status = CaptureStatus::Parsing;
            save_without_recording(store, capture)?;
            Ok(true)
        }
        Err(why) => {
            capture.error = Some(cut(&why, 500));
            capture.status = CaptureStatus::Recorded;
            store.save(capture)?;
            Ok(false)
        }
    })?;
    if ready != Some(true) {
        return Ok(None);
    }
    app.store(clock, |store| store.find(capture.id))
}

/// Splits the text into proposed items, and files the notes and habit ticks. A model that fails
/// leaves the work to the rules. Items you already decided are kept, waiting ones are replaced.
fn split(app: &App, clock: Clock, capture: &Capture) -> Result<()> {
    let (today, catalog) = app.store(clock, |store| Ok((store.today(), catalog(store)?)))?;
    let cleaned = clean_transcript(&capture.transcript_raw);
    let text = if cleaned.is_empty() {
        &capture.transcript_raw
    } else {
        &cleaned
    };
    let (mut proposals, parser) = match &app.settings.model {
        None => (Vec::new(), "rules".to_owned()),
        Some(server) => match model::ask(server, text, &catalog, today) {
            Ok((items, seconds)) => (items, format!("{} ({seconds:.1} s)", server.name)),
            Err(why) => (Vec::new(), format!("rules ({why})")),
        },
    };
    if proposals.is_empty() {
        proposals = propose(text, &catalog, today);
    }
    update(app, clock, capture, |store, capture| {
        store.run(
            "DELETE FROM capture_item WHERE capture_id = ? AND state = 'PROPOSED'",
            [capture.id],
        )?;
        let first = items(store, capture.id)?.len() as i64;
        let mut certain = Vec::new();
        for (position, proposal) in (first..).zip(proposals) {
            let files_itself = proposal.sure && proposal.kind.files_itself();
            let item = store.add(waiting(store, capture.id, position, proposal)?)?;
            certain.extend(files_itself.then_some(item.id));
        }
        capture.transcript_clean = Some(text.clone());
        capture.parser = Some(cut(&parser, 200));
        capture.status = CaptureStatus::Ready;
        capture.error = None;
        store.save(capture)?;
        let at_once = |item: &CaptureItem| certain.contains(&item.id);
        filing::file_waiting(store, capture, ItemState::AutoFiled, at_once)
    })?;
    Ok(())
}

fn cut(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}

fn waiting(store: &Store<'_>, capture: i64, position: i64, from: Proposal) -> Result<CaptureItem> {
    let some = |text: String| Some(text).filter(|text| !text.is_empty());
    let title = clean(Some(&from.title)).or(clean(Some(&from.span)));
    let places = from.places.iter().map(|place| {
        json!({
            "kind": place.kind.word(),
            "key": place.key,
            "label": place.label,
            "score": fixed(place.score, 3),
        })
    });
    let places: Vec<Value> = places.collect();
    let best = from.places.into_iter().next();
    Ok(CaptureItem {
        id: 0,
        capture_id: capture,
        position,
        kind: from.kind,
        state: ItemState::Proposed,
        title: title.ok_or_else(|| Error::invalid("an item needs a title"))?,
        body: from.body,
        span: some(from.span),
        when_words: some(from.when.words),
        due_on: from.when.day,
        start_time: from.when.start,
        end_time: from.when.end,
        priority: from.priority,
        target: from.target,
        value: from.value,
        place_kind: best.as_ref().map(|place| place.kind),
        place_key: best.map(|place| place.key),
        candidates: (!places.is_empty()).then_some(Json(places)),
        corrections: Some(Json(Vec::new())),
        result_kind: None,
        result_id: None,
        decided_at: None,
        created_at: store.now(),
    })
}

/// What an item can go under or act on: active quest items, habits you tick, your own metrics,
/// and open tasks.
fn catalog(store: &Store<'_>) -> Result<Catalog> {
    let known = |thing: Thing, sql: &str| {
        store.query(sql, [], |row| {
            Ok(Known {
                kind: thing,
                key: row.get(0)?,
                label: row.get(1)?,
            })
        })
    };
    let titles = |place: PlaceKind, status: &str| {
        let sql = format!(
            "SELECT CAST(id AS TEXT), title FROM {place}
             WHERE archived_at IS NULL AND {status} ORDER BY id"
        );
        known(Thing::Place(place), &sql)
    };
    let mut places = Vec::new();
    for (place, status) in [
        (PlaceKind::Ambition, "status = 'ACTIVE'"),
        (PlaceKind::Goal, "status = 'ACTIVE'"),
        (PlaceKind::Milestone, "status = 'ACTIVE'"),
        (PlaceKind::SideQuest, "status = 'ACTIVE'"),
        (PlaceKind::Chapter, "1"),
    ] {
        places.extend(titles(place, status)?);
    }
    let mut habits = Vec::new();
    for habit in store.rows::<Habit>("WHERE archived_at IS NULL ORDER BY id", [])? {
        if check_today(store, habit.id)? == HabitCheck::Manual {
            habits.push(Known {
                kind: Thing::Place(PlaceKind::Habit),
                key: habit.slug,
                label: habit.name,
            });
        }
    }
    let metrics = "SELECT slug, name FROM metric
                   WHERE archived_at IS NULL AND origin = 'MANUAL' ORDER BY id";
    Ok(Catalog {
        places,
        habits,
        metrics: known(Thing::Metric, metrics)?,
        tasks: titles(PlaceKind::Task, "status != 'COMPLETED'")?,
    })
}
