//! Tests of how days are judged. Days are counted from Monday 9 November 2026 (day 0), so day 5
//! is a Saturday. Unless a test says otherwise, it is Saturday noon.

use std::collections::HashMap;
use std::rc::Rc;

use super::judge::*;
use crate::base::*;
use crate::db::*;

const SATURDAY: i32 = 5;
const NOON: f64 = 12.0 * 60.0;

fn day(offset: i32) -> Day {
    Day::parse("2026-11-09").unwrap() + offset
}

/// A habit with everything stored about it, described the way you would say it.
#[derive(Clone)]
struct Habit {
    first: i32,
    rules: Vec<Rule>,
    marks: HashMap<Day, MarkResult>,
    freezes: Vec<(Day, Day)>,
    now: Today,
}

impl Habit {
    fn new(period: Period, times: i64) -> Self {
        let habit = Self {
            first: 0,
            rules: Vec::new(),
            marks: HashMap::new(),
            freezes: Vec::new(),
            now: Today {
                day: day(SATURDAY),
                minute: NOON,
            },
        };
        habit.then(0, period, times)
    }

    fn daily() -> Self {
        Self::new(Period::Day, 1)
    }

    fn weekly(times: i64) -> Self {
        Self::new(Period::Week, times)
    }

    /// An every-day habit that reads `(day, minutes, complete)`.
    fn data(
        source: HabitSource,
        threshold: Threshold,
        limit: f64,
        known: &[(i32, f64, bool)],
    ) -> Self {
        let mut days = vec![Reading::default(); 14];
        for (day, minutes, complete) in known {
            days[usize::try_from(*day).unwrap()] = Reading {
                value: Some(*minutes),
                complete: *complete,
                received: true,
            };
        }
        let mut habit = Self::daily();
        habit.rules[0].check = Some(Check {
            source,
            threshold,
            limit,
            readings: Rc::new(Readings {
                first: day(0),
                days,
            }),
        });
        habit
    }

    /// The rule changes on a day.
    fn then(mut self, from: i32, period: Period, times: i64) -> Self {
        self.rules.push(Rule {
            starts_on: day(from),
            period,
            weekdays: None,
            times,
            check: None,
        });
        self
    }

    fn since(mut self, first: i32) -> Self {
        self.first = first;
        self.rules[0].starts_on = day(first);
        self
    }

    /// Only these days of the week, 1 (Monday) to 7.
    fn only(mut self, weekdays: &[i64]) -> Self {
        self.rules[0].weekdays = Some(weekdays.to_vec());
        self
    }

    fn ticked(mut self, days: impl IntoIterator<Item = i32>) -> Self {
        let done = days.into_iter().map(|at| (day(at), MarkResult::Done));
        self.marks.extend(done);
        self
    }

    fn unticked(mut self, at: i32) -> Self {
        self.marks.insert(day(at), MarkResult::NotDone);
        self
    }

    fn frozen(mut self, from: i32, to: i32) -> Self {
        self.freezes.push((day(from), day(to)));
        self
    }

    fn on(mut self, today: i32) -> Self {
        self.now.day = day(today);
        self
    }

    fn at(mut self, minute: f64) -> Self {
        self.now.minute = minute;
        self
    }

    fn facts(&self) -> Facts<'_> {
        Facts {
            first_day: day(self.first),
            rules: &self.rules,
            marks: &self.marks,
            freezes: &self.freezes,
            today: self.now,
        }
    }

    fn day(&self, at: i32) -> (DayStatus, Option<DayReason>) {
        let result = self.facts().day(day(at));
        (result.status, result.reason)
    }

    fn status(&self, at: i32) -> DayStatus {
        self.day(at).0
    }

    /// Its periods up to a day.
    fn run(&self, last: i32) -> Run<'_> {
        Run::new(self.facts(), day(last), None)
    }

    /// The target of the week of day 0.
    fn target(&self) -> Option<Target> {
        self.facts().target(&self.run(6).spans, day(0), day(6))
    }
}

fn wake_before_7(known: &[(i32, f64, bool)]) -> Habit {
    Habit::data(HabitSource::WakeTime, Threshold::Before, 420.0, known)
}

fn bad_apps_at_most_90(known: &[(i32, f64, bool)]) -> Habit {
    Habit::data(HabitSource::ScreenBadApps, Threshold::AtMost, 90.0, known)
}

fn app_at_least_30(known: &[(i32, f64, bool)]) -> Habit {
    Habit::data(HabitSource::ScreenApp, Threshold::AtLeast, 30.0, known)
}

fn planned_before_noon(known: &[(i32, f64, bool)]) -> Habit {
    Habit::data(HabitSource::SessionsPlanned, Threshold::Before, NOON, known)
}

// Days you tick.

