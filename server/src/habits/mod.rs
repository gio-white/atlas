//! Habits: rule versions, your answers (marks), and freezes. A habit is ticked by you or checked
//! from your data, and a day is judged by the rule version in force that day. Habits only read
//! the rest of Atlas. docs/domain/habits.md

mod judge;
#[cfg(test)]
mod judged;
mod readings;
mod sleep_goal;
mod views;

use std::collections::HashMap;
use std::rc::Rc;

use rusqlite::params;
use serde::Serialize;

pub use judge::{DayReason, DayStatus, Pace, Today};
pub use sleep_goal::{SleepGoal, USUAL_SLEEP_GOAL, sleep_goal};
pub use views::{Habits, HabitsDay, HabitsSpan, Kept, habits_day, habits_span};

use crate::app::{Route, delete, get, patch, post, put};
use crate::base::*;
use crate::challenges::settle;
use crate::db::*;

const NOTE_MAX_LENGTH: usize = 500;

pub fn routes() -> Vec<Route> {
    vec![
        get("/habits", |store, ask| {
            let archived = ask.query("include_archived")?.unwrap_or(true);
            json(habits(store, archived)?)
        }),
        post("/habits", |store, ask| {
            let new = ask.body(|body| {
                Ok(NewHabit {
                    name: body.need("name")?,
                    slug: body.get("slug")?,
                    time_of_day: body.or("time_of_day", TimeOfDay::Anytime)?,
                    first_day: body.get("first_day")?,
                    rule: body.need("rule")?,
                })
            })?;
            created(shown(store, &add_habit(store, new)?)?)
        }),
        get("/habits/{slug}", |store, ask| {
            json(shown(store, &habit(store, ask.slug())?)?)
        }),
        patch("/habits/{slug}", |store, ask| {
            let (name, time_of_day, rule, apply) = ask.body(|body| {
                Ok((
                    body.get::<String>("name")?,
                    body.get("time_of_day")?,
                    body.get::<RuleSpec>("rule")?,
                    body.or("apply", Apply::FromToday)?,
                ))
            })?;
            let mut habit = habit(store, ask.slug())?;
            if let Some(name) = name {
                habit.name =
                    clean(Some(&name)).ok_or_else(|| Error::invalid("name must not be empty"))?;
            }
            habit.time_of_day = time_of_day.unwrap_or(habit.time_of_day);
            if let Some(rule) = rule {
                change_rule(store, &habit, rule.checked(store)?, apply)?;
            }
            store.save(&habit)?;
            json(shown(store, &habit)?)
        }),
        delete("/habits/{slug}", |store, ask| {
            let habit = habit(store, ask.slug())?;
            delete_habit(store, habit.id)?;
            empty()
        }),
        put("/habits/{slug}/days/{day}", |store, ask| {
            let day: Day = ask.part("day")?;
            let result = ask.body(|body| body.need("result"))?;
            let habit = habit(store, ask.slug())?;
            let result = set_day(store, &habit, day, result)?;
            json(serde_json::json!({ "day": day, "result": result }))
        }),
        delete("/habits/{slug}/days/{day}", |store, ask| {
            let day: Day = ask.part("day")?;
            clear_day(store, habit(store, ask.slug())?.id, day)?;
            empty()
        }),
        put("/habits/{slug}/days/{day}/note", |store, ask| {
            let day: Day = ask.part("day")?;
            let text: String = ask.body(|body| body.need("text"))?;
            json(set_note(store, &habit(store, ask.slug())?, day, &text)?)
        }),
        delete("/habits/{slug}/days/{day}/note", |store, ask| {
            let day: Day = ask.part("day")?;
            set_note(store, &habit(store, ask.slug())?, day, "")?;
            empty()
        }),
        put("/habits/{slug}/flag", |store, ask| {
            let flag = ask.body(|body| body.need("flag"))?;
            json(set_flag(store, ask.slug(), Some(flag))?)
        }),
        delete("/habits/{slug}/flag", |store, ask| {
            json(set_flag(store, ask.slug(), None)?)
        }),
        post("/habits/{slug}/archive", |store, ask| {
            let mut habit = habit(store, ask.slug())?;
            if habit.archived_at.is_some() {
                return Err(Error::Invalid(format!(
                    "habit {} is already archived",
                    quoted(&habit.slug)
                )));
            }
            habit.archived_at = Some(store.now());
            store.save(&habit)?;
            json(shown(store, &habit)?)
        }),
        post("/habits/{slug}/restore", |store, ask| {
            let habit = habit(store, ask.slug())?;
            json(shown(store, &restore(store, habit)?)?)
        }),
        get("/freezes", |store, ask| {
            json(freezes(store, ask.query::<String>("habit")?.as_deref())?)
        }),
        post("/freezes", |store, ask| {
            let (slug, start_on, end_on, reason) = ask.body(|body| {
                Ok((
                    body.get::<String>("habit")?,
                    body.get("start_on")?,
                    body.get("end_on")?,
                    body.get::<String>("reason")?,
                ))
            })?;
            let habit = slug
                .filter(|slug| !slug.is_empty())
                .map(|slug| habit(store, &slug))
                .transpose()?;
            let start_on = start_on.unwrap_or_else(|| store.today());
            let end_on = end_on.unwrap_or(start_on);
            if end_on < start_on {
                return Err(Error::invalid(
                    "the end date must be on or after the start date",
                ));
            }
            let row = store.add(HabitFreeze {
                id: 0,
                habit_id: habit.as_ref().map(|habit| habit.id),
                start_on,
                end_on,
                reason: clean(reason.as_deref()),
                created_at: store.now(),
            })?;
            created(Freeze::of(row, habit.map(|habit| habit.slug)))
        }),
        delete("/freezes/{id}", |store, ask| {
            let id = ask.id()?;
            let row: Option<HabitFreeze> = store.find(id)?;
            let row = row.ok_or_else(|| Error::no_id("freeze", id))?;
            store.delete::<HabitFreeze>(row.id)?;
            empty()
        }),
        // A challenge that ended archives the habits made for it before they are shown.
        get("/views/habits/day", |store, ask| {
            settle(store)?;
            let today = Today::on(store, ask.query("as_of")?);
            let sunday = Period::Week.around(today.day).1;
            json(habits_day(
                store,
                &Habits::active(store, sunday, None)?,
                today,
            )?)
        }),
        get("/views/habits/week", |store, ask| {
            settle(store)?;
            json(span_view(store, Period::Week, ask.query("as_of")?)?)
        }),
        get("/views/habits/month", |store, ask| {
            settle(store)?;
            json(span_view(store, Period::Month, ask.query("as_of")?)?)
        }),
        // Singular, like the app's /habit/:slug: a habit called "day" stays reachable.
        get("/views/habit/{slug}", |store, ask| {
            let days = ask.query("days")?.unwrap_or(14);
            let as_of = ask.query("as_of")?;
            json(views::habit_detail(store, ask.slug(), as_of, days)?)
        }),
    ]
}

