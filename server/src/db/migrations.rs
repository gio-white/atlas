//! Brings a database from any earlier version to today's, in place. Each step names the schema
//! version that brought its change and does nothing when the change is already there.

use std::collections::HashMap;

use rusqlite::OptionalExtension;

use super::legacy_habits::{LegacyEntry, LegacyHabit, convert_legacy_habit};
use super::names::*;
use super::tables::{Area, AreaLink, Chapter, HabitFreeze, HabitMark, HabitRule, Task};
use crate::base::{Day, Error, Json, Result, Row, Store, sum};

pub const SCHEMA_VERSION: i64 = 26;

const SCHEMA: &str = include_str!("schema.sql");

/// The habit table as schema 14 left it. Older steps rebuild this shape, not today's, so a
/// database from any version reaches schema 15's conversion intact.
const HABIT_V14: &str = "CREATE TABLE habit__new (
    id INTEGER NOT NULL,
    metric_id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    period VARCHAR(5) NOT NULL,
    target_value FLOAT NOT NULL,
    comparator VARCHAR(8) NOT NULL,
    weekdays JSON,
    active_from DATE NOT NULL,
    active_to DATE,
    kind VARCHAR(8) NOT NULL,
    time_of_day VARCHAR(9) NOT NULL,
    archived_at DATETIME,
    PRIMARY KEY (id),
    FOREIGN KEY(metric_id) REFERENCES metric (id)
)";
const HABIT_V14_COLUMNS: [&str; 13] = [
    "id",
    "metric_id",
    "slug",
    "name",
    "period",
    "target_value",
    "comparator",
    "weekdays",
    "active_from",
    "active_to",
    "kind",
    "time_of_day",
    "archived_at",
];

pub fn upgrade(store: &Store<'_>) -> Result<()> {
    let found = stored_version(store)?;
    // This version could write what the newer one no longer understands.
    if let Some(found) = found.filter(|found| *found > SCHEMA_VERSION) {
        return Err(Error::Conflict(format!(
            "it was last opened by a newer Atlas (schema {found}; this one knows up to \
             {SCHEMA_VERSION}). Update Atlas and try again"
        )));
    }
    // The switch does nothing inside a transaction, and rebuilding a table others point at
    // needs it off.
    store.db.execute_batch("PRAGMA foreign_keys = OFF; BEGIN")?;
    let done = steps(store, found);
    let end = if done.is_ok() { "COMMIT" } else { "ROLLBACK" };
    store.db.execute_batch(end)?;
    store.db.execute_batch("PRAGMA foreign_keys = ON")?;
    done
}

fn steps(store: &Store<'_>, found: Option<i64>) -> Result<()> {
    let before = |version| found.is_some_and(|found| found < version);
    if before(11) {
        drop_old_goals(store)?;
    }
    if before(13) {
        // Before the tables are made, or empty library tables would stand beside the old ones.
        rename_entertainment(store)?;
    }
    if before(15) && has(store, "habit")? {
        // Rebuilt from their old shape first; the schema's own indexes need the new one.
        if before(10) {
            add_habit_kind(store)?;
        }
        if before(11) {
            drop_habit_goal(store)?;
        }
    }
    store.db.execute_batch(SCHEMA)?;
    if before(5) {
        fill_screen_sessions(store)?;
    }
    if before(9) {
        add_column(store, "library_title", "rating", "INTEGER")?;
        add_column(store, "library_title", "link", "VARCHAR")?;
    }
    if before(12) {
        replace_areas(store)?;
    }
    if before(15) {
        rebuild_habits(store)?;
    }
    if before(20) {
        weights_to_percentages(store, |_, _| true)?;
    }
    if found.is_none_or(|found| found < 25) {
        first_areas(store)?;
    }
    // Not tied to a version: a copy from before a merge can carry the number without the
    // column.
    add_column(store, "screen_device", "complete_through", "DATETIME")?;
    add_column(store, "habit", "flag", "VARCHAR(8)")?;
    add_column(store, "goal", "pin_rank", "INTEGER")?;
    add_column(store, "sleep_session", "device", "VARCHAR")?;
    if found.is_none_or(|found| found < SCHEMA_VERSION) {
        store.run(
            "INSERT INTO schema_version (id, version) VALUES (1, ?1)
             ON CONFLICT (id) DO UPDATE SET version = ?1",
            [SCHEMA_VERSION],
        )?;
    }
    Ok(())
}

