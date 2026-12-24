//! What each day and week hold: This week, the calendar's days, and one day in full. Every
//! number follows the rule of the section it comes from. docs/domain/life.md

use std::collections::HashMap;

use rusqlite::params;
use serde::Serialize;

use crate::app::{Route, get};
use crate::base::*;
use crate::db::*;
use crate::habits::{DayStatus, Habits, Kept as HabitsKept, Today};
use crate::library::finished_by_day;
use crate::quests::{Kept, Session, sessions_on};
use crate::screen::{daily_bars, period_figures, spells};
use crate::sleep::{nights, sleep_view};

/// The longest span one request may ask for: a leap year.
const DAYS_MAX: i32 = 366;

pub fn routes() -> Vec<Route> {
    vec![
        get("/views/this-week", |store, ask| {
            json(this_week(store, Today::on(store, ask.query("as_of")?))?)
        }),
        get("/views/week-so-far", |store, ask| {
            let today = Today::on(store, ask.query("as_of")?);
            let monday = Period::Week.around(today.day).0;
            let habits = Habits::active(store, today.day, Some(monday))?;
            json(week_numbers(store, &habits, today)?.so_far())
        }),
        get("/views/days", |store, ask| {
            let (start, end): (Day, Day) = (ask.query_need("start")?, ask.query_need("end")?);
            if end < start {
                return Err(Error::invalid("end must be on or after start"));
            }
            if end - start + 1 > DAYS_MAX {
                return Err(Error::Invalid(format!("a span is at most {DAYS_MAX} days")));
            }
            json(calendar_days(store, start, end)?)
        }),
        get("/views/days/{day}", |store, ask| {
            json(day_detail(store, ask.part("day")?)?)
        }),
    ]
}

// --- Days ------------------------------------------------------------------------------------

/// One day in numbers.
#[derive(Serialize)]
struct DayNumbers {
    day: Day,
    sessions_kept: usize,
    sessions_total: usize,
    habits_done: i64,
    habits_total: i64,
    /// The night you woke up from that day; None when it was not recorded.
    sleep_minutes: Option<f64>,
    screen_good: f64,
    screen_neutral: f64,
    screen_bad: f64,
    titles_finished: i64,
}

/// A day on the calendar. One still to come holds only its planned sessions.
#[derive(Serialize)]
struct CalendarDay {
    #[serde(flatten)]
    numbers: DayNumbers,
    sessions_planned: usize,
    /// The length of the sessions marked done.
    session_minutes: f64,
    tasks_completed: usize,
}

/// The moment a day is judged at: now, or the end of a day gone by, when later answers did not
/// exist yet.
fn moment(store: &Store<'_>, today: Today) -> Instant {
    store.now().min(store.span(today.day, today.day).1)
}

/// Each day from `start` to `end`, with `today` as the last one judged.
fn day_numbers(
    store: &Store<'_>,
    habits: &Habits,
    start: Day,
    end: Day,
    today: Today,
) -> Result<Vec<DayNumbers>> {
    let now = moment(store, today);
    let judged = Today::on(store, Some(end.min(today.day)));
    let sessions = sessions_on(store, start, end)?;
    let sessions: Vec<_> = sessions
        .iter()
        .map(|row| (store.day_of(row.start_at), row))
        .collect();
    let finished = finished_by_day(store, start, end)?;
    let (mut asleep, mut screen, mut done) = (HashMap::new(), HashMap::new(), HashMap::new());
    if start <= judged.day {
        let nights = nights(store, start, judged.day)?.into_iter();
        asleep.extend(nights.map(|(day, night)| (day, night.asleep_minutes)));
        let bars = daily_bars(&spells(store, start, judged.day)?, start, judged.day);
        screen.extend(bars.into_iter().map(|bar| (bar.date, bar)));
        let counts = habits.done_by_day(start, judged).into_iter();
        done.extend(counts.map(|count| (count.day, count)));
    }
    let numbers = start.to(end).map(|day| {
        let that_day = sessions.iter().filter(|(on, _)| *on == day);
        let kept = Kept::of(that_day.map(|(_, session)| *session), now);
        let screen = screen.get(&day);
        let habits = done.get(&day);
        DayNumbers {
            day,
            sessions_kept: kept.kept,
            sessions_total: kept.total,
            habits_done: habits.map_or(0, |count| count.done),
            habits_total: habits.map_or(0, |count| count.total),
            sleep_minutes: asleep.get(&day).copied(),
            screen_good: screen.map_or(0.0, |bar| bar.useful),
            screen_neutral: screen.map_or(0.0, |bar| bar.neutral),
            screen_bad: screen.map_or(0.0, |bar| bar.waste),
            titles_finished: finished.get(&day).copied().unwrap_or(0),
        }
    });
    Ok(numbers.collect())
}