pub fn habit(store: &Store<'_>, slug: &str) -> Result<Habit> {
    store.need_slug(&normalize_slug(slug)?)
}

// --- Rules -----------------------------------------------------------------------------------

names! {
    /// Which days a changed rule judges.
    Apply { FromToday = "from_today", AllDays = "all_days" }
}

/// A rule as asked for: how often, and how it is checked.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RuleSpec {
    pub frequency: Frequency,
    pub weekdays: Option<Vec<i64>>,
    pub times: Option<i64>,
    pub check: HabitCheck,
    pub source: Option<HabitSource>,
    #[serde(skip_serializing_if = "Option::is_none")]
    /// The category or app a screen source reads.
    pub source_ref: Option<String>,
    pub threshold: Option<Threshold>,
    pub value: Option<f64>,
}

impl RuleSpec {
    /// A habit you tick.
    pub fn manual(frequency: Frequency) -> Self {
        Self {
            frequency,
            weekdays: None,
            times: None,
            check: HabitCheck::Manual,
            source: None,
            source_ref: None,
            threshold: None,
            value: None,
        }
    }
}

impl Field for RuleSpec {
    fn read(value: &Value) -> Result<Self, Issue> {
        let mut body = Fields::of(value)?;
        let rule = Self {
            frequency: body.need("frequency")?,
            weekdays: body.get("weekdays")?,
            times: body.get("times")?,
            check: body.or("check", HabitCheck::Manual)?,
            source: body.get("source")?,
            source_ref: body.get("source_ref")?,
            threshold: body.get("threshold")?,
            value: body.get("value")?,
        };
        body.done()?;
        Ok(rule)
    }
}

