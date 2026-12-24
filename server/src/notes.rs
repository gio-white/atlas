//! Notes: thoughts you keep, on an item or on none. docs/domain/capture.md

use rusqlite::{OptionalExtension, ToSql, params_from_iter};
use serde::Serialize;

use crate::app::{Route, delete, get, patch, post};
use crate::base::*;
use crate::db::{Note, PlaceKind};
use crate::habits::habit;

pub fn routes() -> Vec<Route> {
    vec![
        get("/notes", |store, ask| {
            let linked: Option<bool> = ask.query("linked")?;
            let place = place_asked(ask.query("link_kind")?, ask.query("link_id")?)?;
            json(notes(store, linked, place)?)
        }),
        post("/notes", |store, ask| {
            let (text, day, kind, id) = ask.loose_body(|body| {
                Ok((
                    body.need::<String>("text")?,
                    body.get("occurred_on")?,
                    body.get("link_kind")?,
                    body.get("link_id")?,
                ))
            })?;
            if text.is_empty() {
                let issue = Issue::new(
                    "string_too_short",
                    "String should have at least 1 character",
                );
                return Err(issue.inside("text").inside("body").into());
            }
            let place = place_asked(kind, id)?;
            let day = day.unwrap_or_else(|| store.today());
            created(NoteOut::of(
                store,
                add_note(store, &text, day, place, None)?,
            )?)
        }),
        patch("/notes/{id}", |store, ask| {
            let (text, day, kind, id) = ask.loose_body(|body| {
                Ok((
                    body.sent::<String>("text")?,
                    body.get("occurred_on")?,
                    body.sent("link_kind")?,
                    body.sent("link_id")?,
                ))
            })?;
            let mut note: Note = store.need(ask.id()?)?;
            if let Some(text) = text {
                note.text = needed_text(text.as_deref())?;
            }
            note.occurred_on = day.unwrap_or(note.occurred_on);
            if kind.is_some() || id.is_some() {
                hang(store, &mut note, place_asked(kind.flatten(), id.flatten())?)?;
            }
            note.updated_at = store.now();
            store.save(&note)?;
            json(NoteOut::of(store, note)?)
        }),
        delete("/notes/{id}", |store, ask| {
            let note: Note = store.need(ask.id()?)?;
            store.delete::<Note>(note.id)?;
            empty()
        }),
    ]
}

/// Where a note hangs: the kind and id of something in Atlas.
pub type Place = (PlaceKind, i64);

fn place_asked(kind: Option<PlaceKind>, id: Option<i64>) -> Result<Option<Place>> {
    match (kind, id) {
        (None, None) => Ok(None),
        (Some(kind), Some(id)) => Ok(Some((kind, id))),
        _ => Err(Error::invalid("link_kind and link_id go together")),
    }
}

/// The place a captured item names: by its id, or a habit by its slug.
pub fn place_named(store: &Store<'_>, kind: PlaceKind, key: &str) -> Result<Place> {
    let id = match kind {
        PlaceKind::Habit => {
            habit(store, key)
                .map_err(|_| Error::Invalid(format!("habit {} does not exist", quoted(key))))?
                .id
        }
        _ => key
            .trim()
            .parse()
            .map_err(|_| Error::Invalid(format!("{} is not a {kind} id", quoted(key))))?,
    };
    Ok((kind, id))
}

/// Something a note can hang on, as it is called now.
pub struct Named {
    /// The slug of a habit, else the id.
    pub key: String,
    pub label: String,
}

pub fn named(store: &Store<'_>, (kind, id): Place) -> Result<Option<Named>> {
    // A kind is called like its table.
    let sql = match kind {
        PlaceKind::Habit => "SELECT slug, name FROM habit WHERE id = ?",
        kind => &format!("SELECT CAST(id AS TEXT), title FROM {kind} WHERE id = ?"),
    };
    let mut query = store.db.prepare_cached(sql)?;
    let found = query.query_row([id], |row| {
        Ok(Named {
            key: row.get(0)?,
            label: row.get(1)?,
        })
    });
    Ok(found.optional()?)
}

