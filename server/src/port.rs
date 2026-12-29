//! Export and import: everything you recorded, in one JSON file. docs/architecture/migrations.md
//!
//! A row is written with its columns by name, so a new column needs nothing here. What makes the
//! file stand on its own is the links between rows: one to something with a slug is written as
//! the slug (`metric_id: 3` becomes `metric: "pushups"`). Quest items have no slug, so they keep
//! their ids, which mean something only inside the file: importing gives them new ones.

use std::collections::HashMap;

use serde::Serialize;
use serde_json::{Map, json as object};

use crate::app::{Route, get, post};
use crate::base::*;
use crate::db::*;
use crate::health::{self, Figure, Workout};
use crate::library;

type Fields = Map<String, Value>;

/// Links written as a slug: the column, its name in the file, and the table it points at.
const BY_SLUG: [(&str, &str, &str); 6] = [
    ("metric_id", "metric", Metric::NAME),
    ("habit_id", "habit", Habit::NAME),
    ("category_id", "category", ScreenCategory::NAME),
    ("app_id", "app", ScreenApp::NAME),
    ("device_id", "device", ScreenDevice::NAME),
    ("area_id", "area", Area::NAME),
];

/// Quest items, each with its section of the file. A row links to one by `<kind>_id`.
const QUESTS: [(&str, &str); 6] = [
    ("ambition", "ambitions"),
    ("goal", "goals"),
    ("milestone", "milestones"),
    ("side_quest", "side_quests"),
    ("chapter", "chapters"),
    ("task", "tasks"),
];

/// Your data, each table after the ones that point at it. Captures are the Inbox at work and are
/// not exported, so a replace starts the Inbox afresh.
const CLEARED: [&str; 33] = [
    "challenge_habit",
    "challenge_total",
    "challenge",
    "note",
    "capture_item",
    "capture",
    "habit_support",
    "time_block",
    "task",
    "chapter",
    "milestone",
    "goal",
    "side_quest",
    "ambition",
    "habit_rule",
    "habit_mark",
    "habit_note",
    "habit_freeze",
    "sleep_session_stage",
    "sleep_session",
    "health_day",
    "health_workout",
    "library_title_topic",
    "library_title",
    "library_topic",
    "screen_session",
    "entry",
    "habit",
    "screen_budget",
    "screen_app",
    "screen_device",
    "screen_category",
    "metric",
];

/// Your areas and seasons. A file from before version 25 knows nothing of them, so replacing
/// with it leaves them, without the links to what it replaces.
const CLEARED_AREAS: [&str; 6] = [
    "season_focus",
    "season",
    "area_link",
    "area_left_out",
    "sub_area",
    "life_area",
];

pub fn routes() -> Vec<Route> {
    vec![
        get("/export", |store, _| json(export(store)?)),
        post("/import", |store, ask| {
            let replace = ask.flag("replace")?;
            match ask.value()? {
                Value::Object(file) => json(import(store, file, replace)?),
                _ => Err(
                    Issue::new("dict_type", "Input should be a valid dictionary")
                        .inside("body")
                        .into(),
                ),
            }
        }),
    ]
}

// --- Export ----------------------------------------------------------------------------------