impl From<&HabitRule> for RuleSpec {
    fn from(row: &HabitRule) -> Self {
        Self {
            frequency: row.frequency,
            weekdays: row.weekdays.as_ref().map(|days| days.0.clone()),
            times: row.times,
            check: row.check,
            source: row.source,
            source_ref: row.source_ref.clone(),
            threshold: row.threshold,
            value: row.value,
        }
    }
}

/// What a source is called, its first threshold and value, and whether it is a time of day.
struct SourceSpec {
    label: &'static str,
    thresholds: &'static [Threshold],
    default: Threshold,
    value: f64,
    time_of_day: bool,
}

fn source_spec(source: HabitSource) -> SourceSpec {
    use Threshold::*;
    let time = |label, value| SourceSpec {
        label,
        thresholds: &[Before, After],
        default: Before,
        value,
        time_of_day: true,
    };
    let minutes = |label, default, value| SourceSpec {
        label,
        thresholds: &[AtLeast, AtMost],
        default,
        value,
        time_of_day: false,
    };
    match source {
        HabitSource::WakeTime => time("Wake time", 7.0 * 60.0),
        HabitSource::Bedtime => time("Bedtime", 23.0 * 60.0),
        HabitSource::TimeAsleep => minutes("Time asleep", AtLeast, 7.0 * 60.0),
        HabitSource::ScreenBadApps => minutes("Screen time in Bad apps", AtMost, 90.0),
        HabitSource::ScreenCategory => minutes("Screen time in a category", AtMost, 60.0),
        HabitSource::ScreenApp => minutes("Screen time in an app", AtMost, 30.0),
        HabitSource::ScreenTotal => minutes("Screen time, total", AtMost, 180.0),
        HabitSource::SessionsPlanned => SourceSpec {
            thresholds: &[Before],
            ..time("Sessions planned", 12.0 * 60.0)
        },
    }
}

