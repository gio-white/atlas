//! What you decide about a captured item, and filing it where it belongs. It goes through the
//! same code as everything else in Atlas, so every quest, habit, and entry rule still holds.

use super::items;
use super::when::{SESSION_MINUTES, session_end};
use crate::base::*;
use crate::db::*;
use crate::habits::{clear_day, habit, is_done, set_day};
use crate::notes::{add_note, place_named};
use crate::quests::{
    Change, Key, Kind, NewTask, Parent, TaskChange, add, add_task, change_task, schedule,
};
use crate::trackers::{EntryValue, NewEntry, log_entry};

pub fn item(store: &Store<'_>, id: i64) -> Result<CaptureItem> {
    let found = store.find(id)?;
    found.ok_or_else(|| Error::no_id("capture item", id))
}

/// What you fix on an item before approving it. `Some(None)` empties a field.
pub struct Correction {
    kind: Option<Option<ItemKind>>,
    title: Option<Option<String>>,
    body: Option<Option<String>>,
    due_on: Option<Option<Day>>,
    start_time: Option<Option<TimeText>>,
    end_time: Option<Option<TimeText>>,
    priority: Option<Option<TaskPriority>>,
    target: Option<Option<String>>,
    value: Option<Option<f64>>,
    place_kind: Option<Option<PlaceKind>>,
    place_key: Option<Option<String>>,
}

impl Correction {
    pub fn read(body: &mut Fields) -> Result<Self, Issue> {
        Ok(Self {
            kind: body.sent("kind")?,
            title: body.sent("title")?,
            body: body.sent("body")?,
            due_on: body.sent("due_on")?,
            start_time: body.sent("start_time")?,
            end_time: body.sent("end_time")?,
            priority: body.sent("priority")?,
            target: body.sent("target")?,
            value: body.sent("value")?,
            place_kind: body.sent("place_kind")?,
            place_key: body.sent("place_key")?,
        })
    }
}

/// Fixes a waiting item. Each field that changes is remembered, which is how well captures are
/// read is measured.
pub fn correct(store: &Store<'_>, id: i64, change: Correction) -> Result<CaptureItem> {
    let mut item = item(store, id)?;
    check_waiting(&item, "edit")?;
    let mut fixed = item
        .corrections
        .take()
        .map(|list| list.0)
        .unwrap_or_default();
    if let Some(kind) = change.kind {
        let kind = kind.ok_or_else(|| Error::invalid("an item needs a kind"))?;
        fix(&mut item.kind, Some(kind), "kind", &mut fixed);
    }
    if let Some(title) = change.title {
        let title = clean(title.as_deref());
        let title = title.ok_or_else(|| Error::invalid("an item needs a title"))?;
        fix(&mut item.title, Some(title), "title", &mut fixed);
    }
    fix(&mut item.body, change.body, "body", &mut fixed);
    fix(&mut item.due_on, change.due_on, "due_on", &mut fixed);
    fix(
        &mut item.start_time,
        change.start_time,
        "start_time",
        &mut fixed,
    );
    fix(&mut item.end_time, change.end_time, "end_time", &mut fixed);
    fix(&mut item.priority, change.priority, "priority", &mut fixed);
    fix(&mut item.target, change.target, "target", &mut fixed);
    fix(&mut item.value, change.value, "value", &mut fixed);

    let place = (item.place_kind, item.place_key.clone());
    let place = if change.place_kind.is_some() || change.place_key.is_some() {
        let asked = (change.place_kind.flatten(), change.place_key.flatten());
        if asked.0.is_some() != asked.1.is_some() {
            return Err(Error::invalid("place_kind and place_key go together"));
        }
        check_place(item.kind, asked.0)?;
        let mut place = place;
        fix(&mut place, Some(asked), "place", &mut fixed);
        place
    } else if check_place(item.kind, place.0).is_err() {
        // The new kind cannot go there.
        (None, None)
    } else {
        place
    };
    (item.place_kind, item.place_key) = place;
    item.corrections = Some(Json(fixed));
    store.save(&item)?;
    Ok(item)
}