pub fn export(store: &Store<'_>) -> Result<Value> {
    let out = Export::new(store)?;
    let mut rules = out.children::<HabitRule>("habit_id", "starts_on")?;
    let mut marks = out.children::<HabitMark>("habit_id", "day")?;
    let mut notes = out.children::<HabitNote>("habit_id", "day")?;
    let mut stages = out.children::<SleepSessionStage>("session_id", "started_at")?;
    let mut challenge_habits = out.children::<ChallengeHabit>("challenge_id", "position, id")?;
    let mut totals = out.children::<ChallengeTotal>("challenge_id", "position, id")?;
    let mut focus = out.children::<SeasonFocus>("season_id", "id")?;
    let mut sub_areas: HashMap<i64, Vec<String>> = HashMap::new();
    let mut sub_area_names = HashMap::new();
    for sub_area in store.rows::<SubArea>("ORDER BY id", [])? {
        sub_area_names.insert(sub_area.id, sub_area.name.clone());
        sub_areas
            .entry(sub_area.area_id)
            .or_default()
            .push(sub_area.name);
    }
    let mut topics: HashMap<i64, Vec<String>> = HashMap::new();
    for (title, topic) in store.query(
        "SELECT title_id, slug FROM library_title_topic
         JOIN library_topic ON library_topic.id = topic_id ORDER BY slug",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )? {
        topics.entry(title).or_default().push(topic);
    }

    let mut file = object!({
        "schema_version": SCHEMA_VERSION,
        "metrics": out.rows::<Metric>("slug", |_, _| {})?,
        "habits": out.rows::<Habit>("slug", |habit, row| {
            row.insert("rules".into(), rules.remove(&habit.id).into());
            row.insert("marks".into(), marks.remove(&habit.id).into());
            row.insert("notes".into(), notes.remove(&habit.id).into());
        })?,
        "habit_freezes": out.rows::<HabitFreeze>("start_on, id", |_, _| {})?,
        "screen_categories": out.rows::<ScreenCategory>("slug", |_, _| {})?,
        "screen_apps": out.rows::<ScreenApp>("slug", |_, _| {})?,
        "screen_budgets": out.rows::<ScreenBudget>("slug", |_, _| {})?,
        "screen_devices": out.rows::<ScreenDevice>("slug", |_, _| {})?,
        "screen_sessions": out.rows::<ScreenSession>("id", |_, row| {
            row.shift_remove("entry_id");
        })?,
        "library_topics": out.rows::<LibraryTopic>("slug", |_, _| {})?,
        "library_titles": out.rows::<LibraryTitle>("slug", |title, row| {
            row.insert("topics".into(), topics.remove(&title.id).into());
            let image = row.shift_remove("image_bytes");
            row.insert("image_base64".into(), image.into());
        })?,
        "sleep_sessions": out.rows::<SleepSession>("id", |night, row| {
            row.insert("stages".into(), stages.remove(&night.id).into());
        })?,
        "health_days": out.rows::<HealthDay>("day, kind", |_, row| {
            row.shift_remove("updated_at");
        })?,
        "health_workouts": out.rows::<HealthWorkout>("started_at", |_, row| {
            row.shift_remove("occurred_on");
            row.shift_remove("updated_at");
        })?,
        "ambitions": out.quests::<Ambition>()?,
        "goals": out.quests::<Goal>()?,
        "milestones": out.quests::<Milestone>()?,
        "side_quests": out.quests::<SideQuest>()?,
        "chapters": out.quests::<Chapter>()?,
        "tasks": out.quests::<Task>()?,
        "time_blocks": out.quests::<TimeBlock>()?,
        "habit_supports": out.rows::<HabitSupport>("id", |_, row| {
            if let Some((kind, id)) = take_quest(row) {
                row.insert("kind".into(), kind.into());
                row.insert("id".into(), id);
            }
        })?,
        "challenges": out.rows::<Challenge>("id", |challenge, row| {
            row.insert("habits".into(), challenge_habits.remove(&challenge.id).into());
            let mut totals = totals.remove(&challenge.id).unwrap_or_default();
            for total in totals.iter_mut().filter_map(Value::as_object_mut) {
                let item = take_quest(total).map(|(kind, id)| object!({"kind": kind, "id": id}));
                total.insert("item".into(), item.into());
            }
            row.insert("totals".into(), totals.into());
        })?,
        "areas": out.rows::<Area>("position, id", |area, row| {
            row.insert("sub_areas".into(), sub_areas.remove(&area.id).into());
        })?,
        "area_links": out.rows::<AreaLink>("id", |link, row| {
            row.shift_remove("sub_area_id");
            let name = link.sub_area_id.and_then(|id| sub_area_names.get(&id));
            row.insert("sub_area".into(), name.cloned().into());
        })?,
        "areas_left_out": out.rows::<LeftOut>("id", |_, _| {})?,
        "seasons": out.rows::<Season>("starts_on", |season, row| {
            row.insert("focus".into(), focus.remove(&season.id).into());
        })?,
        "notes": out.rows::<Note>("occurred_on, id", |_, row| {
            row.shift_remove("capture_item_id");
            let habit = row.shift_remove("habit").filter(|slug| !slug.is_null());
            let link = habit
                .map(|slug| object!({"kind": "habit", "slug": slug}))
                .or(take_quest(row).map(|(kind, id)| object!({"kind": kind, "id": id})));
            row.insert("link".into(), link.into());
        })?,
        "entries": out.rows::<Entry>("occurred_on, id", |_, _| {})?,
    });
    // A list nothing was put in is an empty one.
    let lists = [
        "rules",
        "marks",
        "notes",
        "topics",
        "stages",
        "habits",
        "sub_areas",
        "focus",
    ];
    for rows in file.as_object_mut().into_iter().flat_map(Map::values_mut) {
        for row in rows.as_array_mut().into_iter().flatten() {
            for list in lists {
                if let Some(value) = row.get_mut(list).filter(|value| value.is_null()) {
                    *value = Value::Array(Vec::new());
                }
            }
        }
    }
    Ok(file)
}

struct Export<'a> {
    store: &'a Store<'a>,
    /// Per linked table, each id's slug.
    slugs: HashMap<&'static str, HashMap<i64, String>>,
}

impl<'a> Export<'a> {
    fn new(store: &'a Store<'a>) -> Result<Self> {
        let mut slugs = HashMap::new();
        for (column, _, table) in BY_SLUG {
            let sql = format!("SELECT id, slug FROM {table}");
            let known = store.query(&sql, [], |row| Ok((row.get(0)?, row.get(1)?)))?;
            slugs.insert(column, known.into_iter().collect());
        }
        Ok(Self { store, slugs })
    }

    /// A row's columns, with its links as slugs.
    fn row<T: Table>(&self, row: &T) -> Fields {
        let link = |(name, value): (String, Value)| {
            let Some((column, short, _)) = BY_SLUG.iter().find(|(column, ..)| *column == name)
            else {
                return (name, value);
            };
            let slug = value.as_i64().and_then(|id| self.slugs[column].get(&id));
            ((*short).to_owned(), slug.cloned().into())
        };
        row.to_fields().into_iter().map(link).collect()
    }

    fn quests<T: Table>(&self) -> Result<Vec<Value>> {
        let rows = self.store.rows::<T>("ORDER BY id", [])?;
        Ok(rows.iter().map(|row| self.row(row).into()).collect())
    }

    /// Rows that are known by a slug or not at all, so without their id.
    fn rows<T: Table>(
        &self,
        order: &str,
        mut shape: impl FnMut(&T, &mut Fields),
    ) -> Result<Vec<Value>> {
        let rows = self.store.rows::<T>(&format!("ORDER BY {order}"), [])?;
        let write = |row: &T| {
            let mut fields = self.row(row);
            fields.shift_remove("id");
            shape(row, &mut fields);
            fields.into()
        };
        Ok(rows.iter().map(write).collect())
    }

