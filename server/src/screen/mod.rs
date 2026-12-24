//! Screen time: apps in judged categories, the sessions spent on them, and caps.
//! docs/domain/screen-time.md

mod caps;
mod report;

use std::collections::HashMap;
use std::rc::Rc;

use rusqlite::params;
use serde::Serialize;

pub use report::{Dashboard, DayBar, daily_bars, dashboard, period_figures};

use crate::app::{Route, delete, get, patch, post};
use crate::base::*;
use crate::db::*;
use crate::trackers::{EntryValue, NewEntry, record_entry};

/// The `target_slug` of a cap on all screen time.
const ALL: &str = "all";
const DAILY_MAX_DAYS: i32 = 366;

pub fn routes() -> Vec<Route> {
    let mut routes = vec![
        get("/screen/view", |store, ask| {
            json(report::screen_day(store, day(store, ask)?)?)
        }),
        get("/screen/dashboard", |store, ask| {
            let period = ask.query("period")?.unwrap_or(Period::Week);
            json(report::dashboard(store, day(store, ask)?, period)?)
        }),
        get("/screen/daily", |store, ask| {
            let (start, end): (Day, Day) = (ask.query_need("start")?, ask.query_need("end")?);
            if end < start {
                return Err(Error::invalid("end must be on or after start"));
            }
            if end - start + 1 > DAILY_MAX_DAYS {
                return Err(Error::Invalid(format!(
                    "a span is at most {DAILY_MAX_DAYS} days"
                )));
            }
            json(report::daily_bars(&spells(store, start, end)?, start, end))
        }),
    ];
    routes.extend(category_routes());
    routes.extend(app_routes());
    routes.extend(cap_routes());
    routes.extend(device_routes());
    routes.extend(session_routes());
    routes
}

fn day(store: &Store<'_>, ask: &Request) -> Result<Day> {
    Ok(ask.query("as_of")?.unwrap_or_else(|| store.today()))
}

/// A name as it was sent: kept as it is, refused when blank.
fn renamed(name: String) -> Result<String> {
    if name.trim().is_empty() {
        return Err(Error::invalid("name must be a non-empty string"));
    }
    Ok(name)
}

fn in_use<T: Table>(slug: &str, archived_at: Option<Instant>) -> Result<()> {
    if archived_at.is_some() {
        return Err(Error::Invalid(format!(
            "{} {} is archived",
            T::NAME,
            quoted(slug)
        )));
    }
    Ok(())
}

// --- Categories ------------------------------------------------------------------------------

fn category_routes() -> Vec<Route> {
    vec![
        get("/screen/categories", |store, ask| {
            json(categories(store, ask.flag("include_archived")?)?)
        }),
        post("/screen/categories", |store, ask| {
            let (slug, judgment, name) = ask.body(|body| {
                Ok((
                    body.need::<String>("slug")?,
                    body.need("judgment")?,
                    body.get("name")?,
                ))
            })?;
            let slug = normalize_slug(&slug)?;
            store.free_slug::<ScreenCategory>(&slug)?;
            created(store.add(ScreenCategory {
                id: 0,
                name: name.unwrap_or_else(|| display_name(&slug)),
                slug,
                judgment,
                archived_at: None,
            })?)
        }),
        get("/screen/categories/{slug}", |store, ask| {
            json(category(store, ask.slug())?)
        }),
        patch("/screen/categories/{slug}", |store, ask| {
            let (name, judgment) =
                ask.body(|body| Ok((body.get("name")?, body.get("judgment")?)))?;
            let mut row = category(store, ask.slug())?;
            if let Some(name) = name {
                row.name = renamed(name)?;
            }
            if let Some(judgment) = judgment {
                row.judgment = judgment;
                store.run(
                    "UPDATE metric SET direction = ? WHERE id IN
                         (SELECT metric_id FROM screen_app
                          WHERE category_id = ? AND archived_at IS NULL)",
                    params![better(judgment), row.id],
                )?;
            }
            store.save(&row)?;
            json(row)
        }),
    ]
}