/// The areas everybody starts with, in order, and what your devices send already counting toward
/// them with its importance, so Prism has something to show before anything is set up.
pub const FIRST_AREAS: [(&str, &[(AreaReading, i64)]); 5] = [
    (
        "Health",
        &[
            (AreaReading::AsleepMinutes, 5),
            (AreaReading::BadAppMinutes, 2),
        ],
    ),
    (
        "Fitness",
        &[(AreaReading::WorkoutMinutes, 5), (AreaReading::Steps, 3)],
    ),
    ("Business", &[]),
    ("Fun", &[]),
    ("Relationships", &[]),
];

/// Schema 25.
fn first_areas(store: &Store<'_>) -> Result<()> {
    for (position, (name, readings)) in FIRST_AREAS.into_iter().enumerate() {
        let slug = name.to_lowercase();
        if store.by_slug::<Area>(&slug)?.is_some() {
            continue;
        }
        let area = store.add(Area {
            id: 0,
            slug,
            name: name.to_owned(),
            position: position as i64,
            archived_at: None,
            created_at: store.now(),
        })?;
        for (reading, importance) in readings {
            store.add(AreaLink {
                id: 0,
                area_id: area.id,
                sub_area_id: None,
                habit_id: None,
                goal_id: None,
                reading: Some(*reading),
                importance: *importance,
                target: None,
                every_days: None,
                created_at: store.now(),
            })?;
        }
    }
    Ok(())
}