    /// Rows that are written inside the row `parent` points at.
    fn children<T: Table>(&self, parent: &str, order: &str) -> Result<HashMap<i64, Vec<Value>>> {
        let mut found: HashMap<i64, Vec<Value>> = HashMap::new();
        for row in self.store.rows::<T>(&format!("ORDER BY {order}"), [])? {
            let mut fields = self.row(&row);
            fields.shift_remove("id");
            let id = row.to_fields().get(parent).and_then(Value::as_i64);
            // The parent's own column goes, under whichever name it was written.
            let short = BY_SLUG.iter().find(|(column, ..)| *column == parent);
            fields.shift_remove(short.map_or(parent, |(_, short, _)| short));
            found
                .entry(id.unwrap_or_default())
                .or_default()
                .push(fields.into());
        }
        Ok(found)
    }
}

/// Takes a row's links to quest items out of it and gives the one that is set.
fn take_quest(row: &mut Fields) -> Option<(&'static str, Value)> {
    let mut found = None;
    for (kind, _) in QUESTS {
        let id = row.shift_remove(&format!("{kind}_id"));
        if let Some(id) = id.filter(|id| !id.is_null()) {
            found = Some((kind, id));
        }
    }
    found
}

// --- Import ----------------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct Imported {
    schema_version: i64,
    ignored_sections: Vec<&'static str>,
    pub notes: Vec<String>,
}

/// Loads an export, all of it or nothing: the caller's transaction undoes a failed one. What is
/// already there stays; a row with the same slug is brought up to date. `replace` clears your
/// data first.
pub fn import(store: &Store<'_>, file: Fields, replace: bool) -> Result<Imported> {
    let version = file.get("schema_version").and_then(Value::as_i64);
    let Some(version) = version.filter(|version| (1..=SCHEMA_VERSION).contains(version)) else {
        let found = file.get("schema_version").unwrap_or(&Value::Null);
        return Err(Error::Invalid(format!(
            "unsupported export schema_version {found}; expected 1 through {SCHEMA_VERSION}"
        )));
    };
    let mut import = Import {
        store,
        version,
        file,
        quests: HashMap::new(),
    };
    import.run(replace).map_err(|error| match error {
        Error::Request(issue) if issue.kind == "missing" => Error::Invalid(format!(
            "import is missing required field {}",
            quoted(issue.at.last().map_or("", String::as_str))
        )),
        Error::Request(_) => {
            Error::Invalid(format!("this file is not a complete Atlas export: {error}"))
        }
        Error::Database(why) => {
            Error::Invalid(format!("this file is not a complete Atlas export: {why}"))
        }
        error => error,
    })
}

struct Import<'a> {
    store: &'a Store<'a>,
    version: i64,
    file: Fields,
    /// Per kind of quest item, each id in the file and the id it was given here.
    quests: HashMap<&'static str, HashMap<i64, i64>>,
}