pub fn categories(store: &Store<'_>, include_archived: bool) -> Result<Vec<ScreenCategory>> {
    store.rows(
        "WHERE ? OR archived_at IS NULL ORDER BY slug",
        [include_archived],
    )
}

pub fn category(store: &Store<'_>, slug: &str) -> Result<ScreenCategory> {
    store.need_slug(&normalize_slug(slug)?)
}

fn open_category(store: &Store<'_>, slug: &str) -> Result<ScreenCategory> {
    let row = category(store, slug)?;
    in_use::<ScreenCategory>(&row.slug, row.archived_at)?;
    Ok(row)
}

/// Whether more minutes of an app are better, by its category.
fn better(judgment: ScreenJudgment) -> Direction {
    match judgment {
        ScreenJudgment::Useful => Direction::HigherIsBetter,
        ScreenJudgment::Waste => Direction::LowerIsBetter,
        ScreenJudgment::Neutral => Direction::Neutral,
    }
}

// --- Apps ------------------------------------------------------------------------------------

/// An app with its category's words and its metric's slug.
#[derive(Clone, Debug)]
pub struct AppInfo {
    pub id: i64,
    pub slug: String,
    pub name: String,
    pub category: String,
    category_name: String,
    pub judgment: ScreenJudgment,
    metric: String,
    archived_at: Option<Instant>,
}

#[derive(Serialize)]
struct AppOut {
    id: i64,
    slug: String,
    name: String,
    category: String,
    metric: String,
    archived_at: Option<Instant>,
}

impl From<AppInfo> for AppOut {
    fn from(app: AppInfo) -> Self {
        Self {
            id: app.id,
            slug: app.slug,
            name: app.name,
            category: app.category,
            metric: app.metric,
            archived_at: app.archived_at,
        }
    }
}

fn app_routes() -> Vec<Route> {
    vec![
        get("/screen/apps", |store, ask| {
            let apps = apps(store, ask.flag("include_archived")?)?;
            json(apps.into_iter().map(AppOut::from).collect::<Vec<_>>())
        }),
        post("/screen/apps", |store, ask| {
            let (slug, category, name) = ask.body(|body| {
                Ok((
                    body.need::<String>("slug")?,
                    body.need::<String>("category")?,
                    body.get("name")?,
                ))
            })?;
            created(shown_app(
                store,
                add_app(store, &slug, &category, name)?.id,
            )?)
        }),
        get("/screen/apps/{slug}", |store, ask| {
            json(shown_app(store, app(store, ask.slug())?.id)?)
        }),
        patch("/screen/apps/{slug}", |store, ask| {
            let (name, category) =
                ask.body(|body| Ok((body.get("name")?, body.get::<String>("category")?)))?;
            let mut row = app(store, ask.slug())?;
            let mut metric: Metric = store.need(row.metric_id)?;
            if let Some(name) = name {
                row.name = renamed(name)?;
                metric.name.clone_from(&row.name);
            }
            if let Some(slug) = category {
                let category = open_category(store, &slug)?;
                row.category_id = category.id;
                metric.direction = better(category.judgment);
            }
            store.save(&metric)?;
            store.save(&row)?;
            json(shown_app(store, row.id)?)
        }),
    ]
}

pub fn apps(store: &Store<'_>, include_archived: bool) -> Result<Vec<AppInfo>> {
    store.query(
        "SELECT a.id, a.slug, a.name, c.slug, c.name, c.judgment, m.slug, a.archived_at
         FROM screen_app a JOIN screen_category c ON c.id = a.category_id
         JOIN metric m ON m.id = a.metric_id
         WHERE ? OR a.archived_at IS NULL ORDER BY a.slug",
        [include_archived],
        |row| {
            Ok(AppInfo {
                id: row.get(0)?,
                slug: row.get(1)?,
                name: row.get(2)?,
                category: row.get(3)?,
                category_name: row.get(4)?,
                judgment: row.get(5)?,
                metric: row.get(6)?,
                archived_at: row.get(7)?,
            })
        },
    )
}

