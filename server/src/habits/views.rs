//! Habit results for the screens: one day, one week or month, one habit, and Habits kept.
//! Everything is worked out on read; `as_of` is "today".

use std::collections::HashMap;

use serde::Serialize;

use super::judge::{DayResult, DayStatus, Facts, Run, Span, Target, Today};
use super::readings::Feeds;
use super::{Freeze, HabitOut, engine_rule, freezes, habit};
use crate::base::*;
use crate::db::*;

const HISTORY_WEEKS: i32 = 12;
/// The longest a habit's page can ask for: 13 weeks, for its heatmap.
const RECENT_DAYS_MAX: i64 = 91;
const TREND_WEEKS: usize = 8;
const TREND_MONTHS: usize = 6;

/// A habit with everything its results are worked out from.
struct Tracked {
    habit: Habit,
    versions: Vec<HabitRule>,
    rules: Vec<super::judge::Rule>,
    marks: HashMap<Day, MarkResult>,
    freezes: Vec<(Day, Day)>,
}

impl Tracked {
    fn facts(&self, today: Today) -> Facts<'_> {
        Facts {
            first_day: self.habit.first_day,
            rules: &self.rules,
            marks: &self.marks,
            freezes: &self.freezes,
            today,
        }
    }
}

/// Some habits, read once; every figure of one answer comes from the same reading.
pub struct Habits {
    tracked: Vec<Tracked>,
}

impl Habits {
    /// The habits in use, Morning first, for judging days up to `last`. With `since`, only what
    /// the periods that end on or after it need: a week then costs the same after years of use.
    pub fn active(store: &Store<'_>, last: Day, since: Option<Day>) -> Result<Self> {
        Self::of(store, Self::in_use(store)?, last, since)
    }

    /// The habits in use as they are listed: Morning first, then by name.
    pub fn in_use(store: &Store<'_>) -> Result<Vec<Habit>> {
        let mut habits: Vec<Habit> = store.rows("WHERE archived_at IS NULL", [])?;
        habits.sort_by(|a, b| {
            let key = |habit: &Habit| (habit.time_of_day, habit.name.clone(), habit.slug.clone());
            key(a).cmp(&key(b))
        });
        Ok(habits)
    }

    pub fn of(
        store: &Store<'_>,
        habits: Vec<Habit>,
        last: Day,
        since: Option<Day>,
    ) -> Result<Self> {
        // The first day of any period that holds `since`.
        let reach = since.map(|day| Period::Week.around(day).0.min(Period::Month.around(day).0));
        let reach = reach.unwrap_or(Day(i32::MIN));
        let mut versions: HashMap<i64, Vec<HabitRule>> = HashMap::new();
        for rule in store.rows::<HabitRule>("ORDER BY starts_on", [])? {
            versions.entry(rule.habit_id).or_default().push(rule);
        }
        let mut marks: HashMap<i64, HashMap<Day, MarkResult>> = HashMap::new();
        store.query(
            "SELECT habit_id, day, result FROM habit_mark WHERE day >= ?",
            [reach.max(Day::parse("0001-01-01").unwrap_or(reach))],
            |row| {
                let of_habit = marks.entry(row.get(0)?).or_default();
                of_habit.insert(row.get(1)?, row.get(2)?);
                Ok(())
            },
        )?;
        let frozen: Vec<HabitFreeze> = store.rows("ORDER BY id", [])?;
        let reads_data = |habit: &&Habit| {
            let rules = versions.get(&habit.id);
            rules.is_some_and(|rules| rules.iter().any(|rule| rule.check == HabitCheck::Data))
        };
        let first = habits.iter().filter(reads_data).map(|h| h.first_day).min();
        let feeds = Feeds::new(store, first.unwrap_or(last).max(reach), last);
        let mut read = HashMap::new();
        let mut tracked = Vec::with_capacity(habits.len());
        for habit in habits {
            let versions = versions.remove(&habit.id).unwrap_or_default();
            if versions.is_empty() {
                return Err(Error::Status(
                    500,
                    format!("habit {} has no rule", quoted(&habit.slug)),
                ));
            }
            let rules: Result<Vec<_>> = versions
                .iter()
                .map(|rule| {
                    engine_rule(rule, |source, reference| {
                        let key = (source, reference.to_owned());
                        if let Some(known) = read.get(&key) {
                            return Ok(std::rc::Rc::clone(known));
                        }
                        let found = feeds.read(source, reference)?;
                        read.insert(key, std::rc::Rc::clone(&found));
                        Ok(found)
                    })
                })
                .collect();
            tracked.push(Tracked {
                rules: rules?,
                versions,
                marks: marks.remove(&habit.id).unwrap_or_default(),
                freezes: frozen
                    .iter()
                    .filter(|freeze| freeze.habit_id.is_none_or(|id| id == habit.id))
                    .map(|freeze| (freeze.start_on, freeze.end_on))
                    .collect(),
                habit,
            });
        }
        Ok(Self { tracked })
    }