impl RuleSpec {
    /// The rule with nothing out of place and a source's defaults filled in, or an error.
    pub fn checked(self, store: &Store<'_>) -> Result<Self> {
        let wrong = |words: &str| Err(Error::invalid(words));
        let mut rule = Self::manual(self.frequency);
        let mut days = self.weekdays.unwrap_or_default();
        days.sort_unstable();
        days.dedup();
        match self.frequency {
            Frequency::SpecificDays => {
                if days.is_empty() {
                    return wrong("pick at least one day");
                }
                if days.iter().any(|day| !(1..=7).contains(day)) {
                    return wrong("days must be 1 (Monday) to 7 (Sunday)");
                }
                rule.weekdays = Some(days);
            }
            _ if !days.is_empty() => return wrong("days are only set for specific days"),
            _ => {}
        }
        let most = match self.frequency {
            Frequency::TimesAWeek => Some(7),
            Frequency::TimesAMonth => Some(31),
            _ => None,
        };
        match (most, self.times) {
            (Some(most), Some(times)) if (1..=most).contains(&times) => rule.times = Some(times),
            (Some(most), _) => {
                return Err(Error::Invalid(format!("times must be 1 to {most}")));
            }
            (None, Some(_)) => return wrong("times are only set for times a week or a month"),
            (None, None) => {}
        }
        if self.check == HabitCheck::Manual {
            if self.source.is_some()
                || self.source_ref.is_some()
                || self.threshold.is_some()
                || self.value.is_some()
            {
                return wrong("a habit you tick has no source or threshold");
            }
            return Ok(rule);
        }

        let Some(source) = self.source else {
            return wrong("a data habit needs a source");
        };
        let spec = source_spec(source);
        let threshold = self.threshold.unwrap_or(spec.default);
        if !spec.thresholds.contains(&threshold) {
            let words: Vec<_> = spec.thresholds.iter().map(|known| known.word()).collect();
            return Err(Error::Invalid(format!(
                "{} takes {}",
                spec.label,
                words.join(", ")
            )));
        }
        let value = self.value.unwrap_or(spec.value);
        if spec.time_of_day {
            if !(0.0..MINUTES_A_DAY).contains(&value) {
                return wrong("a time must be between 00:00 and 23:59");
            }
        } else if value <= 0.0 || value > MINUTES_A_DAY {
            return wrong("minutes must be more than 0 and at most 24 hours");
        }
        let picked = |what: &str| match self.source_ref.as_deref() {
            None | Some("") => Err(Error::Invalid(format!("pick a {what}"))),
            Some(slug) => normalize_slug(slug),
        };
        let in_use = |what: &str, slug: &str, archived_at: Option<Instant>| match archived_at {
            Some(_) => Err(Error::Invalid(format!(
                "{what} {} is archived",
                quoted(slug)
            ))),
            None => Ok(()),
        };
        rule.source_ref = match source {
            HabitSource::ScreenCategory => {
                let slug = picked("category")?;
                let row: ScreenCategory = store.need_slug(&slug)?;
                in_use("category", &slug, row.archived_at)?;
                Some(slug)
            }
            HabitSource::ScreenApp => {
                let slug = picked("app")?;
                let row: ScreenApp = store.need_slug(&slug)?;
                in_use("app", &slug, row.archived_at)?;
                Some(slug)
            }
            _ if self.source_ref.is_some() => {
                return Err(Error::Invalid(format!(
                    "{} does not take a category or app",
                    spec.label
                )));
            }
            _ => None,
        };
        Ok(Self {
            check: HabitCheck::Data,
            source: Some(source),
            threshold: Some(threshold),
            value: Some(value),
            ..rule
        })
    }

    fn row(self, habit: i64, starts_on: Day, created_at: Instant) -> HabitRule {
        HabitRule {
            id: 0,
            habit_id: habit,
            starts_on,
            frequency: self.frequency,
            weekdays: self.weekdays.map(Json),
            times: self.times,
            check: self.check,
            source: self.source,
            source_ref: self.source_ref,
            threshold: self.threshold,
            value: self.value,
            created_at,
        }
    }
}

/// A stored version as the judge reads it. `read` gives a source's readings.
fn engine_rule(
    rule: &HabitRule,
    mut read: impl FnMut(HabitSource, &str) -> Result<Rc<judge::Readings>>,
) -> Result<judge::Rule> {
    Ok(judge::Rule {
        starts_on: rule.starts_on,
        period: match rule.frequency {
            Frequency::EveryDay | Frequency::SpecificDays => Period::Day,
            Frequency::TimesAWeek => Period::Week,
            Frequency::TimesAMonth => Period::Month,
        },
        weekdays: match rule.frequency {
            Frequency::SpecificDays => Some(
                rule.weekdays
                    .as_ref()
                    .map_or_else(Vec::new, |days| days.0.clone()),
            ),
            _ => None,
        },
        times: rule.times.unwrap_or(0),
        check: match (rule.check, rule.source, rule.threshold, rule.value) {
            (HabitCheck::Data, Some(source), Some(threshold), Some(limit)) => Some(judge::Check {
                source,
                threshold,
                limit,
                readings: read(source, rule.source_ref.as_deref().unwrap_or(""))?,
            }),
            _ => None,
        },
    })
}

/// Every version of a habit's rule, oldest first.
fn rules(store: &Store<'_>, habit: i64) -> Result<Vec<HabitRule>> {
    store.rows("WHERE habit_id = ? ORDER BY starts_on", [habit])
}

