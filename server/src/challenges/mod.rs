//! Challenges: habits and running totals counted over a fixed window of days, up to a tier.
//! Joined from the catalog or your own. Progress, pace, tier, and state are worked out on read;
//! habit freezes do not apply. docs/domain/challenges.md

mod catalog;

use std::collections::HashMap;

use rusqlite::params;
use serde::Serialize;

use self::catalog::{AUTHOR, CATALOG};
use crate::app::{Route, delete, get, patch, post};
use crate::base::*;
use crate::db::*;
use crate::habits::{Habits, NewHabit, Pace, RuleSpec, Today, add_habit, habit};
use crate::quests::{Item, ItemRef, Key, Kind, Quests};
use crate::trackers::{NewMetric, create_metric};

const BADGES: [&str; 10] = [
    "flame", "sunrise", "moon", "book", "run", "mountain", "bolt", "leaf", "target", "star",
];
/// Rounding guard when an average of fractions meets a whole-number threshold.
const EPSILON: f64 = 1e-9;

names! {
    /// The ladder, lowest first. A challenge uses the first ones, with its own thresholds.
    Tier {
        Bronze = "bronze", Silver = "silver", Gold = "gold",
        Platinum = "platinum", Diamond = "diamond",
    }
    State {
        Running = "running",
        /// The last day is over and a habit still waits for that day's data.
        Waiting = "waiting",
        Upcoming = "upcoming",
        Finished = "finished",
        Abandoned = "abandoned",
    }
}

pub fn routes() -> Vec<Route> {
    vec![
        get("/challenge-catalog", |store, ask| {
            json(catalog_view(store, ask.query("as_of")?)?)
        }),
        post("/challenge-catalog/{key}/join", |store, ask| {
            let join = ask.body(|body| {
                Ok(Join {
                    starts_on: body.get("starts_on")?,
                    reward: body.get("reward")?,
                    use_habits: body.or("use_habits", Named::default())?.0,
                    session_items: body.or("session_items", Named::default())?.0,
                })
            })?;
            let key: String = ask.part("key")?;
            let row = join.start(store, &key)?;
            created(view(store, row, Today::on(store, None))?)
        }),
        get("/views/challenges", |store, ask| {
            let today = Today::on(store, ask.query("as_of")?);
            settle(store)?;
            json(challenges_view(store, today)?)
        }),
        post("/challenges", |store, ask| {
            let new = ask.body(|body| {
                Ok(New {
                    title: body.need("title")?,
                    description: body.get("description")?,
                    reward: body.get("reward")?,
                    badge: body.or("badge", "star".to_owned())?,
                    difficulty: body.or("difficulty", Difficulty::Normal)?,
                    tiers: body.need("tiers")?,
                    starts_on: body.need("starts_on")?,
                    ends_on: body.need("ends_on")?,
                    habits: body.or("habits", vec![])?,
                    new_habits: body.or("new_habits", vec![])?,
                    totals: body.or("totals", vec![])?,
                })
            })?;
            created(view(store, new.start(store)?, Today::on(store, None))?)
        }),
        get("/challenges/{id}", |store, ask| {
            let today = Today::on(store, ask.query("as_of")?);
            json(view(store, find(store, ask.id()?)?, today)?)
        }),
        patch("/challenges/{id}", |store, ask| {
            let change = ask.body(|body| {
                Ok(Change {
                    title: body.sent("title")?,
                    description: body.sent("description")?,
                    reward: body.sent("reward")?,
                    badge: body.sent("badge")?,
                    difficulty: body.sent("difficulty")?,
                    tiers: body.sent("tiers")?,
                    starts_on: body.sent("starts_on")?,
                    ends_on: body.sent("ends_on")?,
                })
            })?;
            let row = change.apply(store, find(store, ask.id()?)?)?;
            json(view(store, row, Today::on(store, None))?)
        }),
        post("/challenges/{id}/abandon", |store, ask| {
            let mut row = find(store, ask.id()?)?;
            if row.abandoned_at.is_some() {
                return Err(Error::conflict("this challenge is already abandoned"));
            }
            if row.starts_on > store.today() {
                return Err(Error::conflict(
                    "this challenge has not started; delete it instead",
                ));
            }
            if row.ends_on < store.today() {
                return Err(Error::conflict("this challenge is over"));
            }
            row.abandoned_at = Some(store.now());
            row.updated_at = store.now();
            store.save(&row)?;
            settle(store)?;
            json(view(store, find(store, row.id)?, Today::on(store, None))?)
        }),
        // Its habits stay, with their history.
        delete("/challenges/{id}", |store, ask| {
            let id = find(store, ask.id()?)?.id;
            store.run("DELETE FROM challenge_habit WHERE challenge_id = ?", [id])?;
            store.run("DELETE FROM challenge_total WHERE challenge_id = ?", [id])?;
            store.delete::<Challenge>(id)?;
            empty()
        }),
    ]
}