#[test]
fn a_tick_is_done_and_a_past_day_without_one_is_not() {
    let habit = Habit::daily().ticked([2]);
    assert_eq!(habit.day(2), (DayStatus::Done, None));
    assert_eq!(habit.day(1), (DayStatus::NotDone, None));
    assert_eq!(habit.status(SATURDAY), DayStatus::Open);
    assert_eq!(habit.status(6), DayStatus::Upcoming);
}

#[test]
fn days_before_the_first_and_days_off_are_not_scheduled() {
    let habit = Habit::daily().only(&[1, 2, 3, 4, 5]);
    assert_eq!(habit.status(-1), DayStatus::NotScheduled);
    assert_eq!(habit.status(SATURDAY), DayStatus::NotScheduled);
    assert_eq!(habit.status(4), DayStatus::NotDone);
}

#[test]
fn a_past_day_of_a_weekly_habit_is_blank_never_a_cross() {
    let habit = Habit::weekly(2).ticked([1]);
    assert_eq!(habit.status(0), DayStatus::Blank);
    assert_eq!(habit.status(1), DayStatus::Done);
    assert_eq!(habit.status(SATURDAY), DayStatus::Open);
}

// Days read from your data.

#[test]
fn your_answer_beats_the_data_both_ways() {
    let plain = wake_before_7(&[(2, 390.0, true), (3, 480.0, true)]);
    assert_eq!(plain.day(2), (DayStatus::Done, None));
    assert_eq!(plain.day(3), (DayStatus::NotDone, None));
    assert_eq!(plain.facts().day(day(2)).value, Some(390.0));
    let answered = plain.unticked(2).ticked([3]);
    let by_you = Some(DayReason::SetByYou);
    assert_eq!(answered.day(2), (DayStatus::NotDone, by_you));
    assert_eq!(answered.day(3), (DayStatus::Done, by_you));
}

#[test]
fn missing_and_incomplete_data_is_not_done_and_says_why() {
    let no_data = (DayStatus::NotDone, Some(DayReason::NoData));
    assert_eq!(wake_before_7(&[]).day(2), no_data);
    assert_eq!(bad_apps_at_most_90(&[]).day(2), no_data);
    let partial = bad_apps_at_most_90(&[(2, 30.0, false)]).day(2);
    assert_eq!(
        partial,
        (DayStatus::NotDone, Some(DayReason::DataIncomplete))
    );
    for minutes in [0.0, 30.0] {
        let complete = bad_apps_at_most_90(&[(2, minutes, true)]);
        assert_eq!(complete.day(2), (DayStatus::Done, None));
    }
}

#[test]
fn at_least_is_done_as_soon_as_it_is_met() {
    let habit = app_at_least_30(&[(2, 45.0, false), (SATURDAY, 20.0, false)]);
    assert_eq!(habit.day(2), (DayStatus::Done, None));
    assert_eq!(habit.day(SATURDAY), (DayStatus::InProgress, None));
    let met = app_at_least_30(&[(SATURDAY, 30.0, false)]);
    assert_eq!(met.day(SATURDAY), (DayStatus::Done, None));
}

#[test]
fn over_the_limit_is_not_done_at_once() {
    let under = bad_apps_at_most_90(&[(SATURDAY, 40.0, false)]);
    assert_eq!(under.day(SATURDAY), (DayStatus::InProgress, None));
    let over = bad_apps_at_most_90(&[(SATURDAY, 95.0, false)]);
    let too_much = (DayStatus::NotDone, Some(DayReason::OverLimit));
    assert_eq!(over.day(SATURDAY), too_much);
}

#[test]
fn a_time_of_day_is_open_until_it_arrives() {
    assert_eq!(wake_before_7(&[]).day(SATURDAY), (DayStatus::Open, None));
    let arrived = wake_before_7(&[(SATURDAY, 360.0, true)]);
    assert_eq!(arrived.day(SATURDAY), (DayStatus::Done, None));
}

#[test]
fn yesterday_waits_for_its_data_until_today_ends() {
    let habit = bad_apps_at_most_90(&[(4, 30.0, false)]);
    let waiting = (DayStatus::Waiting, Some(DayReason::WaitingForData));
    assert_eq!(habit.day(4), waiting);
    let incomplete = (DayStatus::NotDone, Some(DayReason::DataIncomplete));
    assert_eq!(habit.on(6).day(4), incomplete);
    let late = bad_apps_at_most_90(&[(4, 60.0, true)]).on(6);
    assert_eq!(late.day(4), (DayStatus::Done, None));
}

