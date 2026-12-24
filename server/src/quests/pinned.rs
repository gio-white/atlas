//! The goals on Home: which ones, where each is on its road, how it moves, and what this week
//! holds for it.

use std::collections::BTreeMap;

use serde::Serialize;

use super::item::{Item, Key, Kind, Status};
use super::outline::{ItemView, Scheduled};
use super::tree::{Activity, Quests};
use crate::app::{Route, get, put};
use crate::base::*;
use crate::db::*;

/// How many goals fit on Home.
const PINNED: usize = 3;
/// How many weeks of finished sessions a goal shows.
const EFFORT_WEEKS: i32 = 6;

/// A forecast goes by the progress of this many days.
const FORECAST_DAYS: i32 = 42;
/// An item younger than this counts as this old, so one early task forecasts nothing wild.
const FORECAST_LEAST_DAYS: i32 = 7;
/// Further away than this says nothing useful.
const FORECAST_MOST_DAYS: f64 = 5.0 * 365.0;

pub fn routes() -> Vec<Route> {
    vec![
        get("/views/pinned-goals", |store, ask| {
            let as_of = ask.query("as_of")?;
            json(Quests::load(store)?.pinned_goals(as_of.unwrap_or_else(|| store.today())))
        }),
        put("/goals/pinned", |store, ask| {
            let goals: Vec<i64> = ask.body(|body| body.need("goal_ids"))?;
            pin(store, &goals)?;
            empty()
        }),
    ]
}

/// Pins these goals to Home, first one first, and unpins every other.
fn pin(store: &Store<'_>, goals: &[i64]) -> Result<()> {
    if goals.len() > PINNED {
        return Err(Error::Invalid(format!(
            "at most {PINNED} goals can be pinned"
        )));
    }
    if (1..goals.len()).any(|at| goals[..at].contains(&goals[at])) {
        return Err(Error::invalid("a goal can only be pinned once"));
    }
    for id in goals {
        let goal = super::find(store, Key(Kind::Goal, *id))?;
        if goal.archived() || goal.completed() {
            return Err(Error::Invalid(format!(
                "goal {id} is not active, so it cannot be pinned"
            )));
        }
    }
    store.run("UPDATE goal SET pin_rank = NULL", [])?;
    for (rank, id) in (1i64..).zip(goals) {
        store.run("UPDATE goal SET pin_rank = ? WHERE id = ?", [rank, *id])?;
    }
    Ok(())
}

/// The goals on Home, in your order, and every other active goal you could pin.
#[derive(Serialize)]
pub struct PinnedGoals {
    /// False while you have pinned none: the first active goals show instead.
    chosen: bool,
    pinned: Vec<PinnedGoal>,
    others: Vec<ItemView>,
    /// The ambitions the pinned goals feed.
    ambitions: Vec<ItemView>,
}

#[derive(Serialize)]
struct PinnedGoal {
    goal: ItemView,
    milestones: Vec<ItemView>,
    activity: Activity,
    /// What finishing its next task adds to its progress; None without one.
    next_adds: Option<f64>,
    /// This week's sessions for its tasks, cancelled ones left out, in time order.
    sessions: Vec<Scheduled>,
    /// Minutes of finished sessions in each of the last weeks, oldest first.
    weeks: Vec<WeekMinutes>,
    /// This week's minutes: finished, or still to answer or come.
    planned_minutes: f64,
    done_minutes: f64,
    /// Progress gained since Monday.
    gained: Option<f64>,
    started_on: Day,
    forecast: Option<Forecast>,
}

#[derive(Serialize)]
struct WeekMinutes {
    start: Day,
    minutes: f64,
}

#[derive(Debug, PartialEq, Serialize)]
struct Forecast {
    /// The day the item is finished if it keeps moving as it has.
    on: Day,
    /// Days after its own date (negative: before it); None without a date.
    days_late: Option<i32>,
}

/// When an item is done if it keeps gaining what it gained over the last `days` days. None when
/// it is full, gained nothing in that time, or would take years.
fn forecast(now: f64, then: f64, days: i32, today: Day, due: Option<Day>) -> Option<Forecast> {
    let gained = now - then;
    if now >= 1.0 || gained <= 0.0 {
        return None;
    }
    let days = f64::from(days.max(FORECAST_LEAST_DAYS));
    // Rounded first, so 20.000000001 days stay 20.
    let left = fixed((1.0 - now) / gained * days, 6).ceil();
    let on = today + left as i32;
    (left <= FORECAST_MOST_DAYS).then(|| Forecast {
        on,
        days_late: due.map(|due| on - due),
    })
}