fn calendar_days(store: &Store<'_>, start: Day, end: Day) -> Result<Vec<CalendarDay>> {
    let today = Today::on(store, None);
    let habits = Habits::active(store, end.min(today.day), Some(start))?;
    let sessions = sessions_on(store, start, end)?;
    let tasks = completed(store, "task", start, end)?;
    let numbers = day_numbers(store, &habits, start, end, today)?.into_iter();
    let days = numbers.map(|numbers| {
        let day = numbers.day;
        let that_day = || {
            sessions
                .iter()
                .filter(move |row| store.day_of(row.start_at) == day)
        };
        let done = that_day().filter(|row| row.status == BlockStatus::Completed);
        CalendarDay {
            sessions_planned: that_day().filter(|row| row.is_ahead(store.now())).count(),
            session_minutes: sum(done.map(TimeBlock::minutes)),
            tasks_completed: tasks
                .iter()
                .filter(|(_, at)| store.day_of(*at) == day)
                .count(),
            numbers,
        }
    });
    Ok(days.collect())
}

/// The titles of what was completed on these days, with when, oldest first. `table` is `task`
/// or `milestone`.
fn completed(
    store: &Store<'_>,
    table: &str,
    first: Day,
    last: Day,
) -> Result<Vec<(String, Instant)>> {
    let (start, end) = store.span(first, last);
    let sql = format!(
        "SELECT title, completed_at FROM {table} WHERE status = 'COMPLETED'
         AND completed_at >= ? AND completed_at < ? ORDER BY completed_at, id"
    );
    store.query(&sql, [start, end], |row| Ok((row.get(0)?, row.get(1)?)))
}

#[derive(Serialize)]
struct DayHabit {
    slug: String,
    name: String,
    status: DayStatus,
}

#[derive(Serialize)]
struct DaySession {
    block: Session,
    /// Of the task it is for.
    title: String,
}

#[derive(Serialize)]
struct DayTitle {
    slug: String,
    name: String,
}

/// One day in full: its numbers and the names behind them.
#[derive(Serialize)]
struct DayDetail {
    figures: CalendarDay,
    /// Minutes from local midnight; a bedtime before it is negative.
    bed_offset: Option<f64>,
    wake_offset: Option<f64>,
    /// The day's scheduled habits, Morning first; none after today.
    habits: Vec<DayHabit>,
    /// In time order, cancelled ones left out.
    sessions: Vec<DaySession>,
    tasks_completed: Vec<String>,
    /// Open tasks due that day.
    tasks_due: Vec<String>,
    milestones_completed: Vec<String>,
    titles_finished: Vec<DayTitle>,
}

fn day_detail(store: &Store<'_>, day: Day) -> Result<DayDetail> {
    let today = Today::on(store, None);
    let past = day <= today.day;
    let figures = calendar_days(store, day, day)?.remove(0);
    let night = match past {
        true => nights(store, day, day)?.remove(&day),
        false => None,
    };
    let habits = Habits::active(store, day, Some(day))?;
    let habits = match past {
        true => habits.on(day, today),
        false => vec![],
    };
    let mut sessions = Vec::new();
    for row in sessions_on(store, day, day)? {
        if row.status != BlockStatus::Cancelled {
            sessions.push(DaySession {
                title: store.need::<Task>(row.task_id)?.title,
                block: Session::new(row, store.now(), false),
            });
        }
    }
    let names = |rows: Vec<(String, Instant)>| rows.into_iter().map(|(title, _)| title).collect();
    Ok(DayDetail {
        figures,
        bed_offset: night.as_ref().map(|night| night.bed_offset),
        wake_offset: night.as_ref().map(|night| night.wake_offset),
        habits: habits
            .into_iter()
            .map(|(habit, result)| DayHabit {
                slug: habit.slug.clone(),
                name: habit.name.clone(),
                status: result.status,
            })
            .collect(),
        sessions,
        tasks_completed: names(completed(store, "task", day, day)?),
        tasks_due: store.query(
            "SELECT title FROM task WHERE due_on = ? AND status <> 'COMPLETED'
             AND archived_at IS NULL ORDER BY position, id",
            [day],
            |row| row.get(0),
        )?,
        milestones_completed: names(completed(store, "milestone", day, day)?),
        titles_finished: store.query(
            "SELECT slug, name FROM library_title WHERE status = 'DONE' AND finished_on = ?
             ORDER BY name",
            [day],
            |row| {
                Ok(DayTitle {
                    slug: row.get(0)?,
                    name: row.get(1)?,
                })
            },
        )?,
    })
}

// --- Weeks -----------------------------------------------------------------------------------