fn fix<T: PartialEq>(field: &mut T, new: Option<T>, name: &str, fixed: &mut Vec<String>) {
    if let Some(new) = new.filter(|new| new != field) {
        *field = new;
        if !fixed.iter().any(|known| known == name) {
            fixed.push(name.to_owned());
        }
    }
}

fn check_waiting(item: &CaptureItem, verb: &str) -> Result<()> {
    if item.state == ItemState::Proposed {
        return Ok(());
    }
    let state = spaced(item.state.word());
    Err(Error::Conflict(format!(
        "this item is {state}, so you can't {verb}"
    )))
}

fn check_place(kind: ItemKind, place: Option<PlaceKind>) -> Result<()> {
    match place.filter(|place| !kind.places().contains(place)) {
        None => Ok(()),
        Some(place) => Err(Error::Invalid(format!(
            "a {} cannot go under a {place}",
            spaced(kind.word())
        ))),
    }
}

pub fn approve(store: &Store<'_>, item: &mut CaptureItem) -> Result<()> {
    check_waiting(item, "approve")?;
    let capture = store.need(item.capture_id)?;
    file(store, item, &capture)?;
    decide(store, item, ItemState::Approved);
    Ok(())
}

/// Files the capture's waiting items that `wanted` picks. One that cannot be filed stays waiting.
pub fn file_waiting(
    store: &Store<'_>,
    capture: &Capture,
    state: ItemState,
    wanted: impl Fn(&CaptureItem) -> bool,
) -> Result<()> {
    for mut item in items(store, capture.id)? {
        if item.state != ItemState::Proposed || !wanted(&item) {
            continue;
        }
        let filed = store.attempt(|| {
            file(store, &mut item, capture)?;
            decide(store, &mut item, state);
            store.save(&item)
        });
        if let Err(Error::Database(error)) = filed {
            return Err(error.into());
        }
    }
    Ok(())
}

pub fn discard(store: &Store<'_>, item: &mut CaptureItem) -> Result<()> {
    check_step(item, ItemState::Discarded, &[ItemState::Proposed])?;
    decide(store, item, ItemState::Discarded);
    Ok(())
}

/// Back to waiting: a note or habit tick filed at once is taken back, a discarded item returns.
pub fn undo(store: &Store<'_>, item: &mut CaptureItem) -> Result<()> {
    let from = [ItemState::AutoFiled, ItemState::Discarded];
    check_step(item, ItemState::Proposed, &from)?;
    if item.state == ItemState::AutoFiled {
        take_back(store, item)?;
    }
    item.state = ItemState::Proposed;
    item.result_kind = None;
    item.result_id = None;
    item.decided_at = None;
    Ok(())
}

fn check_step(item: &CaptureItem, to: ItemState, from: &[ItemState]) -> Result<()> {
    if from.contains(&item.state) {
        return Ok(());
    }
    let now = item.state;
    Err(Error::Invalid(format!(
        "an item that is {now} cannot become {to}"
    )))
}

fn decide(store: &Store<'_>, item: &mut CaptureItem, state: ItemState) {
    item.state = state;
    item.decided_at = Some(store.now());
}

fn take_back(store: &Store<'_>, item: &CaptureItem) -> Result<()> {
    match (item.kind, &item.target, item.due_on) {
        (ItemKind::Note, ..) => {
            if let Some(note) = item.result_id {
                store.delete::<Note>(note)?;
            }
            Ok(())
        }
        (ItemKind::HabitTick, Some(slug), Some(day)) => match item.result_id {
            Some(_) => clear_day(store, habit(store, slug)?.id, day),
            None => Ok(()),
        },
        _ => Err(Error::conflict(
            "only a note or a habit tick can be undone here",
        )),
    }
}

