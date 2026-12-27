//! Everything Home shows, in one answer. Each part is what its own route gives; asked for
//! together they share one read of the quests and one of the habits.

use serde::Serialize;

use crate::app::{Route, get};
use crate::base::*;
use crate::challenges::{ChallengesView, challenges_view, settle};
use crate::days::{WeekSoFar, week_numbers};
use crate::habits::{
    Freeze, HabitOut, Habits, HabitsDay, HabitsSpan, Today, freezes, habits, habits_day,
    habits_span,
};
use crate::prism::{EnergyView, Prism, energy_view, prism};
use crate::quests::{PinnedGoals, Quests, Today as QuestsToday};
use crate::screen::{Dashboard, DayBar, daily_bars, dashboard, spells};
use crate::sleep::{SleepView, sleep_view};

/// The weeks the Sleep and Screen time cards draw, up to this one (`homeWeeks.ts`).
const WEEKS_SHOWN: i32 = 5;
/// The days the Energy card draws. The Balance card draws none of its own.
const PRISM_DAYS: i32 = 7;

#[derive(Serialize)]
struct Home {
    today: QuestsToday,
    sleep: SleepView,
    screen: Dashboard,
    screen_days: Vec<DayBar>,
    habits_day: HabitsDay,
    habits_week: HabitsSpan,
    freezes: Vec<Freeze>,
    habits: Vec<HabitOut>,
    week: WeekSoFar,
    challenges: ChallengesView,
    quests: PinnedGoals,
    prism: Prism,
    energy: EnergyView,
}

pub fn routes() -> Vec<Route> {
    vec![get("/views/home", |store, ask| {
        let today = Today::on(store, ask.query("as_of")?);
        settle(store)?;
        let day = today.day;
        let (monday, sunday) = Period::Week.around(day);
        let first = monday - 7 * (WEEKS_SHOWN - 1);
        let quests = Quests::load(store)?;
        let used = Habits::active(store, sunday, None)?;
        json(Home {
            today: quests.today(day),
            sleep: sleep_view(store, day, day - first + 1)?,
            screen: dashboard(store, day, Period::Day)?,
            screen_days: daily_bars(&spells(store, first, day)?, first, day),
            habits_day: habits_day(store, &used, today)?,
            habits_week: habits_span(store, &used, Period::Week, today)?,
            freezes: freezes(store, None)?,
            habits: habits(store, true)?,
            week: week_numbers(store, &used, today)?.so_far(),
            challenges: challenges_view(store, today)?,
            quests: quests.pinned_goals(day),
            prism: prism(store, today, PRISM_DAYS)?,
            energy: energy_view(store, day, PRISM_DAYS)?,
        })
    })]
}