pub fn app(store: &Store<'_>, slug: &str) -> Result<ScreenApp> {
    store.need_slug(&normalize_slug(slug)?)
}

fn shown_app(store: &Store<'_>, id: i64) -> Result<AppOut> {
    let known = apps(store, true)?.into_iter().find(|app| app.id == id);
    known
        .map(AppOut::from)
        .ok_or_else(|| Error::no_id(ScreenApp::NAME, id))
}

/// Adds an app and the metric its minutes are also logged on, under the same slug.
pub fn add_app(
    store: &Store<'_>,
    slug: &str,
    category: &str,
    name: Option<String>,
) -> Result<ScreenApp> {
    let slug = normalize_slug(slug)?;
    store.free_slug::<ScreenApp>(&slug)?;
    store.free_slug::<Metric>(&slug)?;
    let category = open_category(store, category)?;
    let name = name.filter(|name| !name.is_empty());
    let name = name.unwrap_or_else(|| display_name(&slug));
    add_app_in(store, &category, slug, name)
}

/// Adds an app whose slug is free for it and for its metric.
pub fn add_app_in(
    store: &Store<'_>,
    category: &ScreenCategory,
    slug: String,
    name: String,
) -> Result<ScreenApp> {
    let metric = store.add(Metric {
        id: 0,
        slug: slug.clone(),
        name: name.clone(),
        value_type: ValueType::Duration,
        unit: Some("min".into()),
        aggregation: Aggregation::Sum,
        direction: better(category.judgment),
        origin: MetricOrigin::Screen,
        archived_at: None,
    })?;
    store.add(ScreenApp {
        id: 0,
        slug,
        name,
        category_id: category.id,
        metric_id: metric.id,
        archived_at: None,
    })
}

// --- Caps ------------------------------------------------------------------------------------

fn cap_routes() -> Vec<Route> {
    vec![
        get("/screen/budgets", |store, _| {
            json(store.rows::<ScreenBudget>("ORDER BY slug", [])?)
        }),
        post("/screen/budgets", |store, ask| {
            let (mut cap, name) = ask.body(|body| {
                let cap = ScreenBudget {
                    id: 0,
                    slug: body.need("slug")?,
                    target_kind: body.need("target_kind")?,
                    target_slug: body.or("target_slug", ALL.into())?,
                    period: body.need("period")?,
                    target_value: body.need("target_value")?,
                    comparator: body.need("comparator")?,
                    name: String::new(),
                    active_from: body.get("active_from")?.unwrap_or_else(|| store.today()),
                    active_to: body.get("active_to")?,
                };
                Ok((cap, body.get::<String>("name")?))
            })?;
            cap.slug = normalize_slug(&cap.slug)?;
            cap.name = name.unwrap_or_else(|| display_name(&cap.slug));
            store.free_slug::<ScreenBudget>(&cap.slug)?;
            created(add_cap(store, cap)?)
        }),
        get("/screen/budgets/{slug}", |store, ask| {
            json(cap(store, ask.slug())?)
        }),
        patch("/screen/budgets/{slug}", |store, ask| {
            let (name, kind, target, value, comparator, active_to) = ask.body(|body| {
                Ok((
                    body.get("name")?,
                    body.get("target_kind")?,
                    body.get::<String>("target_slug")?,
                    body.get("target_value")?,
                    body.get("comparator")?,
                    body.sent("active_to")?,
                ))
            })?;
            let mut cap = cap(store, ask.slug())?;
            if let Some(name) = name {
                cap.name = renamed(name)?;
            }
            if kind.is_some() || target.is_some() {
                cap.target_kind = kind.unwrap_or(cap.target_kind);
                let target = target.unwrap_or(cap.target_slug);
                cap.target_slug = cap_target(store, cap.target_kind, &target)?;
            }
            cap.target_value = value.unwrap_or(cap.target_value);
            cap.comparator = comparator.unwrap_or(cap.comparator);
            cap.active_to = active_to.unwrap_or(cap.active_to);
            check_cap_days(&cap)?;
            store.save(&cap)?;
            json(cap)
        }),
    ]
}