/// Makes what the item describes, and notes on it what was made.
fn file(store: &Store<'_>, item: &mut CaptureItem, capture: &Capture) -> Result<()> {
    check_place(item.kind, item.place_kind)?;
    let day = item.due_on.unwrap_or(capture.occurred_on);
    let place = item.place_kind;
    let place_key = item.place_key.as_deref().unwrap_or_default();
    let title = item.title.clone();
    let (kind, id) = match item.kind {
        ItemKind::Task => {
            let parent = place.and_then(|place| Kind::of(place.word()));
            let task = add_task(
                store,
                NewTask {
                    title,
                    description: item.body.clone(),
                    parent_id: parent.map(|_| id_in(place_key)).transpose()?,
                    parent_kind: parent.map(Parent),
                    priority: item.priority.unwrap_or_default(),
                    due_on: item.due_on,
                    ..NewTask::default()
                },
            )?;
            if let Some(start) = item.start_time {
                let (start, end) = session(store, day, start, item.end_time);
                schedule(store, task.1, start, end)?;
            }
            ("task", Some(task.1))
        }
        ItemKind::Note => {
            let place = place.map(|kind| place_named(store, kind, place_key));
            let text = item.body.as_deref().filter(|body| !body.is_empty());
            let text = text.unwrap_or(&title);
            let on = capture.occurred_on;
            let note = add_note(store, text, on, place.transpose()?, Some(item.id))?;
            ("note", Some(note.id))
        }
        ItemKind::HabitTick => {
            let habit = habit(store, target(item, "a habit tick needs a habit")?)?;
            let known = is_done(store, habit.id, day)?;
            set_day(store, &habit, day, MarkResult::Done)?;
            item.due_on = Some(day);
            // Without an id, Undo leaves the tick: it was yours before the capture.
            ("habit", (!known).then_some(habit.id))
        }
        ItemKind::MetricValue => {
            let metric = target(item, "a value needs a metric")?;
            let value = item
                .value
                .ok_or_else(|| Error::invalid("a value needs a number"))?;
            let entry = NewEntry {
                value: Some(EntryValue::Number(value)),
                occurred_on: Some(day),
                occurred_at: None,
                note: None,
                source: Source::Api,
            };
            let entry = log_entry(store, metric, entry)?;
            item.due_on = Some(day);
            ("entry", Some(entry.id))
        }
        ItemKind::Goal | ItemKind::SideQuest | ItemKind::Ambition => {
            let kind = match item.kind {
                ItemKind::Goal => Kind::Goal,
                ItemKind::SideQuest => Kind::SideQuest,
                _ => Kind::Ambition,
            };
            // A goal can go under an ambition; the others go nowhere.
            let under = place.map(|_| id_in(place_key)).transpose()?;
            let change = Change {
                title: Some(Some(title)),
                description: Some(item.body.clone()),
                due_on: Some(item.due_on),
                parents: under.map(|id| vec![Key(Kind::Ambition, id)]),
                ..Change::default()
            };
            (kind.word(), Some(add(store, kind, change)?.1))
        }
        ItemKind::CompleteTask => {
            let task = id_in(target(item, "say which task you finished")?)?;
            let done = TaskChange {
                status: Some(TaskStatus::Completed),
                ..TaskChange::default()
            };
            change_task(store, task, done)?;
            ("task", Some(task))
        }
    };
    item.result_kind = Some(kind.to_owned());
    item.result_id = id;
    Ok(())
}

fn target<'a>(item: &'a CaptureItem, missing: &str) -> Result<&'a str> {
    let target = item.target.as_deref().filter(|target| !target.is_empty());
    target.ok_or_else(|| Error::invalid(missing))
}

fn id_in(key: &str) -> Result<i64> {
    let id = key.trim().parse();
    id.map_err(|_| Error::Invalid(format!("{} is not an id", quoted(key))))
}

/// When a session you said the time of starts and ends.
fn session(
    store: &Store<'_>,
    day: Day,
    start: TimeText,
    end: Option<TimeText>,
) -> (Instant, Instant) {
    let at = |time: TimeText| {
        let past = time.0 - time.minutes() * 60_000_000;
        Instant(store.at(day, time.minutes()).0 + past)
    };
    let (from, to) = (at(start), at(session_end(start, end)));
    // The night the clocks go forward skips an hour, so the times said can end up reversed.
    if to <= from {
        (from, from.plus_minutes(SESSION_MINUTES))
    } else {
        (from, to)
    }
}