fn find(store: &Store<'_>, id: i64) -> Result<Challenge> {
    store.need(id)
}

// --- Starting one ----------------------------------------------------------------------------

/// A JSON object read as names and values.
struct Named<T>(HashMap<String, T>);

impl<T> Default for Named<T> {
    fn default() -> Self {
        Self(HashMap::new())
    }
}

impl<T: Field> Field for Named<T> {
    fn read(value: &Value) -> Result<Self, Issue> {
        let Value::Object(map) = value else {
            return Err(Issue::new(
                "dict_type",
                "Input should be a valid dictionary",
            ));
        };
        let read = |(name, value): (&String, &Value)| match T::read(value) {
            Ok(value) => Ok((name.clone(), value)),
            Err(issue) => Err(issue.inside(name.clone())),
        };
        Ok(Self(map.iter().map(read).collect::<Result<_, _>>()?))
    }
}

impl Field for Key {
    fn read(value: &Value) -> Result<Self, Issue> {
        let mut body = Fields::of(value)?;
        let key = Self(body.need("kind")?, body.need("id")?);
        body.done()?;
        Ok(key)
    }
}

/// Joining a challenge from the catalog.
struct Join {
    /// Today when empty.
    starts_on: Option<Day>,
    reward: Option<String>,
    /// The entry's habit → the slug of yours that counts instead of a new one.
    use_habits: HashMap<String, String>,
    /// The entry's session total → the quest item whose sessions count.
    session_items: HashMap<String, Key>,
}

impl Join {
    fn start(self, store: &Store<'_>, key: &str) -> Result<Challenge> {
        let entry = CATALOG.iter().find(|entry| entry.key == key);
        let entry = entry.ok_or_else(|| Error::no_slug("challenge template", key))?;
        let unknown = |what: &str, name: &String| {
            Error::Invalid(format!(
                "challenge {} has no {what} {}",
                quoted(key),
                quoted(name)
            ))
        };
        let known = |name: &&String| entry.habits.iter().any(|habit| habit.key == **name);
        if let Some(name) = self.use_habits.keys().find(|name| !known(name)) {
            return Err(unknown("habit", name));
        }
        let known = |name: &&String| entry.totals.iter().any(|total| total.key == **name);
        if let Some(name) = self.session_items.keys().find(|name| !known(name)) {
            return Err(unknown("total", name));
        }
        let starts_on = self.starts_on.unwrap_or_else(|| store.today());
        let mut habits = Vec::new();
        for asked in &entry.habits {
            habits.push(match self.use_habits.get(asked.key) {
                Some(slug) => (habit_in_use(store, slug)?, false),
                None => {
                    let rule = asked.rule.clone();
                    let made = make_habit(store, asked.name, asked.time_of_day, rule, starts_on)?;
                    (made, true)
                }
            });
        }
        let mut totals = Vec::new();
        for asked in &entry.totals {
            let item = self.session_items.get(asked.key).copied();
            let metric = asked.metric.as_ref();
            totals.push(Total {
                label: asked.label.to_owned(),
                target: asked.target,
                counts: match metric {
                    Some(metric) => Counts::Metric(metric_for(store, metric)?.id),
                    None => Counts::Sessions(check_item(store, item)?),
                },
            });
        }
        let mut row = new_row(store, starts_on, starts_on + (entry.days - 1));
        row.template = Some(entry.key.to_owned());
        row.title = entry.title.to_owned();
        row.description = Some(entry.description.to_owned());
        row.badge = entry.badge.to_owned();
        row.difficulty = entry.difficulty;
        row.tiers = Json(entry.tiers.to_vec());
        row.reward = clean(self.reward.as_deref());
        save(store, row, &habits, totals)
    }
}