pub fn add_note(
    store: &Store<'_>,
    text: &str,
    day: Day,
    place: Option<Place>,
    capture_item: Option<i64>,
) -> Result<Note> {
    let mut note = Note {
        id: 0,
        text: needed_text(Some(text))?,
        occurred_on: day,
        ambition_id: None,
        goal_id: None,
        milestone_id: None,
        chapter_id: None,
        side_quest_id: None,
        task_id: None,
        habit_id: None,
        capture_item_id: capture_item,
        created_at: store.now(),
        updated_at: store.now(),
    };
    hang(store, &mut note, place)?;
    store.add(note)
}

fn needed_text(text: Option<&str>) -> Result<String> {
    clean(text).ok_or_else(|| Error::invalid("a note needs some text"))
}

impl Note {
    /// Its link to each kind of thing.
    fn links(&mut self) -> [(PlaceKind, &mut Option<i64>); 7] {
        [
            (PlaceKind::Ambition, &mut self.ambition_id),
            (PlaceKind::Goal, &mut self.goal_id),
            (PlaceKind::Milestone, &mut self.milestone_id),
            (PlaceKind::Chapter, &mut self.chapter_id),
            (PlaceKind::SideQuest, &mut self.side_quest_id),
            (PlaceKind::Task, &mut self.task_id),
            (PlaceKind::Habit, &mut self.habit_id),
        ]
    }
}

/// Hangs the note on one place, or on none.
fn hang(store: &Store<'_>, note: &mut Note, place: Option<Place>) -> Result<()> {
    if let Some((kind, id)) = place
        && named(store, (kind, id))?.is_none()
    {
        let kind = spaced(kind.word());
        return Err(Error::Invalid(format!("{kind} {id} does not exist")));
    }
    for (kind, link) in note.links() {
        *link = place.filter(|place| place.0 == kind).map(|place| place.1);
    }
    Ok(())
}

/// The newest 200 notes. `linked` keeps those that hang on something, or those that do not.
fn notes(store: &Store<'_>, linked: Option<bool>, place: Option<Place>) -> Result<Vec<NoteOut>> {
    const ANY: &str = "COALESCE(ambition_id, goal_id, milestone_id, chapter_id, side_quest_id, \
                       task_id, habit_id)";
    let mut wanted = vec!["1".to_owned()];
    let mut values: Vec<&dyn ToSql> = Vec::new();
    if let Some(linked) = linked {
        wanted.push(format!("{ANY} IS {}NULL", if linked { "NOT " } else { "" }));
    }
    if let Some((kind, id)) = &place {
        wanted.push(format!("{kind}_id = ?"));
        values.push(id);
    }
    let rows: Vec<Note> = store.rows(
        &format!(
            "WHERE {} ORDER BY occurred_on DESC, id DESC LIMIT 200",
            wanted.join(" AND ")
        ),
        params_from_iter(values),
    )?;
    let rows = rows.into_iter();
    rows.map(|note| NoteOut::of(store, note)).collect()
}

#[derive(Serialize)]
struct NoteOut {
    id: i64,
    text: String,
    occurred_on: Day,
    link: Option<Link>,
    capture_item_id: Option<i64>,
    created_at: Instant,
    updated_at: Instant,
}

#[derive(Serialize)]
struct Link {
    kind: PlaceKind,
    id: i64,
    key: String,
    label: String,
}

impl NoteOut {
    fn of(store: &Store<'_>, mut note: Note) -> Result<Self> {
        let places = note.links();
        let place = places.iter().find_map(|(kind, id)| Some((*kind, (**id)?)));
        let link = match place {
            None => None,
            Some((kind, id)) => named(store, (kind, id))?.map(|Named { key, label }| Link {
                kind,
                id,
                key,
                label,
            }),
        };
        Ok(Self {
            id: note.id,
            text: note.text,
            occurred_on: note.occurred_on,
            link,
            capture_item_id: note.capture_item_id,
            created_at: note.created_at,
            updated_at: note.updated_at,
        })
    }
}