fn cap(store: &Store<'_>, slug: &str) -> Result<ScreenBudget> {
    store.need_slug(&normalize_slug(slug)?)
}

pub fn add_cap(store: &Store<'_>, mut cap: ScreenBudget) -> Result<ScreenBudget> {
    cap.target_slug = cap_target(store, cap.target_kind, &cap.target_slug)?;
    check_cap_days(&cap)?;
    store.add(cap)
}

fn check_cap_days(cap: &ScreenBudget) -> Result<()> {
    if cap.active_to.is_some_and(|last| last < cap.active_from) {
        return Err(Error::invalid("active_to must be on or after active_from"));
    }
    Ok(())
}

fn cap_target(store: &Store<'_>, kind: BudgetTarget, slug: &str) -> Result<String> {
    match kind {
        BudgetTarget::Total => Ok(ALL.into()),
        BudgetTarget::Judgment => match ScreenJudgment::of(slug) {
            Some(judgment) => Ok(judgment.word().into()),
            None => Err(Error::invalid(
                "judgment target must be one of ['useful', 'waste', 'neutral']",
            )),
        },
        BudgetTarget::Category => Ok(open_category(store, slug)?.slug),
    }
}

// --- Devices ---------------------------------------------------------------------------------

fn device_routes() -> Vec<Route> {
    vec![
        get("/screen/devices", |store, ask| {
            json(store.rows::<ScreenDevice>(
                "WHERE ? OR archived_at IS NULL ORDER BY slug",
                [ask.flag("include_archived")?],
            )?)
        }),
        post("/screen/devices", |store, ask| {
            let (slug, name, complete_through) = ask.body(|body| {
                Ok((
                    body.need::<String>("slug")?,
                    body.get("name")?,
                    body.get("complete_through")?,
                ))
            })?;
            let slug = normalize_slug(&slug)?;
            store.free_slug::<ScreenDevice>(&slug)?;
            created(store.add(ScreenDevice {
                id: 0,
                name: name.unwrap_or_else(|| display_name(&slug)),
                slug,
                archived_at: None,
                complete_through,
            })?)
        }),
        get("/screen/devices/{slug}", |store, ask| {
            json(device(store, ask.slug())?)
        }),
        patch("/screen/devices/{slug}", |store, ask| {
            let (name, complete_through) =
                ask.body(|body| Ok((body.get("name")?, body.get("complete_through")?)))?;
            let mut row = device(store, ask.slug())?;
            if let Some(name) = name {
                row.name = renamed(name)?;
            }
            // It only moves forward: everything up to it has arrived.
            row.complete_through = row.complete_through.max(complete_through);
            store.save(&row)?;
            json(row)
        }),
    ]
}

fn device(store: &Store<'_>, slug: &str) -> Result<ScreenDevice> {
    store.need_slug(&normalize_slug(slug)?)
}

/// A device's id by its slug; an empty slug is no device.
fn device_id(store: &Store<'_>, slug: Option<String>) -> Result<Option<i64>> {
    let Some(slug) = slug.filter(|slug| !slug.is_empty()) else {
        return Ok(None);
    };
    let row = device(store, &slug)?;
    in_use::<ScreenDevice>(&row.slug, row.archived_at)?;
    Ok(Some(row.id))
}

// --- Sessions --------------------------------------------------------------------------------