/// A challenge you make yourself.
struct New {
    title: String,
    description: Option<String>,
    reward: Option<String>,
    badge: String,
    difficulty: Difficulty,
    tiers: Vec<i64>,
    starts_on: Day,
    ends_on: Day,
    /// Slugs of habits you have.
    habits: Vec<String>,
    /// Made for the challenge, and archived when it ends.
    new_habits: Vec<AskedHabit>,
    totals: Vec<AskedTotal>,
}

#[derive(Clone)]
struct AskedHabit {
    name: String,
    time_of_day: TimeOfDay,
    rule: RuleSpec,
}

impl Field for AskedHabit {
    fn read(value: &Value) -> Result<Self, Issue> {
        let mut body = Fields::of(value)?;
        let asked = Self {
            name: body.need("name")?,
            time_of_day: body.or("time_of_day", TimeOfDay::Anytime)?,
            rule: body.need("rule")?,
        };
        body.done()?;
        Ok(asked)
    }
}

#[derive(Clone)]
struct AskedTotal {
    kind: TotalKind,
    label: String,
    target: f64,
    /// The metric's slug, for a metric's sum.
    metric: Option<String>,
    /// The quest item whose sessions count, for session time; none counts every session.
    item: Option<Key>,
}

impl Field for AskedTotal {
    fn read(value: &Value) -> Result<Self, Issue> {
        let mut body = Fields::of(value)?;
        let asked = Self {
            kind: body.need("kind")?,
            label: body.need("label")?,
            target: body.need("target")?,
            metric: body.get("metric")?,
            item: body.get("item")?,
        };
        body.done()?;
        Ok(asked)
    }
}

/// A running total, checked.
struct Total {
    label: String,
    target: f64,
    counts: Counts,
}

enum Counts {
    Metric(i64),
    Sessions(Option<Key>),
}

impl AskedTotal {
    fn checked(self, store: &Store<'_>) -> Result<Total> {
        let label = clean(Some(&self.label));
        if label.is_none() {
            return Err(Error::invalid("a running total needs a label"));
        }
        if self.target <= 0.0 {
            return Err(Error::invalid("a running total's target is above 0"));
        }
        let counts = match (self.kind, self.metric, self.item) {
            (TotalKind::MetricSum, Some(slug), None) => {
                let metric: Option<Metric> = store.by_slug(&normalize_slug(&slug)?)?;
                let metric = metric.ok_or_else(|| Error::no_slug("metric", &slug))?;
                check_adds_up(&metric)?;
                Counts::Metric(metric.id)
            }
            (TotalKind::MetricSum, _, _) => {
                return Err(Error::invalid(
                    "a metric total names a metric and no quest item",
                ));
            }
            (TotalKind::SessionMinutes, None, item) => Counts::Sessions(check_item(store, item)?),
            _ => return Err(Error::invalid("a session total names no metric")),
        };
        Ok(Total {
            label: self.label,
            target: self.target,
            counts,
        })
    }
}

impl New {
    fn start(self, store: &Store<'_>) -> Result<Challenge> {
        let mut row = new_row(store, self.starts_on, self.ends_on);
        row.title = needed_title(Some(self.title))?;
        check_window(&row)?;
        check_tiers(&self.tiers)?;
        check_badge(&self.badge)?;
        if self.habits.is_empty() && self.new_habits.is_empty() && self.totals.is_empty() {
            return Err(Error::invalid(
                "a challenge needs at least one habit or running total",
            ));
        }
        for (at, slug) in self.habits.iter().enumerate() {
            if self.habits[..at].contains(slug) {
                return Err(Error::invalid("a habit is counted once per challenge"));
            }
        }
        row.description = clean(self.description.as_deref());
        row.reward = clean(self.reward.as_deref());
        row.badge = self.badge;
        row.difficulty = self.difficulty;
        row.tiers = Json(self.tiers);
        let mut habits = Vec::new();
        for slug in &self.habits {
            habits.push((habit_in_use(store, slug)?, false));
        }
        for new in self.new_habits {
            let made = make_habit(store, &new.name, new.time_of_day, new.rule, self.starts_on)?;
            habits.push((made, true));
        }
        let totals: Result<Vec<_>> = self
            .totals
            .into_iter()
            .map(|total| total.checked(store))
            .collect();
        save(store, row, &habits, totals?)
    }
}