    /// Each habit's periods up to `last`, judged on `today`.
    fn runs(
        &self,
        today: Today,
        last: Day,
        since: Option<Day>,
    ) -> impl Iterator<Item = (&Tracked, Run<'_>)> {
        self.tracked
            .iter()
            .map(move |tracked| (tracked, Run::new(tracked.facts(today), last, since)))
    }

    /// Each habit with what its days are judged from, for the life areas.
    pub fn facts(&self, today: Today) -> impl Iterator<Item = (&Habit, Facts<'_>)> {
        self.tracked
            .iter()
            .map(move |tracked| (&tracked.habit, tracked.facts(today)))
    }

    /// Each habit with its run, for challenges.
    pub fn each(&self, today: Today, last: Day) -> impl Iterator<Item = (&Habit, Run<'_>)> {
        self.runs(today, last, None)
            .map(|(tracked, run)| (&tracked.habit, run))
    }

    /// Each habit's part of Habits kept from `start` to `today`, which is judged as today: the
    /// same days a week earlier compare like for like.
    pub fn kept_by_habit(&self, start: Day, today: Today) -> Vec<(&Habit, Kept)> {
        self.runs(today, today.day, Some(start))
            .map(|(tracked, run)| (&tracked.habit, Kept::of(run.kept(start, today.day))))
            .collect()
    }

    /// How many of each day's scheduled habits were done, from `start` to `today`.
    pub fn done_by_day(&self, start: Day, today: Today) -> Vec<DayCount> {
        let runs: Vec<Run<'_>> = self
            .runs(today, start - 1, Some(start))
            .map(|(_, run)| run)
            .collect();
        start.to(today.day).map(|day| count(&runs, day)).collect()
    }

    /// The habits scheduled on `day`, frozen ones too, with their results.
    pub fn on(&self, day: Day, today: Today) -> Vec<(&Habit, DayResult)> {
        self.runs(today, day - 1, Some(day))
            .map(|(tracked, run)| (&tracked.habit, run.day(day)))
            .filter(|(_, result)| result.status != DayStatus::NotScheduled)
            .collect()
    }
}

// --- Figures ---------------------------------------------------------------------------------

#[derive(Clone, Copy, Serialize)]
pub struct Kept {
    pub done: i64,
    pub target: i64,
    pub share: Option<f64>,
}

impl Kept {
    fn of((done, target): (i64, i64)) -> Self {
        Self {
            done,
            target,
            share: (target > 0).then(|| done as f64 / target as f64),
        }
    }

    pub fn total(parts: impl IntoIterator<Item = Self>) -> Self {
        let add = |(done, target), part: Self| (done + part.done, target + part.target);
        Self::of(parts.into_iter().fold((0, 0), add))
    }
}

/// Habits kept in one week or month, up to today for the one under way.
#[derive(Clone, Copy, Serialize)]
struct SpanKept {
    start: Day,
    end: Day,
    #[serde(flatten)]
    kept: Kept,
}

/// How many of a day's scheduled, unfrozen habits are done.
#[derive(Clone, Copy, Serialize)]
pub struct DayCount {
    pub day: Day,
    pub done: i64,
    pub total: i64,
}

