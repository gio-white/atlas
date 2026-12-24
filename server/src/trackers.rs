//! Metrics, the entries you log on them, and the journal (one text metric).
//! docs/domain/trackers-and-entries.md, docs/domain/journal.md

use serde::Serialize;

use crate::app::{Route, delete, get, patch, post};
use crate::base::*;
use crate::db::*;

const JOURNAL: &str = "journal";

pub fn routes() -> Vec<Route> {
    vec![
        get("/metrics", |store, ask| {
            json(metrics(store, ask.flag("include_archived")?)?)
        }),
        post("/metrics", |store, ask| {
            let new = ask.body(|body| {
                Ok(NewMetric {
                    slug: body.get("slug")?,
                    value_type: body.need("value_type")?,
                    aggregation: body.need("aggregation")?,
                    name: body.get("name")?,
                    unit: body.get("unit")?,
                    direction: body.or("direction", Direction::Neutral)?,
                    origin: MetricOrigin::Manual,
                })
            })?;
            created(create_metric(store, new)?)
        }),
        get("/metrics/{slug}", |store, ask| {
            json(metric(store, ask.slug())?)
        }),
        patch("/metrics/{slug}", update_metric),
        post("/metrics/{slug}/archive", |store, ask| {
            let mut metric = metric(store, ask.slug())?;
            if metric.archived_at.is_some() {
                return Err(Error::Invalid(format!(
                    "metric {} is already archived",
                    quoted(&metric.slug)
                )));
            }
            metric.archived_at = Some(store.now());
            store.save(&metric)?;
            json(metric)
        }),
        get("/entries", list_entries),
        post("/entries", |store, ask| {
            let (metric, value, occurred_on, occurred_at, note) = ask.body(|body| {
                Ok((
                    body.need::<String>("metric")?,
                    body.get("value")?,
                    body.get("occurred_on")?,
                    body.get("occurred_at")?,
                    body.get("note")?,
                ))
            })?;
            let new = NewEntry {
                value,
                occurred_on,
                occurred_at,
                note,
                source: Source::Api,
            };
            created(shown(store, log_entry(store, &metric, new)?)?)
        }),
        patch("/entries/{id}", amend_entry),
        delete("/entries/{id}", |store, ask| {
            let entry: Entry = store.need(ask.id()?)?;
            store.run("DELETE FROM screen_session WHERE entry_id = ?", [entry.id])?;
            store.delete::<Entry>(entry.id)?;
            empty()
        }),
        get("/journal", |store, ask| {
            json(journal_day(store, ask.query("as_of")?)?)
        }),
        post("/journal", |store, ask| {
            let (text, occurred_on) =
                ask.body(|body| Ok((body.need::<String>("text")?, body.get("occurred_on")?)))?;
            let text = clean(Some(&text))
                .ok_or_else(|| Error::invalid("journal text must not be empty"))?;
            journal_metric(store)?;
            let new = NewEntry {
                value: Some(EntryValue::Text(text)),
                occurred_on,
                occurred_at: None,
                note: None,
                source: Source::Api,
            };
            created(shown(store, log_entry(store, JOURNAL, new)?)?)
        }),
    ]
}

// --- Metrics ---------------------------------------------------------------------------------

pub struct NewMetric {
    pub slug: Option<String>,
    pub name: Option<String>,
    pub value_type: ValueType,
    pub aggregation: Aggregation,
    pub unit: Option<String>,
    pub direction: Direction,
    pub origin: MetricOrigin,
}

pub fn metrics(store: &Store<'_>, include_archived: bool) -> Result<Vec<Metric>> {
    store.rows(
        "WHERE ? OR archived_at IS NULL ORDER BY slug",
        [include_archived],
    )
}

pub fn metric(store: &Store<'_>, slug: &str) -> Result<Metric> {
    store.need_slug(&normalize_slug(slug)?)
}

/// Without a slug it is made from the name, so people only type a name.
pub fn create_metric(store: &Store<'_>, new: NewMetric) -> Result<Metric> {
    let name = clean(new.name.as_deref());
    let slug = match (&new.slug, &name) {
        (Some(slug), _) => normalize_slug(slug)?,
        (None, Some(name)) => slug_from_name(name)?,
        (None, None) => return Err(Error::invalid("a metric needs a name or a slug")),
    };
    store.free_slug::<Metric>(&slug)?;
    store.add(Metric {
        id: 0,
        name: name.unwrap_or_else(|| display_name(&slug)),
        slug,
        value_type: new.value_type,
        unit: new.unit,
        aggregation: new.aggregation,
        direction: new.direction,
        origin: new.origin,
        archived_at: None,
    })
}

fn update_metric(store: &Store<'_>, ask: &Request) -> Result<Reply> {
    let (name, unit, direction) = ask.body(|body| {
        Ok((
            body.get::<String>("name")?,
            body.sent("unit")?,
            body.get("direction")?,
        ))
    })?;
    let mut metric = metric(store, ask.slug())?;
    if let Some(name) = name {
        if name.trim().is_empty() {
            return Err(Error::invalid("name must be a non-empty string"));
        }
        metric.name = name;
    }
    if let Some(unit) = unit {
        metric.unit = unit;
    }
    if let Some(direction) = direction {
        metric.direction = direction;
    }
    store.save(&metric)?;
    json(metric)
}