fn new_row(store: &Store<'_>, starts_on: Day, ends_on: Day) -> Challenge {
    Challenge {
        id: 0,
        template: None,
        title: String::new(),
        description: None,
        badge: String::new(),
        difficulty: Difficulty::Normal,
        tiers: Json(vec![]),
        reward: None,
        starts_on,
        ends_on,
        abandoned_at: None,
        settled_at: None,
        created_at: store.now(),
        updated_at: store.now(),
    }
}

fn save(
    store: &Store<'_>,
    row: Challenge,
    habits: &[(Habit, bool)],
    totals: Vec<Total>,
) -> Result<Challenge> {
    let row = store.add(row)?;
    for (position, (habit, made)) in habits.iter().enumerate() {
        store.add(ChallengeHabit {
            id: 0,
            challenge_id: row.id,
            habit_id: habit.id,
            made_for_challenge: *made,
            position: position as i64,
            created_at: store.now(),
        })?;
    }
    for (position, total) in totals.into_iter().enumerate() {
        let (metric_id, item) = match total.counts {
            Counts::Metric(id) => (Some(id), None),
            Counts::Sessions(item) => (None, item),
        };
        let points = |kind| item.filter(|key| key.0 == kind).map(|key| key.1);
        store.add(ChallengeTotal {
            id: 0,
            challenge_id: row.id,
            kind: match metric_id {
                Some(_) => TotalKind::MetricSum,
                None => TotalKind::SessionMinutes,
            },
            label: total.label,
            target: total.target,
            metric_id,
            ambition_id: points(Kind::Ambition),
            goal_id: points(Kind::Goal),
            milestone_id: points(Kind::Milestone),
            side_quest_id: points(Kind::SideQuest),
            chapter_id: points(Kind::Chapter),
            task_id: points(Kind::Task),
            position: position as i64,
            created_at: store.now(),
        })?;
    }
    Ok(row)
}

fn habit_in_use(store: &Store<'_>, slug: &str) -> Result<Habit> {
    let habit = habit(store, slug)?;
    if habit.archived_at.is_some() {
        return Err(Error::Invalid(format!(
            "habit {} is archived; restore it first",
            quoted(&habit.slug)
        )));
    }
    Ok(habit)
}

/// A habit made for a challenge: it starts with it, and takes the first free slug.
fn make_habit(
    store: &Store<'_>,
    name: &str,
    time_of_day: TimeOfDay,
    rule: RuleSpec,
    first_day: Day,
) -> Result<Habit> {
    let slug = match clean(Some(name)) {
        None => None,
        Some(name) => {
            let base = slug_from_name(&name)?;
            let mut slug = base.clone();
            let mut number = 2;
            while store.by_slug::<Habit>(&slug)?.is_some() {
                slug = format!("{base}-{number}");
                number += 1;
            }
            Some(slug)
        }
    };
    let new = NewHabit {
        name: name.to_owned(),
        slug,
        time_of_day,
        first_day: Some(first_day),
        rule,
    };
    add_habit(store, new)
}

fn check_item(store: &Store<'_>, item: Option<Key>) -> Result<Option<Key>> {
    match item {
        Some(key) if Item::find(store, key)?.is_none() => Err(key.missing()),
        _ => Ok(item),
    }
}

fn metric_for(store: &Store<'_>, asked: &catalog::EntryMetric) -> Result<Metric> {
    if let Some(metric) = store.by_slug::<Metric>(asked.slug)? {
        check_adds_up(&metric)?;
        return Ok(metric);
    }
    create_metric(
        store,
        NewMetric {
            slug: Some(asked.slug.to_owned()),
            name: Some(asked.name.to_owned()),
            value_type: asked.value_type,
            unit: Some(asked.unit.to_owned()),
            aggregation: Aggregation::Sum,
            direction: Direction::HigherIsBetter,
            origin: MetricOrigin::Manual,
        },
    )
}

fn check_adds_up(metric: &Metric) -> Result<()> {
    use ValueType::*;
    let name = quoted(&metric.slug);
    if !matches!(metric.value_type, Bool | Count | Quantity | Duration) {
        return Err(Error::Invalid(format!(
            "metric {name} holds values that cannot be added up"
        )));
    }
    if metric.archived_at.is_some() {
        return Err(Error::Invalid(format!(
            "metric {name} is archived; restore it first"
        )));
    }
    Ok(())
}