/// A session's time: from a start to an end, or minutes on a day.
#[derive(Default)]
pub struct When {
    pub started_at: Option<Instant>,
    pub ended_at: Option<Instant>,
    pub minutes: Option<f64>,
    pub occurred_on: Option<Day>,
}

struct Placed {
    interval: Option<(Instant, Instant)>,
    minutes: f64,
    /// The local day it started on.
    day: Day,
}

impl When {
    fn place(self, store: &Store<'_>) -> Result<Placed> {
        let wrong = |words| Err(Error::invalid(words));
        match (self.started_at, self.ended_at) {
            (Some(start), Some(end)) => {
                if end <= start {
                    return wrong("ended_at must be after started_at");
                }
                let minutes = minutes_between(start, end);
                if self
                    .minutes
                    .is_some_and(|given| (given - minutes).abs() > 0.01)
                {
                    return wrong("minutes must match the interval");
                }
                Ok(Placed {
                    interval: Some((start, end)),
                    minutes,
                    day: store.day_of(start),
                })
            }
            (None, None) => match self.minutes {
                None => wrong("provide started_at and ended_at, or minutes"),
                Some(minutes) if minutes <= 0.0 => wrong("minutes must be greater than 0"),
                Some(minutes) => Ok(Placed {
                    interval: None,
                    minutes,
                    day: self.occurred_on.unwrap_or_else(|| store.today()),
                }),
            },
            _ => wrong("started_at and ended_at must both be set, or both omitted"),
        }
    }
}

#[derive(Serialize)]
struct SessionOut {
    id: i64,
    app: String,
    device: Option<String>,
    started_at: Option<Instant>,
    ended_at: Option<Instant>,
    minutes: f64,
    occurred_on: Day,
    note: Option<String>,
    source: Source,
    created_at: Instant,
    entry_id: Option<i64>,
}

fn session_routes() -> Vec<Route> {
    vec![
        get("/screen/sessions", |store, ask| {
            let day: Option<Day> = ask.query("occurred_on")?;
            json(shown_sessions(
                store,
                "?1 IS NULL OR s.occurred_on = ?1",
                params![day],
            )?)
        }),
        post("/screen/sessions", |store, ask| {
            let (app, when, device, note) = ask.body(|body| {
                Ok((
                    body.need::<String>("app")?,
                    When {
                        minutes: body.get("minutes")?,
                        started_at: body.get("started_at")?,
                        ended_at: body.get("ended_at")?,
                        occurred_on: body.get("occurred_on")?,
                    },
                    body.get("device")?,
                    body.get("note")?,
                ))
            })?;
            let session = log_session(store, &app, when, device, note, Source::Api)?;
            created(shown_session(store, session.id)?)
        }),
        get("/screen/sessions/{id}", |store, ask| {
            json(shown_session(store, ask.id()?)?)
        }),
        patch("/screen/sessions/{id}", amend_session),
        delete("/screen/sessions/{id}", |store, ask| {
            delete_session(store, &store.need(ask.id()?)?)?;
            empty()
        }),
    ]
}

/// Logs a day's total of an app as it was sent, whether or not the app is archived.
pub fn log_minutes(
    store: &Store<'_>,
    app: &ScreenApp,
    device: i64,
    day: Day,
    minutes: f64,
    source: Source,
) -> Result<()> {
    let entry = store.add(Entry {
        id: 0,
        metric_id: app.metric_id,
        occurred_on: day,
        occurred_at: None,
        value_num: Some(minutes),
        value_bool: None,
        value_text: None,
        note: None,
        source,
        created_at: store.now(),
    })?;
    store.add(ScreenSession {
        id: 0,
        app_id: app.id,
        device_id: Some(device),
        started_at: None,
        ended_at: None,
        minutes,
        occurred_on: day,
        note: None,
        source,
        created_at: store.now(),
        entry_id: Some(entry.id),
    })?;
    Ok(())
}

