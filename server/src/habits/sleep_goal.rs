//! How long a night should be: what your "time asleep, at least" habit asks for. Home, Sleep,
//! Energy, and Balance all read it here, so they never disagree.

use std::collections::{BTreeMap, BTreeSet};

use super::Habits;
use crate::base::*;
use crate::db::*;

/// Minutes asleep while you have no such habit.
pub const USUAL_SLEEP_GOAL: f64 = 420.0;

/// Minutes asleep to reach, from each day it changed on.
#[derive(Default)]
pub struct SleepGoal(BTreeMap<Day, f64>);

impl SleepGoal {
    pub fn on(&self, day: Day) -> f64 {
        let known = self.0.range(..=day).next_back();
        known.map_or(USUAL_SLEEP_GOAL, |(_, minutes)| *minutes)
    }

    /// Each goal with its first day, the oldest first.
    pub fn since(&self) -> impl Iterator<Item = (Day, f64)> {
        let before = (Day(i32::MIN), USUAL_SLEEP_GOAL);
        std::iter::once(before).chain(self.0.iter().map(|(day, minutes)| (*day, *minutes)))
    }
}

impl<const N: usize> From<[(Day, f64); N]> for SleepGoal {
    fn from(goals: [(Day, f64); N]) -> Self {
        Self(goals.into())
    }
}

/// Your sleep goal on every day. With several such habits, the first as the Habits page lists
/// them decides.
pub fn sleep_goal(store: &Store<'_>) -> Result<SleepGoal> {
    let order: Vec<i64> = Habits::in_use(store)?
        .iter()
        .map(|habit| habit.id)
        .collect();
    let rules: Vec<HabitRule> = store.rows("ORDER BY starts_on", [])?;
    let changes: BTreeSet<Day> = rules
        .iter()
        .filter(|rule| asks_for_sleep(rule) && order.contains(&rule.habit_id))
        .flat_map(|rule| {
            let own = rules.iter().filter(|other| other.habit_id == rule.habit_id);
            own.map(|other| other.starts_on)
        })
        .collect();
    let goal_on = |day: Day| {
        order.iter().find_map(|habit| {
            let mut known = rules.iter().filter(|rule| rule.habit_id == *habit);
            let rule = known.rfind(|rule| rule.starts_on <= day)?;
            asks_for_sleep(rule).then_some(rule.value)?
        })
    };
    let goals = changes
        .into_iter()
        .map(|day| (day, goal_on(day).unwrap_or(USUAL_SLEEP_GOAL)));
    Ok(SleepGoal(goals.collect()))
}

fn asks_for_sleep(rule: &HabitRule) -> bool {
    rule.source == Some(HabitSource::TimeAsleep)
        && rule.threshold == Some(Threshold::AtLeast)
        && rule.value.is_some_and(|minutes| minutes > 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_goal_holds_from_its_first_day_until_the_next() {
        let goal = SleepGoal::from([(Day(100), 480.0), (Day(200), 450.0)]);
        let on = |day| goal.on(Day(day));
        assert_eq!(
            [on(99), on(100), on(199), on(200)],
            [420.0, 480.0, 480.0, 450.0]
        );
        assert_eq!(
            goal.since().map(|(_, minutes)| minutes).collect::<Vec<_>>(),
            [420.0, 480.0, 450.0]
        );
    }
}