fn needed_title(title: Option<String>) -> Result<String> {
    clean(title.as_deref()).ok_or_else(|| Error::invalid("a challenge needs a title"))
}

fn check_window(row: &Challenge) -> Result<()> {
    match row.ends_on < row.starts_on {
        true => Err(Error::invalid(
            "a challenge ends on or after the day it starts",
        )),
        false => Ok(()),
    }
}

fn check_tiers(tiers: &[i64]) -> Result<()> {
    let most = Tier::ALL.len();
    if tiers.is_empty() || tiers.len() > most {
        return Err(Error::Invalid(format!(
            "a challenge needs 1 to {most} tiers"
        )));
    }
    if tiers.iter().any(|tier| !(1..=100).contains(tier)) {
        return Err(Error::invalid(
            "each tier is a whole percentage from 1 to 100",
        ));
    }
    if tiers.windows(2).any(|pair| pair[1] <= pair[0]) {
        return Err(Error::invalid(
            "tiers go up: each threshold is higher than the one before",
        ));
    }
    Ok(())
}

fn check_badge(badge: &str) -> Result<()> {
    match BADGES.contains(&badge) {
        true => Ok(()),
        false => Err(Error::Invalid(format!(
            "badge is one of: {}",
            BADGES.join(", ")
        ))),
    }
}

// --- Changing and settling -------------------------------------------------------------------

/// `Some(None)` is a field sent empty. Only the first three can change once it has started.
struct Change {
    title: Option<Option<String>>,
    description: Option<Option<String>>,
    reward: Option<Option<String>>,
    badge: Option<Option<String>>,
    difficulty: Option<Option<Difficulty>>,
    tiers: Option<Option<Vec<i64>>>,
    starts_on: Option<Option<Day>>,
    ends_on: Option<Option<Day>>,
}

impl Change {
    fn apply(self, store: &Store<'_>, mut row: Challenge) -> Result<Challenge> {
        let authors = self.tiers.is_some()
            || self.badge.is_some()
            || self.difficulty.is_some()
            || self.ends_on.is_some();
        if (authors || self.starts_on.is_some()) && is_locked(store, &row) {
            return Err(Error::conflict(
                "this challenge has started; only its title, description, and reward can change",
            ));
        }
        if row.template.is_some() && authors {
            return Err(Error::conflict(
                "a challenge from the catalog keeps its author's tiers, badge, difficulty, and \
                 length; change its start instead",
            ));
        }
        if let Some(title) = self.title {
            row.title = needed_title(title)?;
        }
        if let Some(description) = self.description {
            row.description = clean(description.as_deref());
        }
        if let Some(reward) = self.reward {
            row.reward = clean(reward.as_deref());
        }
        if let Some(day) = self.starts_on {
            let day = day.ok_or_else(|| Error::invalid("starts_on is a date"))?;
            if row.template.is_some() {
                row.ends_on = row.ends_on + (day - row.starts_on);
            }
            row.starts_on = day;
            // Habits made for it start with it.
            store.run(
                "UPDATE habit SET first_day = ? WHERE id IN (SELECT habit_id FROM challenge_habit
                 WHERE challenge_id = ? AND made_for_challenge)",
                params![day, row.id],
            )?;
        }
        if let Some(day) = self.ends_on {
            row.ends_on = day.ok_or_else(|| Error::invalid("ends_on is a date"))?;
        }
        check_window(&row)?;
        if let Some(tiers) = self.tiers {
            let tiers = tiers.ok_or_else(|| Error::invalid("tiers is a list of percentages"))?;
            check_tiers(&tiers)?;
            row.tiers = Json(tiers);
        }
        if let Some(badge) = self.badge {
            row.badge = badge.unwrap_or_default();
            check_badge(&row.badge)?;
        }
        if let Some(difficulty) = self.difficulty {
            row.difficulty = difficulty.ok_or_else(|| Error::invalid("pick a difficulty"))?;
        }
        row.updated_at = store.now();
        store.save(&row)?;
        Ok(row)
    }
}

/// Started or abandoned: only its title, description, and reward can change.
fn is_locked(store: &Store<'_>, row: &Challenge) -> bool {
    row.starts_on <= store.today() || row.abandoned_at.is_some()
}