/// Puts a newer total in the place of a session's minutes, in its entry too.
pub fn change_minutes(store: &Store<'_>, session: &ScreenSession, minutes: f64) -> Result<()> {
    let now = store.now();
    store.run(
        "UPDATE screen_session SET minutes = ?, created_at = ? WHERE id = ?",
        params![minutes, now, session.id],
    )?;
    store.run(
        "UPDATE entry SET value_num = ?, created_at = ? WHERE id = ?",
        params![minutes, now, session.entry_id],
    )?;
    Ok(())
}

/// Deletes a session and the entry its minutes are also kept as.
pub fn delete_session(store: &Store<'_>, row: &ScreenSession) -> Result<()> {
    store.delete::<ScreenSession>(row.id)?;
    if let Some(entry) = row.entry_id {
        store.delete::<Entry>(entry)?;
    }
    Ok(())
}

fn shown_sessions(
    store: &Store<'_>,
    which: &str,
    params: impl rusqlite::Params,
) -> Result<Vec<SessionOut>> {
    store.query(
        &format!(
            "SELECT s.id, a.slug, d.slug, s.started_at, s.ended_at, s.minutes, s.occurred_on,
                    s.note, s.source, s.created_at, s.entry_id
             FROM screen_session s JOIN screen_app a ON a.id = s.app_id
             LEFT JOIN screen_device d ON d.id = s.device_id
             WHERE {which} ORDER BY s.id"
        ),
        params,
        |row| {
            Ok(SessionOut {
                id: row.get(0)?,
                app: row.get(1)?,
                device: row.get(2)?,
                started_at: row.get(3)?,
                ended_at: row.get(4)?,
                minutes: row.get(5)?,
                occurred_on: row.get(6)?,
                note: row.get(7)?,
                source: row.get(8)?,
                created_at: row.get(9)?,
                entry_id: row.get(10)?,
            })
        },
    )
}

fn shown_session(store: &Store<'_>, id: i64) -> Result<SessionOut> {
    let found = shown_sessions(store, "s.id = ?", [id])?;
    found
        .into_iter()
        .next()
        .ok_or_else(|| Error::no_id(ScreenSession::NAME, id))
}

/// Logs time on an app, and its minutes as an entry of the app's metric.
pub fn log_session(
    store: &Store<'_>,
    app_slug: &str,
    when: When,
    device: Option<String>,
    note: Option<String>,
    source: Source,
) -> Result<ScreenSession> {
    let app = app(store, app_slug)?;
    in_use::<ScreenApp>(&app.slug, app.archived_at)?;
    let device_id = device_id(store, device)?;
    let placed = when.place(store)?;
    let metric: Metric = store.need(app.metric_id)?;
    let entry = record_entry(
        store,
        &metric,
        NewEntry {
            value: Some(EntryValue::Number(placed.minutes)),
            occurred_on: Some(placed.day),
            occurred_at: placed.interval.map(|(start, _)| start),
            note: note.clone(),
            source,
        },
    )?;
    store.add(ScreenSession {
        id: 0,
        app_id: app.id,
        device_id,
        started_at: placed.interval.map(|(start, _)| start),
        ended_at: placed.interval.map(|(_, end)| end),
        minutes: placed.minutes,
        occurred_on: placed.day,
        note,
        source,
        created_at: store.now(),
        entry_id: Some(entry.id),
    })
}