#[test]
fn a_bedtime_after_midnight_is_later_than_one_before_it() {
    let bed = |threshold, limit, minute| {
        let known = [(2, minute, true)];
        Habit::data(HabitSource::Bedtime, threshold, limit, &known).status(2)
    };
    let (half_past_11, twenty_to_one) = (23.0 * 60.0 + 30.0, 40.0);
    let before = Threshold::Before;
    assert_eq!(bed(before, 1425.0, half_past_11), DayStatus::Done);
    assert_eq!(bed(before, half_past_11, twenty_to_one), DayStatus::NotDone);
    let after = Threshold::After;
    assert_eq!(bed(after, half_past_11, twenty_to_one), DayStatus::Done);
}

#[test]
fn sessions_planned_has_until_its_time() {
    let none = planned_before_noon(&[]);
    assert_eq!(none.clone().at(NOON - 1.0).status(5), DayStatus::Open);
    assert_eq!(none.at(NOON).status(5), DayStatus::NotDone);
    let early = planned_before_noon(&[(5, 490.0, true)]).at(495.0);
    assert_eq!(early.status(5), DayStatus::Done);
    let late = planned_before_noon(&[(5, NOON + 5.0, true)]).at(NOON + 60.0);
    assert_eq!(late.status(5), DayStatus::NotDone);
    // Planned the evening before.
    let before = planned_before_noon(&[(2, -120.0, true)]);
    assert_eq!(before.status(2), DayStatus::Done);
}

// A rule that changes.

#[test]
fn a_new_count_holds_for_the_whole_week_it_starts_in() {
    let habit = Habit::weekly(3).since(-7).then(3, Period::Week, 4);
    let spans = habit.run(5).spans;
    let targets: Vec<_> = spans.iter().map(|span| span.target).collect();
    assert_eq!(targets, [3, 4]);
    assert_eq!((spans[1].start, spans[1].end), (day(0), day(6)));
}

#[test]
fn every_day_to_three_a_week_starts_a_partial_week() {
    let habit = Habit::daily().then(3, Period::Week, 3).ticked(0..3).on(6);
    let spans = habit.run(6).spans;
    assert_eq!(spans.len(), 4);
    let week = &spans[3];
    assert_eq!((week.start, week.end, week.target), (day(3), day(6), 2));
}

// Freezes.

#[test]
fn a_frozen_day_neither_breaks_nor_counts() {
    let habit = Habit::daily().ticked([0, 1, 2, 3, 4]).frozen(2, 2);
    assert_eq!(habit.day(2), (DayStatus::Frozen, Some(DayReason::Frozen)));
    let run = habit.run(4);
    assert_eq!(run.streak(), 4);
    assert_eq!(run.kept(day(0), day(4)), (4, 4));
}

#[test]
fn a_holiday_leaves_the_streak_intact() {
    let habit = Habit::daily().since(-3).ticked([-3, -2, -1, 5]);
    let habit = habit.frozen(0, 4);
    assert_eq!((habit.run(5).streak(), habit.run(5).best_streak()), (4, 4));
}

#[test]
fn a_frozen_week_asks_less_or_nothing() {
    let week = |habit: Habit| habit.on(7).run(6).spans[0];
    let whole = week(Habit::weekly(3).frozen(0, 6));
    assert_eq!((whole.target, whole.state), (0, PeriodState::Frozen));
    let part = week(Habit::weekly(3).frozen(0, 2).ticked([4, 5]));
    assert_eq!((part.target, part.state), (2, PeriodState::Kept));
    assert!(Habit::daily().frozen(0, 6).on(3).target().is_none());
}

// Weeks and months.

#[test]
fn a_habit_from_mid_week_has_a_smaller_first_week() {
    let habit = Habit::weekly(3).since(3).on(7);
    let week = habit.run(6).spans[0];
    assert_eq!((week.start, week.target), (day(3), 2));
}

#[test]
fn months_are_calendar_months() {
    let first_of_october = Day::parse("2026-10-01").unwrap() - day(0);
    let habit = Habit::new(Period::Month, 2).since(first_of_october);
    let habit = habit.ticked([first_of_october + 4]);
    let spans = habit.run(5).spans;
    assert_eq!((spans[0].target, spans[0].state), (2, PeriodState::Missed));
    assert_eq!(spans[1].start.to_string(), "2026-11-01");
    assert_eq!(spans[1].end.to_string(), "2026-11-30");
    assert_eq!((spans[1].target, spans[1].state), (2, PeriodState::Running));
}

// Streaks and the last 4 weeks.

#[test]
fn today_adds_to_a_streak_and_never_breaks_it() {
    assert_eq!(Habit::daily().ticked(0..5).run(5).streak(), 5);
    assert_eq!(Habit::daily().ticked(0..6).run(5).streak(), 6);
}

#[test]
fn a_missed_day_breaks_the_streak_but_not_the_best() {
    let habit = Habit::daily().ticked([0, 1, 2, 4]);
    assert_eq!((habit.run(5).streak(), habit.run(5).best_streak()), (1, 3));
}