/// Archives the habits made for challenges that ended or were abandoned, once per challenge, so
/// a habit you bring back afterwards stays. One that another open challenge counts is left.
pub fn settle(store: &Store<'_>) -> Result<()> {
    let due: Vec<Challenge> = store.rows(
        "WHERE settled_at IS NULL AND (abandoned_at IS NOT NULL OR ends_on < ?)",
        [store.today()],
    )?;
    for mut row in due {
        store.run(
            "UPDATE habit SET archived_at = ?1 WHERE archived_at IS NULL
             AND id IN (SELECT habit_id FROM challenge_habit
                        WHERE challenge_id = ?2 AND made_for_challenge)
             AND id NOT IN (SELECT habit_id FROM challenge_habit AS other
                            JOIN challenge ON challenge.id = other.challenge_id
                            WHERE challenge.id <> ?2 AND abandoned_at IS NULL AND ends_on >= ?3)",
            params![store.now(), row.id, store.today()],
        )?;
        row.settled_at = Some(store.now());
        store.save(&row)?;
    }
    Ok(())
}

// --- Reading ---------------------------------------------------------------------------------

#[derive(Serialize)]
struct TierView {
    tier: Tier,
    threshold: i64,
}

fn tier_views(tiers: &[i64]) -> Vec<TierView> {
    let tiers = Tier::ALL.iter().zip(tiers);
    tiers
        .map(|(tier, threshold)| TierView {
            tier: *tier,
            threshold: *threshold,
        })
        .collect()
}

/// One habit or total: how much is done, the target, and what a steady pace would have by now.
#[derive(Clone, Copy, Serialize)]
struct Part {
    done: f64,
    target: f64,
    expected: f64,
    /// None when it asks for nothing.
    completion: Option<f64>,
}

impl Part {
    fn new(done: f64, target: f64, expected: f64) -> Self {
        Self {
            done,
            target,
            expected,
            completion: share(done, target),
        }
    }
}

fn share(done: f64, target: f64) -> Option<f64> {
    (target > 0.0).then(|| (done / target).min(1.0))
}

#[derive(Serialize)]
struct HabitPart {
    slug: String,
    name: String,
    archived: bool,
    made_for_challenge: bool,
    #[serde(flatten)]
    part: Part,
}

#[derive(Serialize)]
struct TotalPart {
    id: i64,
    kind: TotalKind,
    label: String,
    value: f64,
    target: f64,
    expected: f64,
    completion: Option<f64>,
    /// `min` for session time, else the metric's.
    unit: Option<String>,
    metric: Option<String>,
    item: Option<ItemRef>,
}

#[derive(Serialize)]
struct ChallengeView {
    id: i64,
    template: Option<String>,
    author: Option<&'static str>,
    title: String,
    description: Option<String>,
    badge: String,
    difficulty: Difficulty,
    tiers: Vec<TierView>,
    reward: Option<String>,
    starts_on: Day,
    ends_on: Day,
    days: i32,
    /// Which day of it today is, 0 before it starts.
    day: i32,
    days_left: i32,
    state: State,
    completion: Option<f64>,
    expected: Option<f64>,
    pace: Option<Pace>,
    /// Finished: the one earned. Running: the highest reached so far.
    tier: Option<Tier>,
    next_tier: Option<TierView>,
    habits: Vec<HabitPart>,
    totals: Vec<TotalPart>,
    locked: bool,
    abandoned_at: Option<Instant>,
    created_at: Instant,
}

#[derive(Serialize)]
pub struct ChallengesView {
    as_of: Day,
    challenges: Vec<ChallengeView>,
}

/// Every challenge: under way first, then upcoming (the nearest first), then over (the newest
/// first).
pub fn challenges_view(store: &Store<'_>, today: Today) -> Result<ChallengesView> {
    let rows: Vec<Challenge> = store.rows("", [])?;
    let views: Result<Vec<_>> = rows
        .into_iter()
        .map(|row| view(store, row, today))
        .collect();
    let mut challenges = views?;
    challenges.sort_by_key(|view| {
        let day = match view.state {
            State::Upcoming => view.starts_on.0,
            _ => -view.ends_on.0,
        };
        (view.state.min(State::Finished), day, view.id)
    });
    Ok(ChallengesView {
        as_of: today.day,
        challenges,
    })
}