fn count(runs: &[Run<'_>], day: Day) -> DayCount {
    let (mut done, mut total) = (0, 0);
    for result in runs.iter().map(|run| run.day(day)) {
        done += i64::from(result.status == DayStatus::Done);
        total += i64::from(result.counts());
    }
    DayCount { day, done, total }
}

#[derive(Clone, Copy, Serialize)]
struct Streak {
    count: i64,
    /// Days, weeks, or months, from the rule in force today.
    period: Period,
}

impl Streak {
    fn of(run: &Run<'_>) -> Self {
        Self {
            count: run.streak(),
            period: run.facts.rule_on(run.facts.today.day).period,
        }
    }
}

/// "2 of 4 this week", for a weekly or monthly habit.
#[derive(Serialize)]
struct Progress {
    period: Period,
    done: i64,
    target: i64,
}

fn progress(run: &Run<'_>, day: Day) -> Option<Progress> {
    run.progress(day).map(|span| Progress {
        period: span.period,
        done: span.done,
        target: span.target,
    })
}

// --- A day -----------------------------------------------------------------------------------

#[derive(Serialize)]
struct DayRow {
    habit: HabitOut,
    result: DayResult,
    streak: Streak,
    progress: Option<Progress>,
}

/// The habits scheduled on one day, and the week around it.
#[derive(Serialize)]
pub struct HabitsDay {
    day: Day,
    done: i64,
    total: i64,
    week: Vec<DayCount>,
    rows: Vec<DayRow>,
}

/// `habits` are the ones in use, read up to the end of the week.
pub fn habits_day(store: &Store<'_>, habits: &Habits, today: Today) -> Result<HabitsDay> {
    let day = today.day;
    let (monday, sunday) = Period::Week.around(day);
    let mut rows = Vec::new();
    let mut runs = Vec::new();
    for (tracked, run) in habits.runs(today, sunday, None) {
        let result = run.day(day);
        if result.status != DayStatus::NotScheduled {
            rows.push(DayRow {
                habit: HabitOut::on(store, &tracked.habit, &tracked.versions, day)?,
                result,
                streak: Streak::of(&run),
                progress: progress(&run, day),
            });
        }
        runs.push(run);
    }
    let DayCount { done, total, .. } = count(&runs, day);
    Ok(HabitsDay {
        day,
        done,
        total,
        week: monday.to(sunday).map(|day| count(&runs, day)).collect(),
        rows,
    })
}

// --- A week or month -------------------------------------------------------------------------

#[derive(Serialize)]
struct SpanRow {
    habit: HabitOut,
    days: Vec<DayResult>,
    streak: Streak,
    progress: Option<Progress>,
    /// None when the week or month asks nothing of the habit.
    target: Option<Target>,
    best_streak: i64,
    kept: Kept,
    kept_previous: Kept,
    kept_last_4_weeks: Kept,
    trend: Vec<SpanKept>,
}

/// The Habits page for one Monday to Sunday week or one calendar month.
#[derive(Serialize)]
pub struct HabitsSpan {
    span: Period,
    as_of: Day,
    start: Day,
    end: Day,
    rows: Vec<SpanRow>,
    /// Habits kept from the first day to today.
    kept: Kept,
    /// The same days of the week or month before, judged on their last day.
    kept_previous: Kept,
    kept_last_4_weeks: Kept,
    days: Vec<DayCount>,
    /// The last 8 weeks or 6 months, oldest first; the last is this one.
    trend: Vec<SpanKept>,
}

/// `habits` are the ones in use, read up to the end of the week or month.
pub fn habits_span(
    store: &Store<'_>,
    habits: &Habits,
    span: Period,
    today: Today,
) -> Result<HabitsSpan> {
    let (first, last) = span.around(today.day);
    let (before_first, before_last) = span.around(first - 1);
    let same_day = (before_first + (today.day - first)).min(before_last);
    let count_back = match span {
        Period::Month => TREND_MONTHS,
        _ => TREND_WEEKS,
    };
    let mut spans = vec![(first, last)];
    while spans.len() < count_back {
        spans.push(span.around(spans[spans.len() - 1].0 - 1));
    }
    spans.reverse();

    let before = habits.kept_by_habit(before_first, Today::on(store, Some(same_day)));
    let mut rows = Vec::new();
    let mut runs = Vec::new();
    for ((tracked, run), (_, kept_previous)) in habits.runs(today, last, None).zip(before) {
        let trend = spans.iter().map(|(start, end)| SpanKept {
            start: *start,
            end: *end,
            kept: Kept::of(run.kept(*start, (*end).min(today.day))),
        });
        rows.push(SpanRow {
            habit: HabitOut::on(store, &tracked.habit, &tracked.versions, today.day)?,
            days: first.to(last).map(|day| run.day(day)).collect(),
            streak: Streak::of(&run),
            progress: progress(&run, today.day),
            target: run.facts.target(&run.spans, first, last),
            best_streak: run.best_streak(),
            kept: Kept::of(run.kept(first, today.day)),
            kept_previous,
            kept_last_4_weeks: Kept::of(run.kept_last_4_weeks()),
            trend: trend.collect(),
        });
        runs.push(run);
    }
    Ok(HabitsSpan {
        span,
        as_of: today.day,
        start: first,
        end: last,
        kept: Kept::total(rows.iter().map(|row| row.kept)),
        kept_previous: Kept::total(rows.iter().map(|row| row.kept_previous)),
        kept_last_4_weeks: Kept::total(rows.iter().map(|row| row.kept_last_4_weeks)),
        days: first.to(last).map(|day| count(&runs, day)).collect(),
        trend: spans
            .iter()
            .enumerate()
            .map(|(at, (start, end))| SpanKept {
                start: *start,
                end: *end,
                kept: Kept::total(rows.iter().map(|row| row.trend[at].kept)),
            })
            .collect(),
        rows,
    })
}

// --- One habit -------------------------------------------------------------------------------

#[derive(Serialize)]
struct NoteOut {
    day: Day,
    text: String,
    updated_at: Instant,
}

/// One habit's page.
#[derive(Serialize)]
pub struct HabitDetail {
    habit: HabitOut,
    as_of: Day,
    current_streak: Streak,
    best_streak: i64,
    kept_last_4_weeks: Kept,
    /// The last 12 weeks: a period per day for a daily habit, per week or month otherwise.
    history: Vec<Span>,
    /// The last days, newest first.
    recent: Vec<DayResult>,
    /// Its own and those for every habit.
    freezes: Vec<Freeze>,
    notes: Vec<NoteOut>,
}

pub fn habit_detail(
    store: &Store<'_>,
    slug: &str,
    as_of: Option<Day>,
    days: i64,
) -> Result<HabitDetail> {
    if !(1..=RECENT_DAYS_MAX).contains(&days) {
        return Err(Error::Invalid(format!(
            "days must be between 1 and {RECENT_DAYS_MAX}"
        )));
    }
    let habit = habit(store, slug)?;
    let today = Today::on(store, as_of);
    let oldest = today.day - (days as i32 - 1);
    let since = Period::Week.around(today.day).0 - 7 * (HISTORY_WEEKS - 1);
    let habits = Habits::of(store, vec![habit], today.day, None)?;
    let Some((tracked, run)) = habits.runs(today, today.day, None).next() else {
        return Err(Error::no_slug(Habit::NAME, slug));
    };
    let habit = &tracked.habit;
    let notes = store.query(
        "SELECT day, text, updated_at FROM habit_note
         WHERE habit_id = ? AND day BETWEEN ? AND ? ORDER BY day",
        rusqlite::params![habit.id, oldest, today.day],
        |row| {
            Ok(NoteOut {
                day: row.get(0)?,
                text: row.get(1)?,
                updated_at: row.get(2)?,
            })
        },
    )?;
    Ok(HabitDetail {
        habit: HabitOut::on(store, habit, &tracked.versions, today.day)?,
        as_of: today.day,
        current_streak: Streak::of(&run),
        best_streak: run.best_streak(),
        kept_last_4_weeks: Kept::of(run.kept_last_4_weeks()),
        history: run
            .spans
            .iter()
            .filter(|span| span.end >= since)
            .copied()
            .collect(),
        recent: oldest
            .max(habit.first_day)
            .to(today.day)
            .rev()
            .map(|day| run.day(day))
            .collect(),
        freezes: freezes(store, Some(&habit.slug))?,
        notes,
    })
}