fn amend_session(store: &Store<'_>, ask: &Request) -> Result<Reply> {
    let (minutes, started_at, ended_at, occurred_on, device, note) = ask.body(|body| {
        Ok((
            body.sent("minutes")?,
            body.sent("started_at")?,
            body.sent("ended_at")?,
            body.sent("occurred_on")?,
            body.sent("device")?,
            body.sent("note")?,
        ))
    })?;
    let mut row: ScreenSession = store.need(ask.id()?)?;
    // New minutes alone replace the interval; a new interval replaces the minutes.
    let only_minutes = minutes.is_some() && started_at.is_none() && ended_at.is_none();
    let new_interval = minutes.is_none() && started_at.is_some() && ended_at.is_some();
    let when = When {
        started_at: started_at.unwrap_or(row.started_at.filter(|_| !only_minutes)),
        ended_at: ended_at.unwrap_or(row.ended_at.filter(|_| !only_minutes)),
        minutes: minutes.unwrap_or((!new_interval).then_some(row.minutes)),
        occurred_on: occurred_on.unwrap_or(Some(row.occurred_on)),
    };
    let placed = when.place(store)?;
    if let Some(device) = device {
        row.device_id = device_id(store, device)?;
    }
    row.note = note.unwrap_or(row.note);
    row.started_at = placed.interval.map(|(start, _)| start);
    row.ended_at = placed.interval.map(|(_, end)| end);
    row.minutes = placed.minutes;
    row.occurred_on = placed.day;
    store.save(&row)?;
    if let Some(id) = row.entry_id {
        let mut entry: Entry = store.need(id)?;
        entry.value_num = Some(row.minutes);
        entry.occurred_on = row.occurred_on;
        entry.occurred_at = row.started_at;
        entry.note = row.note;
        store.save(&entry)?;
    }
    json(shown_session(store, row.id)?)
}

/// A session as the figures read it: its minutes by local day, and by hour when it has an
/// interval.
pub struct Spell {
    pub id: i64,
    pub app: Rc<AppInfo>,
    /// Slug and name.
    device: Option<(String, String)>,
    interval: Option<(Instant, Instant)>,
    note: Option<String>,
    pub days: Vec<(Day, f64)>,
    hours: Vec<(Day, usize, f64)>,
}

impl Spell {
    /// Its minutes on the days from `start` to `end`.
    fn between(&self, start: Day, end: Day) -> impl Iterator<Item = (Day, f64)> {
        self.days
            .iter()
            .copied()
            .filter(move |(day, _)| (start..=end).contains(day))
    }
}

/// The sessions that count toward a day from `start` to `end`: an interval that overlaps them,
/// or minutes on one of them. A session keeps the minutes it has on days outside.
pub fn spells(store: &Store<'_>, start: Day, end: Day) -> Result<Vec<Spell>> {
    let apps: HashMap<i64, Rc<AppInfo>> = apps(store, true)?
        .into_iter()
        .map(|app| (app.id, Rc::new(app)))
        .collect();
    let (from, until) = store.span(start, end);
    store.query(
        "SELECT s.id, app_id, d.slug, d.name, started_at, ended_at, note, occurred_on, minutes
         FROM screen_session s LEFT JOIN screen_device d ON d.id = s.device_id
         WHERE CASE WHEN started_at IS NOT NULL AND ended_at IS NOT NULL
                    THEN started_at < ?1 AND ended_at > ?2
                    ELSE occurred_on BETWEEN ?3 AND ?4 END
         ORDER BY s.id",
        params![until, from, start, end],
        |row| {
            let interval = row
                .get::<_, Option<Instant>>(4)?
                .zip(row.get::<_, Option<Instant>>(5)?);
            let hours = interval.map_or_else(Vec::new, |(start, end)| store.hours(start, end));
            let mut days: Vec<(Day, f64)> = Vec::new();
            if interval.is_none() {
                days.push((row.get(7)?, row.get(8)?));
            }
            for (day, _, minutes) in &hours {
                match days.last_mut() {
                    Some((last, total)) if last == day => *total += minutes,
                    _ => days.push((*day, *minutes)),
                }
            }
            Ok(Spell {
                id: row.get(0)?,
                app: Rc::clone(&apps[&row.get(1)?]),
                device: row.get::<_, Option<String>>(2)?.zip(row.get(3)?),
                interval,
                note: row.get(6)?,
                days,
                hours,
            })
        },
    )
}