fn view(store: &Store<'_>, row: Challenge, today: Today) -> Result<ChallengeView> {
    let links: Vec<ChallengeHabit> =
        store.rows("WHERE challenge_id = ? ORDER BY position, id", [row.id])?;
    let habits: Result<Vec<Habit>> = links.iter().map(|link| store.need(link.habit_id)).collect();
    let habits = Habits::of(store, habits?, row.ends_on, Some(row.starts_on))?;
    let mut waiting = false;
    let mut parts = Vec::new();
    let mut habit_parts = Vec::new();
    for link in &links {
        let mut runs = habits.each(today, row.ends_on);
        let Some((habit, run)) = runs.find(|(habit, _)| habit.id == link.habit_id) else {
            continue;
        };
        let counted = run.challenge_part(row.starts_on, row.ends_on);
        waiting |= counted.waiting;
        let part = Part::new(
            counted.done as f64,
            counted.target as f64,
            counted.expected as f64,
        );
        parts.push(part);
        habit_parts.push(HabitPart {
            slug: habit.slug.clone(),
            name: habit.name.clone(),
            archived: habit.archived_at.is_some(),
            made_for_challenge: link.made_for_challenge,
            part,
        });
    }

    let days = row.ends_on - row.starts_on + 1;
    let gone = (today.day - row.starts_on).clamp(0, days);
    let totals: Vec<ChallengeTotal> =
        store.rows("WHERE challenge_id = ? ORDER BY position, id", [row.id])?;
    let mut total_parts = Vec::new();
    for total in totals {
        let expected = total.target * f64::from(gone) / f64::from(days);
        let window = (row.starts_on, row.ends_on.min(today.day));
        let shown = total_part(store, total, window, expected)?;
        parts.push(Part::new(shown.value, shown.target, expected));
        total_parts.push(shown);
    }

    // The average of the parts; one that asks for nothing is left out.
    let done: Vec<f64> = parts.iter().filter_map(|part| part.completion).collect();
    let steady = parts
        .iter()
        .filter_map(|part| share(part.expected, part.target));
    let completion = mean(&done);
    let expected = mean(&steady.collect::<Vec<_>>());
    let state = if row.abandoned_at.is_some() {
        State::Abandoned
    } else if today.day < row.starts_on {
        State::Upcoming
    } else if today.day <= row.ends_on {
        State::Running
    } else if waiting {
        State::Waiting
    } else {
        State::Finished
    };
    let running = state == State::Running;
    let reached = |tier: &i64| completion.is_some_and(|d| d * 100.0 + EPSILON >= *tier as f64);
    let tiers = tier_views(&row.tiers.0);
    let count = row.tiers.0.iter().filter(|tier| reached(tier)).count();
    Ok(ChallengeView {
        id: row.id,
        author: row.template.is_some().then_some(AUTHOR),
        days,
        day: (today.day - row.starts_on + 1).clamp(0, days),
        days_left: match today.day >= row.starts_on {
            true => (row.ends_on - today.day + 1).max(0),
            false => 0,
        },
        state,
        completion,
        expected: expected.filter(|_| running),
        pace: completion
            .zip(expected)
            .filter(|_| running)
            .map(|(done, expected)| {
                if done + EPSILON >= 1.0 {
                    Pace::Kept
                } else if done + EPSILON >= expected {
                    Pace::OnTrack
                } else {
                    Pace::Behind
                }
            }),
        tier: tiers[..count]
            .last()
            .filter(|_| state != State::Abandoned)
            .map(|reached| reached.tier),
        next_tier: tier_views(&row.tiers.0)
            .into_iter()
            .nth(count)
            .filter(|_| running || state == State::Upcoming),
        tiers,
        habits: habit_parts,
        totals: total_parts,
        locked: is_locked(store, &row),
        template: row.template,
        title: row.title,
        description: row.description,
        badge: row.badge,
        difficulty: row.difficulty,
        reward: row.reward,
        starts_on: row.starts_on,
        ends_on: row.ends_on,
        abandoned_at: row.abandoned_at,
        created_at: row.created_at,
    })
}