#[test]
fn a_day_waiting_for_data_does_not_break_a_streak() {
    let known = [0, 1, 2, 3].map(|day| (day, 30.0, true));
    assert_eq!(bad_apps_at_most_90(&known).run(5).streak(), 4);
}

#[test]
fn a_weekly_streak_counts_weeks() {
    let habit = Habit::weekly(2).since(-21);
    let habit = habit.ticked([-21, -20, -14, -13, -7, -6]);
    assert_eq!(habit.run(5).streak(), 3);
    assert_eq!(habit.ticked([0, 1]).run(5).streak(), 4);
}

#[test]
fn the_last_4_weeks_are_the_28_days_before_today() {
    let habit = Habit::daily().since(-35).ticked((-35..=5).step_by(2));
    assert_eq!(habit.run(5).kept_last_4_weeks(), (14, 28));
    // Monday kept, Thursday without data; two days frozen, Friday waiting, today running.
    let habit = bad_apps_at_most_90(&[(0, 30.0, true)]).frozen(1, 2);
    assert_eq!(habit.run(5).kept_last_4_weeks(), (1, 2));
}

// Habits kept, and the pace of a target.

#[test]
fn habits_kept_counts_finished_days_and_today_once_done() {
    let habit = Habit::daily().ticked([0, 1, 3]).on(4);
    assert_eq!(habit.run(6).kept(day(0), day(6)), (3, 4));
    let habit = habit.ticked([4]);
    assert_eq!(habit.run(6).kept(day(0), day(6)), (4, 5));
}

#[test]
fn habits_kept_takes_a_weekly_target_whole_and_no_more() {
    let kept = |habit: Habit| habit.on(3).run(6).kept(day(0), day(6));
    assert_eq!(kept(Habit::weekly(2).ticked(0..3)), (2, 2));
    assert_eq!(kept(Habit::weekly(2).ticked([0])), (1, 2));
}

#[test]
fn pace() {
    let of = |habit: Habit, today: i32| {
        let target = habit.on(today).target().unwrap();
        (target.done, target.target, target.expected, target.pace)
    };
    let daily = |days: &[i32]| Habit::daily().ticked(days.iter().copied());
    assert_eq!(of(daily(&[0, 1, 2]), 3), (3, 7, 3, Pace::OnTrack));
    assert_eq!(of(daily(&[0, 2]), 3), (2, 7, 3, Pace::Behind));
    // 3 a week × 3 days gone ÷ 7 is 1 by now; × 5 ÷ 7 is 2.
    let weekly = |times, days: &[i32]| Habit::weekly(times).ticked(days.iter().copied());
    assert_eq!(of(weekly(3, &[1]), 3), (1, 3, 1, Pace::OnTrack));
    assert_eq!(of(weekly(3, &[1]), 5), (1, 3, 2, Pace::Behind));
    assert_eq!(of(weekly(2, &[0, 1]), 2).3, Pace::Kept);
    assert_eq!(of(weekly(2, &[0]), 7).3, Pace::Missed);
    let chosen = daily(&[0]).only(&[1, 3, 5]);
    assert_eq!(of(chosen, 3), (1, 3, 2, Pace::Behind));
}

#[test]
fn days_past_the_target_are_extra() {
    let target = Habit::weekly(2).ticked(0..4).on(4).target().unwrap();
    assert_eq!((target.done, target.target, target.extra), (2, 2, 2));
}

#[test]
fn a_week_counts_in_the_month_it_ends_in() {
    let first = Day::parse("2026-10-26").unwrap() - day(0);
    let habit = Habit::weekly(2).since(first).on(-7);
    let (start, end) = Period::Month.around(day(0));
    let spans = habit.run(end - day(0)).spans;
    // Weeks ending 1, 8, 15, 22, and 29 November.
    let target = habit.facts().target(&spans, start, end).unwrap();
    assert_eq!(target.target, 2 * 5);
}

#[test]
fn recent_periods_are_those_of_the_whole_list() {
    let daily = || Habit::daily().since(-60);
    let habits = [
        daily(),
        daily().then(-30, Period::Week, 3),
        daily()
            .then(-30, Period::Week, 3)
            .then(-10, Period::Month, 4),
        Habit::weekly(3).since(-60),
        Habit::new(Period::Month, 4).since(-60),
    ];
    let told = |spans: Vec<Span>| -> Vec<String> { spans.iter().map(pretty).collect() };
    for habit in habits {
        let days = (-60..5).filter(|day| day % 3 != 0);
        let habit = habit.ticked(days).frozen(-25, -22);
        for since in [-61, -45, -28, -24, -12, -3, 5].map(day) {
            let mut whole = habit.run(6).spans;
            whole.retain(|span| span.end >= since);
            let recent = habit.facts().spans(day(6), Some(since));
            assert_eq!(told(recent), told(whole));
        }
    }
}