/// The version in force on `day`; before the first day, the first version.
fn rule_on(rules: &[HabitRule], day: Day) -> Result<&HabitRule> {
    let known = rules.iter().rev().find(|rule| rule.starts_on <= day);
    known
        .or(rules.first())
        .ok_or_else(|| Error::Status(500, "a habit has no rule".into()))
}

/// How a habit is checked today.
pub fn check_today(store: &Store<'_>, habit: i64) -> Result<HabitCheck> {
    Ok(rule_on(&rules(store, habit)?, store.today())?.check)
}

/// Starts a version today, replacing one made today, or replaces every version by one from the
/// habit's first day. An unchanged rule stores nothing.
fn change_rule(store: &Store<'_>, habit: &Habit, rule: RuleSpec, apply: Apply) -> Result<()> {
    let known = rules(store, habit.id)?;
    let starts_on = match apply {
        Apply::AllDays => habit.first_day,
        Apply::FromToday => store.today().max(habit.first_day),
    };
    let unchanged = RuleSpec::from(rule_on(&known, starts_on)?) == rule;
    if unchanged && (apply == Apply::FromToday || known.len() == 1) {
        return Ok(());
    }
    store.run(
        "DELETE FROM habit_rule WHERE habit_id = ? AND (? OR starts_on = ?)",
        params![habit.id, apply == Apply::AllDays, starts_on],
    )?;
    store.add(rule.row(habit.id, starts_on, store.now()))?;
    Ok(())
}

// --- Habits ----------------------------------------------------------------------------------

#[derive(Serialize)]
struct RuleOut {
    starts_on: Day,
    frequency: Frequency,
    check: HabitCheck,
    weekdays: Option<Vec<i64>>,
    times: Option<i64>,
    source: Option<HabitSource>,
    source_ref: Option<String>,
    source_ref_name: Option<String>,
    threshold: Option<Threshold>,
    value: Option<f64>,
}

/// A habit with the rule in force on one day.
#[derive(Serialize)]
pub struct HabitOut {
    id: i64,
    slug: String,
    name: String,
    time_of_day: TimeOfDay,
    first_day: Day,
    archived_at: Option<Instant>,
    flag: Option<HabitFlag>,
    rule: RuleOut,
}

impl HabitOut {
    fn on(store: &Store<'_>, habit: &Habit, rules: &[HabitRule], day: Day) -> Result<Self> {
        let rule = rule_on(rules, day)?;
        let source_ref_name = match (rule.source, rule.source_ref.as_deref()) {
            (Some(HabitSource::ScreenCategory), Some(slug)) => {
                store.by_slug::<ScreenCategory>(slug)?.map(|row| row.name)
            }
            (Some(HabitSource::ScreenApp), Some(slug)) => {
                store.by_slug::<ScreenApp>(slug)?.map(|row| row.name)
            }
            _ => None,
        };
        let spec = RuleSpec::from(rule);
        Ok(Self {
            id: habit.id,
            slug: habit.slug.clone(),
            name: habit.name.clone(),
            time_of_day: habit.time_of_day,
            first_day: habit.first_day,
            archived_at: habit.archived_at,
            flag: habit.flag,
            rule: RuleOut {
                starts_on: rule.starts_on,
                frequency: spec.frequency,
                check: spec.check,
                weekdays: spec.weekdays,
                times: spec.times,
                source: spec.source,
                source_ref: spec.source_ref,
                source_ref_name,
                threshold: spec.threshold,
                value: spec.value,
            },
        })
    }
}

/// Every habit by name, with or without the archived ones.
pub fn habits(store: &Store<'_>, archived: bool) -> Result<Vec<HabitOut>> {
    let habits: Vec<Habit> = store.rows(
        "WHERE ? OR archived_at IS NULL ORDER BY name, slug",
        [archived],
    )?;
    habits.iter().map(|habit| shown(store, habit)).collect()
}