// --- Entries ---------------------------------------------------------------------------------

/// A value as it comes in: a yes or no, a number, or text.
pub enum EntryValue {
    Answer(bool),
    Number(f64),
    Text(String),
}

impl Field for EntryValue {
    fn read(value: &Value) -> Result<Self, Issue> {
        match value {
            Value::Bool(answer) => Ok(Self::Answer(*answer)),
            Value::Number(_) => f64::read(value).map(Self::Number),
            Value::String(text) => Ok(Self::Text(text.clone())),
            _ => Err(Issue::new(
                "value_type",
                "Input should be a boolean, a number, or a string",
            )),
        }
    }
}

pub struct NewEntry {
    pub value: Option<EntryValue>,
    /// Today when empty.
    pub occurred_on: Option<Day>,
    pub occurred_at: Option<Instant>,
    pub note: Option<String>,
    pub source: Source,
}

#[derive(Serialize)]
pub struct EntryOut {
    id: i64,
    metric: String,
    occurred_on: Day,
    occurred_at: Option<Instant>,
    value_num: Option<f64>,
    value_bool: Option<bool>,
    value_text: Option<String>,
    note: Option<String>,
    source: Source,
    created_at: Instant,
}

impl EntryOut {
    fn of(entry: Entry, metric: String) -> Self {
        Self {
            id: entry.id,
            metric,
            occurred_on: entry.occurred_on,
            occurred_at: entry.occurred_at,
            value_num: entry.value_num,
            value_bool: entry.value_bool,
            value_text: entry.value_text,
            note: entry.note,
            source: entry.source,
            created_at: entry.created_at,
        }
    }
}

fn shown(store: &Store<'_>, entry: Entry) -> Result<EntryOut> {
    let metric: Metric = store.need(entry.metric_id)?;
    Ok(EntryOut::of(entry, metric.slug))
}