impl Import<'_> {
    fn run(&mut self, replace: bool) -> Result<Imported> {
        let (ignored_sections, notes) = self.drop_old_sections();
        if self.version >= 25 && (replace || self.has_first_areas_only()?) {
            for table in CLEARED_AREAS {
                self.store.run(&format!("DELETE FROM {table}"), [])?;
            }
        }
        if replace {
            for table in CLEARED {
                self.store.run(&format!("DELETE FROM {table}"), [])?;
            }
        }
        self.metrics()?;
        self.screen()?;
        self.habits()?;
        self.library()?;
        self.sleep()?;
        self.health()?;
        self.quests()?;
        self.challenges()?;
        self.areas()?;
        self.notes()?;
        Ok(Imported {
            schema_version: self.version,
            ignored_sections,
            notes,
        })
    }

    /// Whether the areas and what counts toward them are still what a new database starts with: a
    /// backup loaded into one brings its own. Anything you changed is yours and stays.
    fn has_first_areas_only(&self) -> Result<bool> {
        let used = "SELECT EXISTS (SELECT 1 FROM habit) OR EXISTS (SELECT 1 FROM goal)
                 OR EXISTS (SELECT 1 FROM season) OR EXISTS (SELECT 1 FROM sub_area)";
        let used = self.store.query(used, [], |row| row.get::<_, bool>(0))?;
        let areas: Vec<Area> = self.store.rows("ORDER BY position, id", [])?;
        let links: Vec<AreaLink> = self.store.rows("ORDER BY id", [])?;
        if used.contains(&true) || areas.len() != FIRST_AREAS.len() {
            return Ok(false);
        }
        let mut each = areas.iter().zip(FIRST_AREAS).enumerate();
        Ok(each.all(|(position, (area, (name, readings)))| {
            let own = links.iter().filter(|link| link.area_id == area.id);
            let counted: Vec<_> = own
                .map(|link| (link.reading, link.importance, link.target))
                .collect();
            let first = readings.iter();
            let first: Vec<_> = first
                .map(|(reading, importance)| (Some(*reading), *importance, None))
                .collect();
            area.name == name
                && area.position == position as i64
                && area.archived_at.is_none()
                && counted == first
        }))
    }

    /// Takes out what older versions had and Atlas no longer does, and says so.
    fn drop_old_sections(&mut self) -> (Vec<&'static str>, Vec<String>) {
        let version = self.version;
        let (mut ignored, mut notes) = (Vec::new(), Vec::new());
        let filled = |value: Option<&Value>| {
            value
                .and_then(Value::as_array)
                .is_some_and(|rows| !rows.is_empty())
        };
        if version < 11 {
            for section in ["goals", "milestones", "tasks"] {
                if filled(self.file.shift_remove(section).as_ref()) {
                    ignored.push(section);
                }
            }
            if !ignored.is_empty() {
                notes.push(format!(
                    "Skipped {} from this version {version} export: quests replaced the old goals \
                     and tasks.",
                    ignored.join(", ")
                ));
            }
        }
        if version < 12 && filled(self.file.get("areas")) {
            ignored.push("areas");
            notes.push(format!(
                "Skipped areas from this version {version} export: Atlas no longer groups metrics \
                 into areas. Every metric and habit was kept."
            ));
        }
        (ignored, notes)
    }

    /// The rows of a section, none when the file has no such section.
    fn section(&mut self, name: &str) -> Result<Vec<Fields>> {
        rows_in(&mut self.file, name)
    }

    /// Reads a row: its links by slug and to quest items become ids here, and `defaults` fill
    /// what it leaves empty. A row that is new says when it was made: now, unless told.
    fn read<T: Table>(&self, mut raw: Fields, defaults: Value) -> Result<T> {
        for (column, short, table) in BY_SLUG {
            // A night's `device` is a name, not a link.
            if !T::COLUMNS.contains(&column) {
                continue;
            }
            let Some(slug) = raw.shift_remove(short).filter(|slug| !slug.is_null()) else {
                continue;
            };
            let slug = normalize_slug(&String::read(&slug).map_err(|issue| issue.inside(short))?)?;
            raw.insert(column.into(), self.id_of(table, &slug)?.into());
        }
        for (kind, section) in QUESTS {
            let column = format!("{kind}_id");
            if let Some(id) = column_of::<Option<i64>>(&raw, &column)? {
                let known = self.quests.get(kind).and_then(|ids| ids.get(&id));
                let known = known.ok_or_else(|| {
                    Error::Invalid(format!("import {column} {id} is not in {section}"))
                })?;
                raw.insert(column, (*known).into());
            }
        }
        let now = object!(self.store.now());
        let times = ["created_at", "updated_at"].map(|name| (name.to_owned(), now.clone()));
        let defaults = defaults.as_object().cloned().unwrap_or_default();
        for (name, value) in defaults.into_iter().chain(times) {
            if raw
                .get(&name)
                .is_none_or(|sent| sent.is_null() || sent == "")
            {
                raw.insert(name, value);
            }
        }
        Ok(T::from_fields(&raw)?)
    }

    fn id_of(&self, table: &str, slug: &str) -> Result<i64> {
        let sql = format!("SELECT id FROM {table} WHERE slug = ?");
        let found = self.store.query(&sql, [slug], |row| row.get(0))?;
        let id = found.first().copied();
        id.ok_or_else(|| Error::no_slug(table, slug))
    }

    fn add<T: Table>(&self, raw: Fields, defaults: Value) -> Result<T> {
        self.store.add(self.read(raw, defaults)?)
    }

    /// Adds a row known by its slug, or brings the one with that slug up to date: what the file
    /// does not mention stays as it is.
    fn merge<T: Table>(&self, mut raw: Fields, defaults: Value) -> Result<T> {
        let slug = normalize_slug(&column_of::<String>(&raw, "slug")?)?;
        let found = self.store.by_slug::<T>(&slug)?;
        raw.insert("slug".into(), slug.into());
        let Some(found) = found else {
            return self.add(raw, defaults);
        };
        for (name, value) in found.to_fields() {
            let short = BY_SLUG.iter().find(|(column, ..)| *column == name);
            if !short.is_some_and(|(_, short, _)| raw.contains_key(*short)) {
                raw.entry(name).or_insert(value);
            }
        }
        let mut row: T = self.read(raw, defaults)?;
        row.set_id(found.id());
        self.store.save(&row)?;
        Ok(row)
    }

    fn metrics(&mut self) -> Result<()> {
        // Before version 12 a metric had an area, which said where it came from; one in an
        // archived area counted as archived.
        let mut archived = HashMap::new();
        if self.version < 12 {
            for area in self.section("areas")? {
                let slug = normalize_slug(&column_of::<String>(&area, "slug")?)?;
                archived.insert(slug, area.get("archived_at").cloned().unwrap_or_default());
            }
        }
        for mut raw in self.section("metrics")? {
            let area = column_of::<Option<String>>(&raw, "area")?.unwrap_or_default();
            if !raw.contains_key("origin") {
                let origin = match (raw.get("slug").and_then(Value::as_str), area.as_str()) {
                    (Some("journal"), _) => "journal",
                    (_, "habits") => "habit",
                    (_, "screen") => "screen",
                    _ => "manual",
                };
                raw.insert("origin".into(), origin.into());
            }
            if raw.get("archived_at").is_none_or(Value::is_null)
                && let Some(at) = archived.get(&area)
            {
                raw.insert("archived_at".into(), at.clone());
            }
            self.merge::<Metric>(raw, object!({"direction": "neutral"}))?;
        }
        Ok(())
    }

    /// Screen time, and the entries: an app's minutes are kept as both.
    fn screen(&mut self) -> Result<()> {
        for raw in self.section("screen_categories")? {
            self.merge::<ScreenCategory>(raw, Value::Null)?;
        }
        for raw in self.section("screen_apps")? {
            let app: ScreenApp = self.merge(raw, Value::Null)?;
            let mut metric: Metric = self.store.need(app.metric_id)?;
            metric.origin = MetricOrigin::Screen;
            self.store.save(&metric)?;
        }
        for raw in self.section("screen_budgets")? {
            self.merge::<ScreenBudget>(raw, Value::Null)?;
        }
        for raw in self.section("screen_devices")? {
            self.merge::<ScreenDevice>(raw, Value::Null)?;
        }
        let apps: Vec<ScreenApp> = self.store.rows("", [])?;
        let app_of: HashMap<i64, i64> = apps.iter().map(|app| (app.metric_id, app.id)).collect();
        let metric_of: HashMap<i64, i64> = apps.iter().map(|app| (app.id, app.metric_id)).collect();
        let from_import = || object!({"source": "import"});
        // Without sessions of its own, the file's screen time is in its entries.
        let has_sessions = self.file.contains_key("screen_sessions");
        for raw in self.section("entries")? {
            let entry: Entry = self.read(raw, from_import())?;
            let app = app_of.get(&entry.metric_id);
            if app.is_some() && has_sessions {
                continue;
            }
            let entry = self.store.add(entry)?;
            let minutes = entry.value_num.filter(|minutes| *minutes > 0.0);
            if let (Some(app), Some(minutes)) = (app, minutes) {
                self.store.add(ScreenSession {
                    id: 0,
                    app_id: *app,
                    device_id: None,
                    started_at: None,
                    ended_at: None,
                    minutes,
                    occurred_on: entry.occurred_on,
                    note: entry.note,
                    source: entry.source,
                    created_at: entry.created_at,
                    entry_id: Some(entry.id),
                })?;
            }
        }
        for raw in self.section("screen_sessions")? {
            let mut session: ScreenSession = self.read(raw, from_import())?;
            let entry = self.store.add(Entry {
                id: 0,
                metric_id: metric_of[&session.app_id],
                occurred_on: session.occurred_on,
                occurred_at: session.started_at,
                value_num: Some(session.minutes),
                value_bool: None,
                value_text: None,
                note: session.note.clone(),
                source: session.source,
                created_at: session.created_at,
            })?;
            session.entry_id = Some(entry.id);
            self.store.add(session)?;
        }
        Ok(())
    }

    fn habits(&mut self) -> Result<()> {
        for raw in self.section("habits")? {
            if self.version < 15 {
                self.old_habit(raw)?;
            } else {
                self.habit(raw)?;
            }
        }
        for raw in self.section("habit_freezes")? {
            self.freeze(raw)?;
        }
        Ok(())
    }

    /// A habit takes the place of one with the same slug, with its rules and answers.
    fn habit(&self, mut raw: Fields) -> Result<Habit> {
        let [rules, marks, notes] = ["rules", "marks", "notes"].map(|list| rows_in(&mut raw, list));
        let habit: Habit = self.merge(raw, object!({"time_of_day": "anytime"}))?;
        for table in [HabitRule::NAME, HabitMark::NAME, HabitNote::NAME] {
            let sql = format!("DELETE FROM {table} WHERE habit_id = ?");
            self.store.run(&sql, [habit.id])?;
        }
        let rules = rules?;
        if rules.is_empty() {
            return Err(Error::Invalid(format!(
                "import habit {} has no rules",
                quoted(&habit.slug)
            )));
        }
        let of = object!({"habit_id": habit.id});
        for mut rule in rules {
            if rule.get("weekdays") == Some(&object!([])) {
                rule.shift_remove("weekdays");
            }
            self.add::<HabitRule>(rule, of.clone())?;
        }
        for mark in marks? {
            self.add::<HabitMark>(mark, of.clone())?;
        }
        for note in notes? {
            self.add::<HabitNote>(note, of.clone())?;
        }
        Ok(habit)
    }

    fn freeze(&self, raw: Fields) -> Result<()> {
        let freeze: HabitFreeze = self.read(raw, Value::Null)?;
        let same: Option<HabitFreeze> = self.store.first(
            "WHERE habit_id IS ? AND start_on = ? AND end_on = ?",
            rusqlite::params![freeze.habit_id, freeze.start_on, freeze.end_on],
        )?;
        if same.is_none() {
            self.store.add(freeze)?;
        }
        Ok(())
    }

    /// A habit from before version 15, converted as the database's own upgrade does.
    fn old_habit(&self, mut raw: Fields) -> Result<()> {
        let slug = normalize_slug(&column_of::<String>(&raw, "metric")?)?;
        let mut metric: Metric = self.store.need_slug(&slug)?;
        let app: Option<ScreenApp> = self.store.first("WHERE metric_id = ?", [metric.id])?;
        let breaks = rows_in(&mut raw, "breaks")?;
        let kind = column_of::<Option<String>>(&raw, "kind")?;
        let mut weekdays: Vec<i64> = column_of::<Option<_>>(&raw, "weekdays")?.unwrap_or_default();
        weekdays.sort_unstable();
        weekdays.dedup();
        let legacy = LegacyHabit {
            kind: kind.unwrap_or_else(|| {
                let kind = match metric.value_type {
                    ValueType::Bool => "check",
                    ValueType::Duration => "duration",
                    _ => "count",
                };
                kind.to_owned()
            }),
            period: column_of(&raw, "period")?,
            comparator: column_of(&raw, "comparator")?,
            target: column_of(&raw, "target_value")?,
            active_from: column_of(&raw, "active_from")?,
            active_to: column_of(&raw, "active_to")?,
            aggregation: metric.aggregation,
            weekdays,
            breaks: breaks
                .iter()
                .map(|pause| Ok((column_of(pause, "start_on")?, column_of(pause, "end_on")?)))
                .collect::<Result<_>>()?,
            screen_app: app.as_ref().map(|app| app.slug.clone()),
        };
        let entries: Vec<_> = self
            .store
            .rows::<Entry>("WHERE metric_id = ?", [metric.id])?
            .into_iter()
            .map(|entry| LegacyEntry {
                id: entry.id,
                day: entry.occurred_on,
                at: None,
                created_at: None,
                value: numeric(entry.value_num, entry.value_bool),
            })
            .collect();
        let today = self.store.today();
        let (rule, done) = convert_legacy_habit(&legacy, &entries, today);
        let mut archived_at: Option<Instant> = column_of(&raw, "archived_at")?;
        if let Some(end) = legacy.active_to.filter(|end| *end < today) {
            archived_at = archived_at.or(Some(end.utc(23 * 60 + 59)));
        }
        let (source, threshold, value) = match rule.reads {
            Some((app, threshold, value)) => (Some(app), Some(threshold), Some(value)),
            None => (None, None, None),
        };
        let marks: Vec<_> = done
            .iter()
            .map(|day| object!({"day": day, "result": "done"}))
            .collect();
        let habit = object!({
            "slug": raw.get("slug"),
            "name": raw.get("name"),
            "time_of_day": raw.get("time_of_day"),
            "first_day": legacy.active_from,
            "archived_at": archived_at,
            "flag": null,
            "rules": [{
                "starts_on": legacy.active_from,
                "frequency": rule.frequency,
                "weekdays": rule.weekdays,
                "times": rule.times,
                "check": if source.is_some() { HabitCheck::Data } else { HabitCheck::Manual },
                "source": source.as_ref().map(|_| HabitSource::ScreenApp),
                "source_ref": source,
                "threshold": threshold,
                "value": value,
            }],
            "marks": marks,
        });
        let habit = self.habit(fields_of(habit)?)?;
        for mut pause in breaks {
            pause.insert("habit".into(), habit.slug.clone().into());
            let reason = pause.shift_remove("note");
            pause.insert("reason".into(), reason.into());
            self.freeze(pause)?;
        }
        // Its metric leaves the list of new entries, unless something else fills it.
        if app.is_none()
            && metric.archived_at.is_none()
            && matches!(metric.origin, MetricOrigin::Manual | MetricOrigin::Habit)
        {
            metric.archived_at = Some(self.store.now());
            self.store.save(&metric)?;
        }
        Ok(())
    }

    fn library(&mut self) -> Result<()> {
        // The Library was called Entertainment before version 13.
        let name = if self.version < 13 {
            "entertainment"
        } else {
            "library"
        };
        for raw in self.section(&format!("{name}_topics"))? {
            self.merge::<LibraryTopic>(raw, Value::Null)?;
        }
        for mut raw in self.section(&format!("{name}_titles"))? {
            let mut topics = Vec::new();
            for slug in column_of::<Option<Vec<String>>>(&raw, "topics")?.unwrap_or_default() {
                topics.push(self.id_of(LibraryTopic::NAME, &normalize_slug(&slug)?)?);
            }
            let image = raw.shift_remove("image_base64").unwrap_or_default();
            raw.insert("image_bytes".into(), image);
            let mut title: LibraryTitle = self.merge(raw, object!({"status": "queued"}))?;
            title.link = library::check_link(title.link)?;
            if title.image_bytes.is_some() {
                let claimed = title.image_media_type.unwrap_or("image/jpeg".into());
                title.image_media_type = Some(library::picture_type(&claimed, "")?.into());
                title.image_url = None;
            } else {
                title.image_media_type = None;
                title.image_url = library::check_image_url(title.image_url)?;
            }
            self.store.save(&title)?;
            library::set_topics(self.store, title.id, &topics)?;
        }
        Ok(())
    }

    fn sleep(&mut self) -> Result<()> {
        for mut raw in self.section("sleep_sessions")? {
            let stages = rows_in(&mut raw, "stages")?;
            let night: SleepSession = self.add(raw, object!({"source": "import"}))?;
            for stage in stages {
                self.add::<SleepSessionStage>(stage, object!({"session_id": night.id}))?;
            }
        }
        Ok(())
    }

    fn health(&mut self) -> Result<()> {
        let figures = self.section("health_days")?.into_iter().map(|raw| {
            Ok(Figure {
                kind: column_of(&raw, "kind")?,
                day: column_of(&raw, "day")?,
                value: column_of(&raw, "value")?,
            })
        });
        health::keep_figures(self.store, figures.collect::<Result<_>>()?, true)?;
        let workouts = self.section("health_workouts")?.into_iter().map(|raw| {
            Ok(Workout {
                activity: column_of(&raw, "activity")?,
                started_at: column_of(&raw, "started_at")?,
                ended_at: column_of(&raw, "ended_at")?,
                energy_kcal: column_of(&raw, "energy_kcal")?,
                distance_km: column_of(&raw, "distance_km")?,
            })
        });
        health::keep_workouts(self.store, workouts.collect::<Result<_>>()?)?;
        Ok(())
    }

    fn quests(&mut self) -> Result<()> {
        let item = object!({"position": 0, "status": "active"});
        self.items::<Ambition>("ambition", "ambitions", &item)?;
        self.items::<Goal>("goal", "goals", &item)?;
        self.items::<Milestone>("milestone", "milestones", &item)?;
        self.items::<SideQuest>("side_quest", "side_quests", &item)?;
        self.items::<Chapter>("chapter", "chapters", &item)?;
        let task = object!({"position": 0, "status": "todo", "priority": "normal"});
        self.items::<Task>("task", "tasks", &task)?;
        let session = object!({"status": "scheduled", "provider": "internal"});
        for raw in self.section("time_blocks")? {
            self.add::<TimeBlock>(raw, session.clone())?;
        }
        if self.version < 20 {
            weights_to_percentages(self.store, |kind, id| {
                let brought = self.quests.get(kind);
                brought.is_some_and(|ids| ids.values().any(|known| *known == id))
            })?;
        }
        if self.version >= 14 {
            for raw in self.section("habit_supports")? {
                self.support(raw)?;
            }
        }
        Ok(())
    }

    /// Adds the quest items of one kind and remembers the ids they were given.
    fn items<T: Table>(&mut self, kind: &'static str, name: &str, defaults: &Value) -> Result<()> {
        let mut ids = HashMap::new();
        for raw in self.section(name)? {
            let old = column_of(&raw, "id")?;
            ids.insert(old, self.add::<T>(raw, defaults.clone())?.id());
        }
        self.quests.insert(kind, ids);
        Ok(())
    }

    fn support(&self, mut raw: Fields) -> Result<()> {
        put_quest(&mut raw, "habit link")?;
        let support: HabitSupport = self.read(raw, Value::Null)?;
        let same: Option<HabitSupport> = self.store.first(
            "WHERE habit_id = ? AND ambition_id IS ? AND goal_id IS ? AND milestone_id IS ?
                 AND side_quest_id IS ? AND chapter_id IS ? AND task_id IS ?",
            rusqlite::params![
                support.habit_id,
                support.ambition_id,
                support.goal_id,
                support.milestone_id,
                support.side_quest_id,
                support.chapter_id,
                support.task_id
            ],
        )?;
        if same.is_none() {
            self.store.add(support)?;
        }
        Ok(())
    }

    fn challenges(&mut self) -> Result<()> {
        for mut raw in self.section("challenges")? {
            let habits = rows_in(&mut raw, "habits")?;
            let totals = rows_in(&mut raw, "totals")?;
            let challenge: Challenge = self.add(raw, object!({"difficulty": "normal"}))?;
            let at = |position: usize| {
                object!({
                    "challenge_id": challenge.id,
                    "position": position,
                    "made_for_challenge": false,
                })
            };
            for (position, habit) in habits.into_iter().enumerate() {
                self.add::<ChallengeHabit>(habit, at(position))?;
            }
            for (position, mut total) in totals.into_iter().enumerate() {
                if let Some(item) = total.shift_remove("item").filter(|item| !item.is_null()) {
                    let mut item = fields_of(item)?;
                    put_quest(&mut item, "challenge total")?;
                    total.append(&mut item);
                }
                self.add::<ChallengeTotal>(total, at(position))?;
            }
        }
        Ok(())
    }

    /// Areas are brought up to date by slug, and a link by what it links. A season that starts
    /// on the day of one that is there already is left out.
    fn areas(&mut self) -> Result<()> {
        if self.version < 25 {
            return Ok(());
        }
        for mut raw in self.section("areas")? {
            let names = column_of::<Option<Vec<String>>>(&raw, "sub_areas")?.unwrap_or_default();
            raw.shift_remove("sub_areas");
            let area: Area = self.merge(raw, object!({"position": 0}))?;
            for name in names {
                if self.sub_area(area.id, &name)?.is_none() {
                    self.store.add(SubArea {
                        id: 0,
                        area_id: area.id,
                        name,
                    })?;
                }
            }
        }
        for mut raw in self.section("area_links")? {
            let name: Option<String> = column_of(&raw, "sub_area")?;
            raw.shift_remove("sub_area");
            let mut link: AreaLink = self.read(raw, object!({"importance": 3}))?;
            if let Some(name) = name {
                let found = self.sub_area(link.area_id, &name)?;
                let found = found.ok_or_else(|| Error::no_slug("sub-area", &name))?;
                link.sub_area_id = Some(found.id);
            }
            let same: Option<AreaLink> = self.store.first(
                "WHERE area_id = ? AND habit_id IS ? AND goal_id IS ? AND reading IS ?",
                rusqlite::params![link.area_id, link.habit_id, link.goal_id, link.reading],
            )?;
            match same {
                Some(same) => {
                    link.id = same.id;
                    self.store.save(&link)?;
                }
                None => self.store.insert(&mut link)?,
            }
        }
        if self.version >= 27 {
            for raw in self.section("areas_left_out")? {
                let left_out: LeftOut = self.read(raw, Value::Null)?;
                let known = "SELECT 1 FROM area_link
                             WHERE habit_id IS ?1 AND goal_id IS ?2 AND reading IS ?3
                             UNION ALL SELECT 1 FROM area_left_out
                             WHERE habit_id IS ?1 AND goal_id IS ?2 AND reading IS ?3";
                let thing =
                    rusqlite::params![left_out.habit_id, left_out.goal_id, left_out.reading];
                if self.store.query(known, thing, |_| Ok(()))?.is_empty() {
                    self.store.add(left_out)?;
                }
            }
        }
        for mut raw in self.section("seasons")? {
            let focus = rows_in(&mut raw, "focus")?;
            let season: Season = self.read(raw, object!({"days": 90}))?;
            let same: Option<Season> = self
                .store
                .first("WHERE starts_on = ?", [season.starts_on])?;
            if same.is_some() {
                continue;
            }
            let season = self.store.add(season)?;
            for row in focus {
                self.add::<SeasonFocus>(row, object!({"season_id": season.id}))?;
            }
        }
        Ok(())
    }

    fn sub_area(&self, area: i64, name: &str) -> Result<Option<SubArea>> {
        let params = rusqlite::params![area, name];
        self.store.first("WHERE area_id = ? AND name = ?", params)
    }

    fn notes(&mut self) -> Result<()> {
        for mut raw in self.section("notes")? {
            let link = raw.shift_remove("link").filter(|link| !link.is_null());
            if let Some(link) = link {
                let mut link = fields_of(link)?;
                if link.get("kind").is_some_and(|kind| kind == "habit") {
                    let slug = column_of::<String>(&link, "slug")?;
                    raw.insert("habit".into(), slug.into());
                } else {
                    put_quest(&mut link, "note link")?;
                    raw.append(&mut link);
                }
            }
            let mut note: Note = self.read(raw, Value::Null)?;
            note.text =
                clean(Some(&note.text)).ok_or_else(|| Error::invalid("import note has no text"))?;
            self.store.add(note)?;
        }
        Ok(())
    }
}