impl Quests<'_> {
    /// The goals pinned to Home, or the first active ones while none is pinned.
    pub fn pinned_goals(&self, day: Day) -> PinnedGoals {
        let ambitions = self.in_order(Kind::Ambition, false).into_iter();
        let active: Vec<&Item> = ambitions
            .flat_map(|ambition| self.live(ambition.key))
            .chain(self.independent(false))
            .filter(|goal| goal.key.0 == Kind::Goal)
            .filter(|goal| goal.status == Status::Quest(QuestStatus::Active))
            .collect();
        let mut ranked = active.clone();
        ranked.retain(|goal| goal.pin_rank.is_some());
        ranked.sort_by_key(|goal| (goal.pin_rank, goal.key));
        let shown = if ranked.is_empty() { &active } else { &ranked };
        let shown = &shown[..shown.len().min(PINNED)];
        let mut above: Vec<Key> = Vec::new();
        for ambition in shown.iter().filter_map(|goal| goal.parent) {
            if !above.contains(&ambition) {
                above.push(ambition);
            }
        }
        let others = active
            .iter()
            .filter(|goal| shown.iter().all(|one| one.key != goal.key));
        PinnedGoals {
            chosen: !ranked.is_empty(),
            pinned: shown.iter().map(|goal| self.pinned(goal, day)).collect(),
            others: others.map(|goal| self.item(goal)).collect(),
            ambitions: above
                .iter()
                .map(|key| self.item(&self.items[key]))
                .collect(),
        }
    }

    fn pinned(&self, goal: &Item, day: Day) -> PinnedGoal {
        let monday_of = |day: Day| Period::Week.around(day).0;
        let monday = monday_of(day);
        let mut effort: BTreeMap<Day, f64> = (0..EFFORT_WEEKS)
            .map(|back| (monday - 7 * back, 0.0))
            .collect();
        let mut this_week = Vec::new();
        for task in self.tasks_under(goal) {
            for session in self.sessions(task.key.1) {
                let week = monday_of(self.store.day_of(session.start_at));
                if session.status == BlockStatus::Completed
                    && let Some(minutes) = effort.get_mut(&week)
                {
                    *minutes += session.minutes();
                }
                if week == monday && session.status != BlockStatus::Cancelled {
                    this_week.push(session);
                }
            }
        }
        this_week.sort_by_key(|session| (session.start_at, session.id));

        // Every figure is as the day ended, so an earlier day never counts what came after it.
        let reached = self.progress_before(goal, day + 1);
        let on = |day| self.progress_before(goal, day).unwrap_or(0.0);
        let started_on = self.store.day_of(goal.created_at);
        let since = started_on.max(day - FORECAST_DAYS);
        let next = self.next_action(goal);
        let adds = next.and_then(|task| {
            let mut above = self.above(task).into_iter();
            above.find(|step| step.item.kind == Kind::Goal)
        });
        let milestones = self.live(goal.key);
        let milestones = milestones.filter(|item| item.key.0 == Kind::Milestone);
        let held = this_week.iter().filter(|session| session.holds_time());
        PinnedGoal {
            milestones: milestones.map(|item| self.item(item)).collect(),
            activity: self.activity(goal),
            next_adds: adds.map(|step| step.adds),
            planned_minutes: sum(held.map(|session| session.minutes())),
            done_minutes: effort[&monday],
            gained: reached.map(|reached| reached - on(monday)),
            started_on,
            forecast: reached
                .filter(|_| !goal.completed())
                .and_then(|reached| forecast(reached, on(since), day - since, day, goal.due_on)),
            sessions: this_week
                .into_iter()
                .map(|session| self.scheduled(session, false))
                .collect(),
            weeks: effort
                .into_iter()
                .map(|(start, minutes)| WeekMinutes { start, minutes })
                .collect(),
            goal: self.item(goal),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn forecasts() {
        let today = Day::parse("2026-12-24").unwrap();
        let due = Some(today + 10);
        // Half in 20 days: the other half takes 20 more.
        let found = forecast(0.5, 0.0, 20, today, due).unwrap();
        assert_eq!((found.on, found.days_late), (today + 20, Some(10)));
        // A day old counts as a week.
        assert_eq!(forecast(0.5, 0.0, 1, today, None).unwrap().on, today + 7);
        assert_eq!(forecast(0.5, 0.5, 20, today, due), None);
        assert_eq!(forecast(1.0, 0.0, 20, today, due), None);
        assert_eq!(forecast(0.01, 0.0, 42, today, due), None);
    }
}