/// Newest first. `include_automatic=false` leaves out what device data wrote rather than you
/// typed: the minutes each screen session puts on its app's metric.
fn list_entries(store: &Store<'_>, ask: &Request) -> Result<Reply> {
    let limit = ask.count("limit", 200, 1, 1000)?;
    let start: Option<Day> = ask.query("start_on")?;
    let end: Option<Day> = ask.query("end_on")?;
    let automatic: bool = ask.query("include_automatic")?.unwrap_or(true);
    if start.zip(end).is_some_and(|(start, end)| start > end) {
        return Err(Error::invalid("start_on must be on or before end_on"));
    }
    let wanted = match ask.query::<String>("metric")? {
        Some(slug) => Some(metric(store, &slug)?.id),
        None => None,
    };
    let slugs: std::collections::HashMap<i64, String> = store
        .query("SELECT id, slug FROM metric", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?
        .into_iter()
        .collect();
    let entries: Vec<Entry> = store.rows(
        "WHERE (?1 IS NULL OR metric_id = ?1)
             AND (?2 OR metric_id NOT IN (SELECT id FROM metric WHERE origin = 'SCREEN'))
             AND (?3 IS NULL OR occurred_on >= ?3) AND (?4 IS NULL OR occurred_on <= ?4)
         ORDER BY occurred_on DESC, created_at DESC, id DESC LIMIT ?5",
        rusqlite::params![wanted, automatic, start, end, limit],
    )?;
    let out: Vec<EntryOut> = entries
        .into_iter()
        .map(|entry| {
            let slug = slugs[&entry.metric_id].clone();
            EntryOut::of(entry, slug)
        })
        .collect();
    json(out)
}

/// Logs a value. On a screen app's metric it also becomes a screen session.
pub fn log_entry(store: &Store<'_>, metric_slug: &str, new: NewEntry) -> Result<Entry> {
    let entry = record_entry(store, &metric(store, metric_slug)?, new)?;
    link_screen_session(store, &entry)?;
    Ok(entry)
}

/// Logs a value on a metric, and nothing else.
pub fn record_entry(store: &Store<'_>, metric: &Metric, new: NewEntry) -> Result<Entry> {
    if metric.archived_at.is_some() {
        return Err(Error::Invalid(format!(
            "metric {} is archived",
            quoted(&metric.slug)
        )));
    }
    let mut entry = Entry {
        id: 0,
        metric_id: metric.id,
        occurred_on: new.occurred_on.unwrap_or_else(|| store.today()),
        occurred_at: new.occurred_at,
        value_num: None,
        value_bool: None,
        value_text: None,
        note: new.note,
        source: new.source,
        created_at: store.now(),
    };
    set_value(&mut entry, metric.value_type, new.value)?;
    store.add(entry)
}

fn amend_entry(store: &Store<'_>, ask: &Request) -> Result<Reply> {
    let (value, occurred_on, occurred_at, note) = ask.body(|body| {
        Ok((
            body.sent("value")?,
            body.sent::<Day>("occurred_on")?,
            body.sent("occurred_at")?,
            body.sent("note")?,
        ))
    })?;
    let mut entry: Entry = store.need(ask.id()?)?;
    if let Some(value) = value {
        let metric: Metric = store.need(entry.metric_id)?;
        set_value(&mut entry, metric.value_type, value)?;
    }
    if let Some(day) = occurred_on {
        entry.occurred_on = day.ok_or_else(|| Error::invalid("occurred_on must be a date"))?;
    }
    if let Some(at) = occurred_at {
        entry.occurred_at = at;
    }
    if let Some(note) = note {
        entry.note = note;
    }
    store.save(&entry)?;
    let linked: Option<ScreenSession> = store.first("WHERE entry_id = ?", [entry.id])?;
    match (linked, entry.value_num) {
        (None, _) => link_screen_session(store, &entry)?,
        (Some(mut session), Some(minutes)) if minutes > 0.0 => {
            session.started_at = None;
            session.ended_at = None;
            session.minutes = minutes;
            session.occurred_on = entry.occurred_on;
            session.note.clone_from(&entry.note);
            store.save(&session)?;
        }
        _ => {}
    }
    json(shown(store, entry)?)
}

/// Puts a value in the column its metric's type calls for. A yes needs no value.
fn set_value(entry: &mut Entry, kind: ValueType, value: Option<EntryValue>) -> Result<()> {
    (entry.value_num, entry.value_bool, entry.value_text) = (None, None, None);
    let wrong = |words: String| Err(Error::Invalid(words));
    match (kind, value) {
        (ValueType::Bool, None) => entry.value_bool = Some(true),
        (ValueType::Bool, Some(EntryValue::Answer(answer))) => entry.value_bool = Some(answer),
        (ValueType::Bool, _) => {
            return wrong("bool metrics expect a boolean value, or omit the value for true".into());
        }
        (ValueType::Text, Some(EntryValue::Text(text))) => entry.value_text = Some(text),
        (ValueType::Text, None) => return wrong("text metrics require a value".into()),
        (ValueType::Text, _) => return wrong("text metrics expect a string value".into()),
        (_, Some(EntryValue::Number(number))) => entry.value_num = Some(number),
        (_, None) => return wrong(format!("{kind} metrics require a numeric value")),
        (_, _) => return wrong(format!("{kind} metrics expect a numeric value")),
    }
    Ok(())
}

/// Minutes logged on a screen app's metric are screen time too.
fn link_screen_session(store: &Store<'_>, entry: &Entry) -> Result<()> {
    let Some(minutes) = entry.value_num.filter(|minutes| *minutes > 0.0) else {
        return Ok(());
    };
    let app: Option<ScreenApp> = store.first("WHERE metric_id = ?", [entry.metric_id])?;
    if let Some(app) = app {
        store.add(ScreenSession {
            id: 0,
            app_id: app.id,
            device_id: None,
            started_at: None,
            ended_at: None,
            minutes,
            occurred_on: entry.occurred_on,
            note: entry.note.clone(),
            source: entry.source,
            created_at: store.now(),
            entry_id: Some(entry.id),
        })?;
    }
    Ok(())
}

// --- Journal ---------------------------------------------------------------------------------

#[derive(Serialize)]
struct JournalDay {
    as_of: Day,
    text: Option<String>,
    entry_id: Option<i64>,
}

/// The day's latest text.
fn journal_day(store: &Store<'_>, as_of: Option<Day>) -> Result<JournalDay> {
    let as_of = as_of.unwrap_or_else(|| store.today());
    let metric = journal_metric(store)?;
    let latest: Option<Entry> = store.first(
        "WHERE metric_id = ? AND occurred_on = ?
         ORDER BY COALESCE(occurred_at, '') DESC, created_at DESC, id DESC",
        rusqlite::params![metric.id, as_of],
    )?;
    Ok(JournalDay {
        as_of,
        entry_id: latest.as_ref().map(|entry| entry.id),
        text: latest.and_then(|entry| entry.value_text),
    })
}

/// The metric behind the journal, made on first use and never set up by hand.
fn journal_metric(store: &Store<'_>) -> Result<Metric> {
    let Some(metric) = store.by_slug::<Metric>(JOURNAL)? else {
        return create_metric(
            store,
            NewMetric {
                slug: Some(JOURNAL.into()),
                name: Some("Journal".into()),
                value_type: ValueType::Text,
                aggregation: Aggregation::Last,
                unit: None,
                direction: Direction::Neutral,
                origin: MetricOrigin::Journal,
            },
        );
    };
    if metric.archived_at.is_some() {
        return Err(Error::invalid("metric 'journal' is archived"));
    }
    if metric.value_type != ValueType::Text {
        return Err(Error::Invalid(format!(
            "metric 'journal' exists with value_type {}; expected text",
            quoted(metric.value_type.word())
        )));
    }
    Ok(metric)
}