fn column_of<T: Field>(raw: &Fields, name: &str) -> Result<T> {
    Ok(column(raw, name)?)
}

/// Turns `kind` and `id` into the column that links to that quest item.
fn put_quest(raw: &mut Fields, what: &str) -> Result<()> {
    let kind: String = column_of(raw, "kind")?;
    let id: i64 = column_of(raw, "id")?;
    if QUESTS.iter().all(|(known, _)| *known != kind) {
        return Err(Error::Invalid(format!(
            "import {what} kind {} is not a quest item",
            quoted(&kind)
        )));
    }
    raw.shift_remove("kind");
    raw.shift_remove("id");
    raw.insert(format!("{kind}_id"), id.into());
    Ok(())
}

fn fields_of(value: Value) -> Result<Fields> {
    match value {
        Value::Object(fields) => Ok(fields),
        _ => Err(Issue::new("dict_type", "Input should be a valid dictionary").into()),
    }
}

/// The rows listed under `name`, none when nothing is.
fn rows_in(raw: &mut Fields, name: &str) -> Result<Vec<Fields>> {
    match raw.shift_remove(name) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(value) if value == "" => Ok(Vec::new()),
        Some(Value::Array(rows)) => rows.into_iter().map(fields_of).collect(),
        Some(_) => {
            let issue = Issue::new("list_type", "Input should be a valid list");
            Err(issue.inside(name).into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::base::{Clock, Instant};

    /// Compared part by part: a whole file is too long to read when it fails.
    fn same(is: &Value, was: &Value) {
        for (name, was) in was.as_object().unwrap() {
            assert_eq!(&is[name], was, "{name}");
        }
    }

    #[test]
    fn a_file_added_to_your_own_areas_leaves_them() {
        let zone = jiff::tz::TimeZone::get("Europe/Rome").unwrap();
        let clock = Clock(Instant::parse("2026-12-24T10:00:00Z"));
        let database = || crate::db::open_in_memory(&zone, clock).unwrap();
        let demo = database();
        let demo = Store {
            db: &demo,
            zone: &zone,
            clock,
        };
        crate::demo::load(&demo, demo.today(), crate::demo::Demo::Weeks, false).unwrap();
        // The file says nothing of a sixth area, nor of a sleep link.
        let mut file = export(&demo).unwrap();
        let links = file["area_links"].as_array_mut().unwrap();
        links.retain(|link| link["reading"] != "asleep_minutes");

        let sleeps = "SELECT count(*) FROM area_link WHERE reading = 'ASLEEP_MINUTES'";
        let areas = "SELECT count(*) FROM life_area";
        let learning = "INSERT INTO life_area (slug, name, position, created_at)
                        VALUES ('learning', 'Learning', 5, '2026-12-24 10:00:00.000000')";
        for (change, kept_sleep, kept_areas) in [
            ("", 0, 5),
            (learning, 1, 6),
            (
                "UPDATE life_area SET name = 'Play' WHERE slug = 'fun'",
                1,
                5,
            ),
            ("UPDATE life_area SET position = 9 WHERE slug = 'fun'", 1, 5),
            (
                "UPDATE life_area SET archived_at = created_at WHERE slug = 'fun'",
                1,
                5,
            ),
            ("UPDATE area_link SET importance = 4 WHERE id = 1", 1, 5),
            (
                "UPDATE area_link SET target = 450, every_days = 1 WHERE id = 1",
                1,
                5,
            ),
            ("DELETE FROM area_link WHERE id = 2", 1, 5),
        ] {
            let db = database();
            let store = Store {
                db: &db,
                zone: &zone,
                clock,
            };
            if !change.is_empty() {
                store.run(change, []).unwrap();
            }
            import(&store, serde_json::from_value(file.clone()).unwrap(), false).unwrap();
            let count = |sql| store.query(sql, [], |row| row.get::<_, i64>(0)).unwrap();
            assert_eq!(count(sleeps), [kept_sleep], "{change}");
            assert_eq!(count(areas), [kept_areas], "{change}");
        }
    }

    #[test]
    fn a_file_brings_everything_back() {
        let zone = jiff::tz::TimeZone::get("Europe/Rome").unwrap();
        let clock = Clock(Instant::parse("2026-12-24T10:00:00Z"));
        let database = || crate::db::open_in_memory(&zone, clock).unwrap();
        let (here, there) = (database(), database());
        let [here, there] = [&here, &there].map(|db| Store {
            db,
            zone: &zone,
            clock,
        });
        crate::demo::load(&here, here.today(), crate::demo::Demo::Weeks, false).unwrap();
        let left_out = "INSERT INTO area_left_out (habit_id, created_at)
                        SELECT id, '2026-12-24 10:00:00.000000' FROM habit
                        WHERE slug = 'instagram-cap'";
        assert_eq!(here.run(left_out, []).unwrap(), 1);
        let file = export(&here).unwrap();
        let fields = || serde_json::from_value::<Fields>(file.clone()).unwrap();
        import(&there, fields(), false).unwrap();
        same(&export(&there).unwrap(), &file);
        import(&there, fields(), true).unwrap();
        same(&export(&there).unwrap(), &file);
    }
}