/// The schema version in the file; None when it is new.
pub fn stored_version(store: &Store<'_>) -> Result<Option<i64>> {
    if !has(store, "schema_version")? {
        return Ok(None);
    }
    Ok(store
        .db
        .query_row(
            "SELECT version FROM schema_version WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .optional()?)
}

fn has(store: &Store<'_>, table: &str) -> Result<bool> {
    let names = store.query(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        [table],
        |_| Ok(()),
    )?;
    Ok(!names.is_empty())
}

fn columns(store: &Store<'_>, table: &str) -> Result<Vec<String>> {
    store.query("SELECT name FROM pragma_table_info(?)", [table], |row| {
        row.get(0)
    })
}

fn add_column(store: &Store<'_>, table: &str, column: &str, kind: &str) -> Result<()> {
    if !columns(store, table)?.iter().any(|name| name == column) {
        store.run(
            &format!("ALTER TABLE {table} ADD COLUMN {column} {kind}"),
            [],
        )?;
    }
    Ok(())
}

/// Makes `table` anew from its statement in `schema.sql` under a temporary name, for `fill` to
/// copy into, then puts it in the old one's place.
fn rebuild(store: &Store<'_>, table: &str, fill: impl FnOnce(&str) -> Result<()>) -> Result<()> {
    let start = format!("CREATE TABLE IF NOT EXISTS {table} (");
    let (_, rest) = SCHEMA
        .split_once(&start)
        .expect("every table is in schema.sql");
    let columns = rest.split(";\n").next().unwrap_or(rest);
    let fresh = format!("{table}__new");
    store.run(&format!("CREATE TABLE {fresh} ({columns}"), [])?;
    fill(&fresh)?;
    swap(store, table)?;
    // The old table's indexes went with it.
    Ok(store.db.execute_batch(SCHEMA)?)
}

fn swap(store: &Store<'_>, table: &str) -> Result<()> {
    Ok(store.db.execute_batch(&format!(
        "DROP TABLE {table}; ALTER TABLE {table}__new RENAME TO {table}"
    ))?)
}

/// Schema 11 replaced the first goals, milestones, and tasks. Each is known by a column only
/// the old shape has.
fn drop_old_goals(store: &Store<'_>) -> Result<()> {
    for (table, marker) in [("task", "bucket"), ("milestone", "name"), ("goal", "slug")] {
        if columns(store, table)?.iter().any(|name| name == marker) {
            store.run(&format!("DROP TABLE {table}"), [])?;
        }
    }
    Ok(())
}

/// Schema 13: `entertainment_*` became `library_*`. SQLite rewrites the foreign keys that point
/// at a renamed table; indexes keep their old names, so each is made again.
fn rename_entertainment(store: &Store<'_>) -> Result<()> {
    for part in ["topic", "title", "title_topic"] {
        let (old, new) = (format!("entertainment_{part}"), format!("library_{part}"));
        if has(store, &old)? && !has(store, &new)? {
            store.run(&format!("ALTER TABLE {old} RENAME TO {new}"), [])?;
        }
    }
    let indexes: Vec<(String, String)> = store.query(
        "SELECT name, sql FROM sqlite_master
         WHERE type = 'index' AND name LIKE 'ix_entertainment_%' AND sql IS NOT NULL",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    for (name, sql) in indexes {
        store.run(&format!("DROP INDEX {name}"), [])?;
        store.run(&sql.replace("entertainment_", "library_"), [])?;
    }
    Ok(())
}

/// Schema 10: what a habit is (a check, a count, a duration) and its time of day.
fn add_habit_kind(store: &Store<'_>) -> Result<()> {
    let known = columns(store, "habit")?;
    let misses = |name: &str| !known.iter().any(|known| known == name);
    if misses("metric_id") {
        return Ok(());
    }
    if misses("kind") {
        store.db.execute_batch(
            "ALTER TABLE habit ADD COLUMN kind VARCHAR NOT NULL DEFAULT 'COUNT';
             UPDATE habit SET kind = CASE
                 (SELECT upper(value_type) FROM metric WHERE metric.id = habit.metric_id)
                 WHEN 'BOOL' THEN 'CHECK' WHEN 'DURATION' THEN 'DURATION' ELSE 'COUNT' END",
        )?;
    }
    if misses("time_of_day") {
        store.run(
            "ALTER TABLE habit ADD COLUMN time_of_day VARCHAR NOT NULL DEFAULT 'ANYTIME'",
            [],
        )?;
    }
    add_column(store, "habit", "archived_at", "DATETIME")
}

/// Schema 11: habits no longer belong to a goal.
fn drop_habit_goal(store: &Store<'_>) -> Result<()> {
    let known = columns(store, "habit")?;
    if !known.iter().any(|name| name == "goal_id") {
        return Ok(());
    }
    let kept = HABIT_V14_COLUMNS
        .iter()
        .filter(|name| known.iter().any(|known| known == *name))
        .copied()
        .collect::<Vec<_>>()
        .join(", ");
    store.run(HABIT_V14, [])?;
    store.run(
        &format!("INSERT INTO habit__new ({kept}) SELECT {kept} FROM habit"),
        [],
    )?;
    swap(store, "habit")
}

/// Schema 5: screen time became sessions of its own; each entry of a screen app becomes one.
fn fill_screen_sessions(store: &Store<'_>) -> Result<()> {
    store.run(
        "INSERT INTO screen_session
             (app_id, minutes, occurred_on, note, source, created_at, entry_id)
         SELECT screen_app.id, value_num, occurred_on, note, source, created_at, entry.id
         FROM entry JOIN screen_app ON screen_app.metric_id = entry.metric_id
         WHERE value_num > 0
             AND entry.id NOT IN
                 (SELECT entry_id FROM screen_session WHERE entry_id IS NOT NULL)
         ORDER BY entry.id",
        [],
    )?;
    Ok(())
}

/// Schema 12: areas are gone. A metric keeps what its area said about it: made by a habit, for
/// screen time, for the journal, or by hand. One in an archived area becomes archived.
fn replace_areas(store: &Store<'_>) -> Result<()> {
    let known = columns(store, "metric")?;
    if !known.iter().any(|name| name == "area_id") {
        return Ok(());
    }
    let has_areas = has(store, "area")?;
    let area_is = |slug: &str| {
        if has_areas {
            format!("a.slug = '{slug}'")
        } else {
            "0".to_owned()
        }
    };
    let (archived, from) = if has_areas {
        (
            "COALESCE(m.archived_at, a.archived_at)",
            "metric m LEFT JOIN area a ON a.id = m.area_id",
        )
    } else {
        ("m.archived_at", "metric m")
    };
    rebuild(store, "metric", |fresh| {
        store.run(
            &format!(
                "INSERT INTO {fresh}
                     (id, slug, name, value_type, unit, aggregation, direction, archived_at, origin)
                 SELECT m.id, m.slug, m.name, m.value_type, m.unit, m.aggregation, m.direction,
                     {archived},
                     CASE WHEN m.id IN (SELECT metric_id FROM screen_app) OR {} THEN 'SCREEN'
                          WHEN m.slug = 'journal' THEN 'JOURNAL'
                          WHEN {} THEN 'HABIT' ELSE 'MANUAL' END
                 FROM {from}",
                area_is("screen"),
                area_is("habits"),
            ),
            [],
        )?;
        Ok(())
    })?;
    if has_areas {
        store.run("DROP TABLE area", [])?;
    }
    Ok(())
}

struct OldHabit {
    id: i64,
    metric_id: i64,
    first_day: Day,
    legacy: LegacyHabit,
    breaks: Vec<(Day, Day, Option<String>)>,
}

/// Schema 15: the habits rebuild. Each habit loses its metric, kind, and target. Its schedule
/// becomes its first rule, its past becomes Done marks, its skips and pauses become freezes. One
/// that had ended is archived. The metrics it read are archived too, unless they back a screen
/// app, so they leave the New entry list while their entries stay.
fn rebuild_habits(store: &Store<'_>) -> Result<()> {
    if !columns(store, "habit")?
        .iter()
        .any(|name| name == "metric_id")
    {
        return Ok(());
    }
    let (now, today) = (store.now(), store.today());
    let habits = old_habits(store)?;
    rebuild(store, "habit", |fresh| {
        store.run(
            &format!(
                "INSERT INTO {fresh}
                     (id, slug, name, time_of_day, first_day, archived_at, created_at)
                 SELECT id, slug, name, time_of_day, active_from,
                     COALESCE(archived_at, CASE WHEN active_to < ?1
                         THEN active_to || ' 23:59:00.000000' END), ?2
                 FROM habit"
            ),
            rusqlite::params![today, now],
        )?;
        Ok(())
    })?;
    for old in habits {
        let entries = store.query(
            "SELECT id, occurred_on, value_num, value_bool FROM entry WHERE metric_id = ?",
            [old.metric_id],
            |row| {
                Ok(LegacyEntry {
                    id: row.get(0)?,
                    day: row.get(1)?,
                    at: None,
                    created_at: None,
                    value: numeric(row.get(2)?, row.get(3)?),
                })
            },
        )?;
        let (rule, done) = convert_legacy_habit(&old.legacy, &entries, today);
        let (source, threshold, value) = match rule.reads {
            Some((app, threshold, value)) => (Some(app), Some(threshold), Some(value)),
            None => (None, None, None),
        };
        store.add(HabitRule {
            id: 0,
            habit_id: old.id,
            starts_on: old.first_day,
            frequency: rule.frequency,
            weekdays: rule.weekdays.map(Json),
            times: rule.times,
            check: if source.is_some() {
                HabitCheck::Data
            } else {
                HabitCheck::Manual
            },
            source: source.as_ref().map(|_| HabitSource::ScreenApp),
            source_ref: source,
            threshold,
            value,
            created_at: now,
        })?;
        for day in done {
            store.add(HabitMark {
                id: 0,
                habit_id: old.id,
                day,
                result: MarkResult::Done,
                created_at: now,
            })?;
        }
        for (start_on, end_on, reason) in old.breaks {
            store.add(HabitFreeze {
                id: 0,
                habit_id: Some(old.id),
                start_on,
                end_on,
                reason,
                created_at: now,
            })?;
        }
        if old.legacy.screen_app.is_none() {
            store.run(
                "UPDATE metric SET archived_at = ?
                 WHERE id = ? AND archived_at IS NULL AND origin IN ('MANUAL', 'HABIT')",
                rusqlite::params![now, old.metric_id],
            )?;
        }
    }
    if has(store, "habit_break")? {
        store.run("DROP TABLE habit_break", [])?;
    }
    Ok(())
}

fn old_habits(store: &Store<'_>) -> Result<Vec<OldHabit>> {
    let mut breaks: HashMap<i64, Vec<(Day, Day, Option<String>)>> = HashMap::new();
    if has(store, "habit_break")? {
        let rows = store.query(
            "SELECT habit_id, start_on, end_on, note FROM habit_break ORDER BY id",
            [],
            |row| Ok((row.get(0)?, (row.get(1)?, row.get(2)?, row.get(3)?))),
        )?;
        for (habit, pause) in rows {
            breaks.entry(habit).or_default().push(pause);
        }
    }
    let read = |row: &Row<'_>| {
        let id = row.get(0)?;
        let breaks = breaks.remove(&id).unwrap_or_default();
        let weekdays: Option<Json<Vec<i64>>> = row.get(5)?;
        let mut weekdays = weekdays.map(|days| days.0).unwrap_or_default();
        weekdays.sort_unstable();
        weekdays.dedup();
        let first_day = row.get(6)?;
        Ok(OldHabit {
            id,
            metric_id: row.get(1)?,
            first_day,
            legacy: LegacyHabit {
                period: row.get(2)?,
                target: row.get(3)?,
                comparator: row.get(4)?,
                weekdays,
                active_from: first_day,
                active_to: row.get(7)?,
                kind: row.get::<_, String>(8)?.to_lowercase(),
                aggregation: row.get(9)?,
                screen_app: row.get(10)?,
                breaks: breaks
                    .iter()
                    .map(|(start, end, _)| (*start, *end))
                    .collect(),
            },
            breaks,
        })
    };
    let habits = store.query(
        "SELECT h.id, h.metric_id, h.period, h.target_value, h.comparator, h.weekdays,
             h.active_from, h.active_to, h.kind, m.aggregation, s.slug
         FROM habit h JOIN metric m ON m.id = h.metric_id
             LEFT JOIN screen_app s ON s.metric_id = h.metric_id",
        [],
        read,
    )?;
    match habits
        .iter()
        .find(|old| !["check", "count", "duration", "quit"].contains(&old.legacy.kind.as_str()))
    {
        Some(old) => Err(Error::Invalid(format!(
            "unknown habit kind {:?}",
            old.legacy.kind
        ))),
        None => Ok(habits),
    }
}

/// An entry's number; a yes is 1 and a no is 0.
pub fn numeric(number: Option<f64>, answer: Option<bool>) -> Option<f64> {
    number.or(answer.map(|yes| if yes { 1.0 } else { 0.0 }))
}

/// Schema 20: task weights became percentages of their milestone or side quest, chapters
/// included. Where any task there had a relative weight (empty counted as 1), every one gets its
/// share. `wanted` picks the milestones and side quests by kind and id: an older import converts
/// only what it brought.
pub fn weights_to_percentages(store: &Store<'_>, wanted: impl Fn(&str, i64) -> bool) -> Result<()> {
    let root = |milestone: Option<i64>, side_quest: Option<i64>| {
        milestone
            .map(|id| ("milestone", id))
            .or(side_quest.map(|id| ("side_quest", id)))
    };
    let chapters: HashMap<i64, _> = store
        .rows::<Chapter>("", [])?
        .into_iter()
        .map(|chapter| {
            (
                chapter.id,
                root(chapter.milestone_id, chapter.side_quest_id),
            )
        })
        .collect();
    let mut groups: HashMap<(&str, i64), Vec<Task>> = HashMap::new();
    for task in store.rows::<Task>("", [])? {
        let found = root(task.milestone_id, task.side_quest_id)
            .or_else(|| chapters.get(&task.chapter_id?).copied().flatten());
        if let Some((kind, id)) = found
            && wanted(kind, id)
        {
            groups.entry((kind, id)).or_default().push(task);
        }
    }
    for tasks in groups.into_values() {
        let weights: Vec<_> = tasks.iter().map(|task| task.weight).collect();
        for (mut task, weight) in tasks.into_iter().zip(as_percentages(&weights)) {
            if task.weight != weight {
                task.weight = weight;
                store.save(&task)?;
            }
        }
    }
    Ok(())
}

/// Relative weights (None counts as 1) as percentages of their total, to one decimal. With none
/// set an even split needs no stored weight, so all stay empty.
fn as_percentages(weights: &[Option<f64>]) -> Vec<Option<f64>> {
    let relative = || weights.iter().map(|weight| weight.unwrap_or(1.0).max(0.0));
    let total = sum(relative());
    if total <= 0.0 || weights.iter().all(Option::is_none) {
        return vec![None; weights.len()];
    }
    relative()
        .map(|weight| Some(crate::base::fixed(weight / total * 100.0, 1)))
        .collect()
}

#[cfg(test)]
mod tests;