fn span_view(store: &Store<'_>, span: Period, as_of: Option<Day>) -> Result<HabitsSpan> {
    let today = Today::on(store, as_of);
    let last = span.around(today.day).1;
    habits_span(store, &Habits::active(store, last, None)?, span, today)
}

fn shown(store: &Store<'_>, habit: &Habit) -> Result<HabitOut> {
    HabitOut::on(store, habit, &rules(store, habit.id)?, store.today())
}

pub struct NewHabit {
    pub name: String,
    /// Made from the name when empty.
    pub slug: Option<String>,
    pub time_of_day: TimeOfDay,
    /// Today when empty.
    pub first_day: Option<Day>,
    pub rule: RuleSpec,
}

pub fn add_habit(store: &Store<'_>, new: NewHabit) -> Result<Habit> {
    let name = clean(Some(&new.name)).ok_or_else(|| Error::invalid("a habit needs a name"))?;
    let slug = match &new.slug {
        Some(slug) => normalize_slug(slug)?,
        None => slug_from_name(&name)?,
    };
    store.free_slug::<Habit>(&slug)?;
    let rule = new.rule.checked(store)?;
    let first_day = new.first_day.unwrap_or_else(|| store.today());
    let habit = store.add(Habit {
        id: 0,
        slug,
        name,
        time_of_day: new.time_of_day,
        first_day,
        archived_at: None,
        flag: None,
        created_at: store.now(),
    })?;
    store.add(rule.row(habit.id, first_day, store.now()))?;
    Ok(habit)
}

/// Deletes a habit with its history and its place in challenges, which stay. A note that hung
/// on it is kept, unlinked.
fn delete_habit(store: &Store<'_>, id: i64) -> Result<()> {
    store.run("UPDATE note SET habit_id = NULL WHERE habit_id = ?", [id])?;
    for table in [
        "habit_rule",
        "habit_mark",
        "habit_note",
        "habit_freeze",
        "habit_support",
        "challenge_habit",
    ] {
        store.run(&format!("DELETE FROM {table} WHERE habit_id = ?"), [id])?;
    }
    store.delete::<Habit>(id)
}

/// A flag is only a note to you: no day, streak, or target reads it.
fn set_flag(store: &Store<'_>, slug: &str, flag: Option<HabitFlag>) -> Result<HabitOut> {
    let mut habit = habit(store, slug)?;
    habit.flag = flag;
    store.save(&habit)?;
    shown(store, &habit)
}

/// Brings an archived habit back. The days it was away are frozen, so it does not return with a
/// broken streak.
fn restore(store: &Store<'_>, mut habit: Habit) -> Result<Habit> {
    let Some(archived_at) = habit.archived_at.take() else {
        return Err(Error::Invalid(format!(
            "habit {} is not archived",
            quoted(&habit.slug)
        )));
    };
    let start_on = store.day_of(archived_at).max(habit.first_day);
    let end_on = store.today() - 1;
    if start_on <= end_on {
        store.add(HabitFreeze {
            id: 0,
            habit_id: Some(habit.id),
            start_on,
            end_on,
            reason: Some("Archived".into()),
            created_at: store.now(),
        })?;
    }
    store.save(&habit)?;
    Ok(habit)
}

// --- Days ------------------------------------------------------------------------------------

fn mark_on(store: &Store<'_>, habit: i64, day: Day) -> Result<Option<HabitMark>> {
    store.first("WHERE habit_id = ? AND day = ?", params![habit, day])
}

/// Whether you already marked the day done.
pub fn is_done(store: &Store<'_>, habit: i64, day: Day) -> Result<bool> {
    Ok(mark_on(store, habit, day)?.is_some_and(|mark| mark.result == MarkResult::Done))
}

fn started(habit: &Habit, day: Day) -> Result<()> {
    if day < habit.first_day {
        return Err(Error::Invalid(format!(
            "habit {} starts on {}",
            quoted(&habit.slug),
            habit.first_day
        )));
    }
    Ok(())
}