/// One window, from a Monday to `as_of`.
#[derive(Serialize)]
pub struct WeekNumbers {
    as_of: Day,
    week_start: Day,
    sessions_kept: usize,
    sessions_total: usize,
    tasks_completed: usize,
    milestones_completed: usize,
    habits_kept: i64,
    habits_judged: i64,
    habits_kept_share: Option<f64>,
    sleep_average_minutes: Option<f64>,
    sleep_average_bedtime: Option<f64>,
    sleep_average_wake: Option<f64>,
    sleep_nights: usize,
    sleep_missing_nights: usize,
    screen_total: Option<f64>,
    screen_daily_average: Option<f64>,
    screen_score: Option<i64>,
    screen_good: Option<f64>,
    screen_neutral: Option<f64>,
    screen_bad: Option<f64>,
    titles_finished: i64,
}

/// The four of them Home shows.
#[derive(Serialize)]
pub struct WeekSoFar {
    as_of: Day,
    week_start: Day,
    sessions_kept: usize,
    sessions_total: usize,
    habits_kept: i64,
    habits_judged: i64,
    habits_kept_share: Option<f64>,
    sleep_average_minutes: Option<f64>,
    sleep_nights: usize,
    screen_score: Option<i64>,
}

impl WeekNumbers {
    pub fn so_far(self) -> WeekSoFar {
        WeekSoFar {
            as_of: self.as_of,
            week_start: self.week_start,
            sessions_kept: self.sessions_kept,
            sessions_total: self.sessions_total,
            habits_kept: self.habits_kept,
            habits_judged: self.habits_judged,
            habits_kept_share: self.habits_kept_share,
            sleep_average_minutes: self.sleep_average_minutes,
            sleep_nights: self.sleep_nights,
            screen_score: self.screen_score,
        }
    }
}

pub fn week_numbers(store: &Store<'_>, habits: &Habits, today: Today) -> Result<WeekNumbers> {
    let as_of = today.day;
    let monday = Period::Week.around(as_of).0;
    let sessions = sessions_on(store, monday, as_of)?;
    let sessions = Kept::of(&sessions, moment(store, today));
    let habits = habits.kept_by_habit(monday, today).into_iter();
    let habits = HabitsKept::total(habits.map(|(_, kept)| kept));
    let days = as_of - monday + 1;
    let sleep = sleep_view(store, as_of, days)?;
    let screen = period_figures(store, as_of, Period::Week)?;
    Ok(WeekNumbers {
        as_of,
        week_start: monday,
        sessions_kept: sessions.kept,
        sessions_total: sessions.total,
        tasks_completed: completed(store, "task", monday, as_of)?.len(),
        milestones_completed: completed(store, "milestone", monday, as_of)?.len(),
        habits_kept: habits.done,
        habits_judged: habits.target,
        habits_kept_share: habits.share,
        sleep_average_minutes: sleep.average_asleep,
        sleep_average_bedtime: sleep.average_bed_offset,
        sleep_average_wake: sleep.average_wake_offset,
        sleep_nights: sleep.nights_logged,
        sleep_missing_nights: days as usize - sleep.nights_logged,
        screen_total: screen.total,
        screen_daily_average: screen.daily_average,
        screen_score: screen.score,
        screen_good: screen.judgments.useful,
        screen_neutral: screen.judgments.neutral,
        screen_bad: screen.judgments.waste,
        titles_finished: finished_by_day(store, monday, as_of)?.values().sum(),
    })
}

/// A habit's part of Habits kept. The rows add up to the week's.
#[derive(Serialize)]
struct WeekHabit {
    slug: String,
    name: String,
    done: i64,
    target: i64,
}

/// The week up to `as_of`, against the same weekdays of the week before: a week under way is
/// compared like for like.
#[derive(Serialize)]
struct ThisWeek {
    as_of: Day,
    week_start: Day,
    week_end: Day,
    complete: bool,
    current: WeekNumbers,
    previous: WeekNumbers,
    habits: Vec<WeekHabit>,
    days: Vec<DayNumbers>,
}

fn this_week(store: &Store<'_>, today: Today) -> Result<ThisWeek> {
    let as_of = today.day;
    let (monday, sunday) = Period::Week.around(as_of);
    let habits = Habits::active(store, as_of, Some(monday - 7))?;
    let week_ago = Today::on(store, Some(as_of - 7));
    let by_habit = habits.kept_by_habit(monday, today).into_iter();
    Ok(ThisWeek {
        as_of,
        week_start: monday,
        week_end: sunday,
        complete: as_of >= sunday,
        current: week_numbers(store, &habits, today)?,
        previous: week_numbers(store, &habits, week_ago)?,
        habits: by_habit
            .map(|(habit, kept)| WeekHabit {
                slug: habit.slug.clone(),
                name: habit.name.clone(),
                done: kept.done,
                target: kept.target,
            })
            .collect(),
        days: day_numbers(store, &habits, monday, as_of, today)?,
    })
}