fn total_part(
    store: &Store<'_>,
    total: ChallengeTotal,
    (first, last): (Day, Day),
    expected: f64,
) -> Result<TotalPart> {
    let item = [
        (Kind::Ambition, total.ambition_id),
        (Kind::Goal, total.goal_id),
        (Kind::Milestone, total.milestone_id),
        (Kind::SideQuest, total.side_quest_id),
        (Kind::Chapter, total.chapter_id),
        (Kind::Task, total.task_id),
    ];
    let item = item.into_iter().find_map(|(kind, id)| Some(Key(kind, id?)));
    let mut shown = TotalPart {
        id: total.id,
        kind: total.kind,
        label: total.label,
        value: 0.0,
        target: total.target,
        expected,
        completion: None,
        unit: Some("min".to_owned()),
        metric: None,
        item: None,
    };
    if let Some(id) = total.metric_id {
        let metric: Metric = store.need(id)?;
        let entries: Vec<Entry> = store.rows(
            "WHERE metric_id = ? AND occurred_on >= ? AND occurred_on <= ?",
            params![id, first, last],
        )?;
        let yes = |entry: &Entry| f64::from(u8::from(entry.value_bool == Some(true)));
        let values = entries
            .iter()
            .map(|entry| entry.value_num.unwrap_or_else(|| yes(entry)));
        shown.value = values.fold(0.0, |total, value| total + value);
        shown.unit = metric.unit;
        shown.metric = Some(metric.slug);
    } else {
        // Minutes of sessions done that start in the window, on tasks at or under the item.
        let under = match item {
            None => None,
            Some(key) => {
                let quests = Quests::load(store)?;
                shown.item = Some(quests.need(key)?.into());
                Some(quests.at_or_under(key))
            }
        };
        if first <= last {
            let (start, end) = store.span(first, last);
            let done: Vec<TimeBlock> = store.rows(
                "WHERE status = ? AND start_at >= ? AND start_at < ?",
                params![BlockStatus::Completed, start, end],
            )?;
            let counts = |task| {
                under
                    .as_ref()
                    .is_none_or(|k| k.contains(&Key(Kind::Task, task)))
            };
            let done = done.iter().filter(|session| counts(session.task_id));
            shown.value = sum(done.map(TimeBlock::minutes));
        }
    }
    shown.completion = share(shown.value, shown.target);
    Ok(shown)
}

#[derive(Serialize)]
struct EntryView {
    key: &'static str,
    title: &'static str,
    description: &'static str,
    author: &'static str,
    badge: &'static str,
    difficulty: Difficulty,
    days: i32,
    tiers: Vec<TierView>,
    habits: Vec<EntryHabitView>,
    totals: Vec<EntryTotalView>,
    /// Your upcoming or running challenge from this entry.
    joined: Option<i64>,
}

#[derive(Serialize)]
struct EntryHabitView {
    key: &'static str,
    name: &'static str,
    time_of_day: TimeOfDay,
    #[serde(flatten)]
    rule: RuleSpec,
}

#[derive(Serialize)]
struct EntryTotalView {
    key: &'static str,
    kind: TotalKind,
    label: &'static str,
    target: f64,
    metric: Option<&'static str>,
    unit: &'static str,
}

fn catalog_view(store: &Store<'_>, as_of: Option<Day>) -> Result<Vec<EntryView>> {
    let open: Vec<Challenge> = store.rows(
        "WHERE template IS NOT NULL AND abandoned_at IS NULL AND ends_on >= ? ORDER BY id",
        [as_of.unwrap_or_else(|| store.today())],
    )?;
    let views = CATALOG.iter().map(|entry| EntryView {
        key: entry.key,
        title: entry.title,
        description: entry.description,
        author: AUTHOR,
        badge: entry.badge,
        difficulty: entry.difficulty,
        days: entry.days,
        tiers: tier_views(entry.tiers),
        habits: entry
            .habits
            .iter()
            .map(|habit| EntryHabitView {
                key: habit.key,
                name: habit.name,
                time_of_day: habit.time_of_day,
                rule: habit.rule.clone(),
            })
            .collect(),
        totals: entry
            .totals
            .iter()
            .map(|total| EntryTotalView {
                key: total.key,
                kind: match total.metric {
                    Some(_) => TotalKind::MetricSum,
                    None => TotalKind::SessionMinutes,
                },
                label: total.label,
                target: total.target,
                metric: total.metric.as_ref().map(|metric| metric.slug),
                unit: total.metric.as_ref().map_or("min", |metric| metric.unit),
            })
            .collect(),
        joined: open
            .iter()
            .rfind(|row| row.template.as_deref() == Some(entry.key))
            .map(|row| row.id),
    });
    Ok(views.collect())
}