/// Answers a day. On a habit you tick, Not done takes the tick away; on a data habit either
/// answer is stored and wins over the data. Gives what is stored.
pub fn set_day(
    store: &Store<'_>,
    habit: &Habit,
    day: Day,
    result: MarkResult,
) -> Result<Option<MarkResult>> {
    if day > store.today() {
        return Err(Error::invalid("a future day cannot be answered yet"));
    }
    started(habit, day)?;
    let manual = rule_on(&rules(store, habit.id)?, day)?.check == HabitCheck::Manual;
    if manual && result == MarkResult::NotDone {
        clear_day(store, habit.id, day)?;
        return Ok(None);
    }
    match mark_on(store, habit.id, day)? {
        Some(mut mark) => {
            mark.result = result;
            mark.created_at = store.now();
            store.save(&mark)?;
        }
        None => {
            store.add(HabitMark {
                id: 0,
                habit_id: habit.id,
                day,
                result,
                created_at: store.now(),
            })?;
        }
    }
    Ok(Some(result))
}

/// Takes your answer for a day away. Nothing to take away is fine.
pub fn clear_day(store: &Store<'_>, habit: i64, day: Day) -> Result<()> {
    store.run(
        "DELETE FROM habit_mark WHERE habit_id = ? AND day = ?",
        params![habit, day],
    )?;
    Ok(())
}

#[derive(Serialize)]
struct NoteOut {
    day: Day,
    text: String,
    updated_at: Instant,
}

/// Writes the note of one day; blank text removes it.
fn set_note(store: &Store<'_>, habit: &Habit, day: Day, text: &str) -> Result<Option<NoteOut>> {
    if day > store.today() {
        return Err(Error::invalid(
            "a note can't be written for a day that hasn't come yet",
        ));
    }
    started(habit, day)?;
    let text = text.trim();
    if text.chars().count() > NOTE_MAX_LENGTH {
        return Err(Error::Invalid(format!(
            "a note is at most {NOTE_MAX_LENGTH} characters"
        )));
    }
    let known: Option<HabitNote> =
        store.first("WHERE habit_id = ? AND day = ?", params![habit.id, day])?;
    if text.is_empty() {
        if let Some(known) = known {
            store.delete::<HabitNote>(known.id)?;
        }
        return Ok(None);
    }
    let updated_at = store.now();
    let text = text.to_owned();
    match known {
        Some(known) => store.save(&HabitNote {
            text: text.clone(),
            updated_at,
            ..known
        })?,
        None => {
            store.add(HabitNote {
                id: 0,
                habit_id: habit.id,
                day,
                text: text.clone(),
                updated_at,
            })?;
        }
    }
    Ok(Some(NoteOut {
        day,
        text,
        updated_at,
    }))
}

// --- Freezes ---------------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Freeze {
    id: i64,
    /// Empty when it freezes every habit.
    habit: Option<String>,
    start_on: Day,
    end_on: Day,
    reason: Option<String>,
    created_at: Instant,
}

impl Freeze {
    fn of(row: HabitFreeze, habit: Option<String>) -> Self {
        Self {
            id: row.id,
            habit,
            start_on: row.start_on,
            end_on: row.end_on,
            reason: row.reason,
            created_at: row.created_at,
        }
    }
}

/// Every freeze, newest first; with a habit, its own and those for every habit.
pub fn freezes(store: &Store<'_>, slug: Option<&str>) -> Result<Vec<Freeze>> {
    let wanted = slug
        .filter(|slug| !slug.is_empty())
        .map(|slug| habit(store, slug))
        .transpose()?;
    let rows: Vec<HabitFreeze> = store.rows(
        "WHERE ?1 IS NULL OR habit_id IS NULL OR habit_id = ?1 ORDER BY start_on DESC, id DESC",
        [wanted.map(|habit| habit.id)],
    )?;
    let slugs: HashMap<i64, String> = store
        .query("SELECT id, slug FROM habit", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?
        .into_iter()
        .collect();
    Ok(rows
        .into_iter()
        .map(|row| {
            let slug = row.habit_id.and_then(|id| slugs.get(&id).cloned());
            Freeze::of(row, slug)
        })
        .collect())
}
