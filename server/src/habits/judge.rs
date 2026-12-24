//! How a habit's days are judged (docs/domain/habits.md). Pure: everything is worked out from
//! the rules, your marks, the freezes, and one reading per day from the data a rule checks.
//!
//! "Today" is the caller's: the local date, or a past day judged as if it had just ended.

use std::collections::HashMap;
use std::rc::Rc;

use serde::Serialize;

use crate::base::*;
use crate::db::*;

const KEPT_WINDOW_DAYS: i32 = 28;
/// Longer than any period: the days after a challenge that its last period leaves out.
const AFTER_CHALLENGE_DAYS: i32 = 62;

names! {
    /// The result of one day for one habit.
    DayStatus {
        /// Before the habit's first day, or not one of its days (a weekday habit on Saturday).
        NotScheduled = "not_scheduled",
        /// A scheduled day after today.
        Upcoming = "upcoming",
        Frozen = "frozen",
        Done = "done",
        NotDone = "not_done",
        /// Today, nothing yet: not ticked, or the night has not arrived.
        Open = "open",
        /// Today, with progress so far: "20 of 30m".
        InProgress = "in_progress",
        /// Yesterday, when its data is not complete yet. It does not break a streak.
        Waiting = "waiting",
        /// A past day of a weekly or monthly habit that is not Done: never a cross, since the
        /// period's figure carries the judgment.
        Blank = "blank",
    }
    /// The line under a day's result; the screens word it.
    DayReason {
        NoData = "no_data",
        DataIncomplete = "data_incomplete",
        WaitingForData = "waiting_for_data",
        OverLimit = "over_limit",
        SetByYou = "set_by_you",
        Frozen = "frozen",
    }
    PeriodState {
        Kept = "kept",
        Missed = "missed",
        /// Holds today and is not kept yet. Never breaks a streak.
        Running = "running",
        /// Over and not kept, with a day in it still waiting for data.
        Waiting = "waiting",
        /// No open day: left out entirely.
        Frozen = "frozen",
        Upcoming = "upcoming",
    }
    /// How a week or month is going against its target.
    Pace {
        Kept = "kept",
        OnTrack = "on_track",
        Behind = "behind",
        /// No day is left in which the target could still be reached.
        Missed = "missed",
    }
}

/// The day everything is judged on, and the minutes gone of it (all of them for a past day).
#[derive(Clone, Copy)]
pub struct Today {
    pub day: Day,
    pub minute: f64,
}

impl Today {
    /// `as_of` judged as if that day had just ended; the real today at the current minute.
    pub fn on(store: &Store<'_>, as_of: Option<Day>) -> Self {
        let (real, minute) = store.local(store.now());
        let day = as_of.unwrap_or(real);
        let minute = match day.cmp(&real) {
            std::cmp::Ordering::Less => MINUTES_A_DAY,
            std::cmp::Ordering::Equal => minute,
            std::cmp::Ordering::Greater => 0.0,
        };
        Self { day, minute }
    }
}

/// What a data source says about one day: minutes, or a time of day in minutes after midnight.
/// `complete` when that is final, `received` when any of it arrived.
#[derive(Clone, Copy, Default)]
pub struct Reading {
    pub value: Option<f64>,
    pub complete: bool,
    pub received: bool,
}

/// A source's readings, one per day from `first`.
pub struct Readings {
    pub first: Day,
    pub days: Vec<Reading>,
}

impl Readings {
    fn on(&self, day: Day) -> Reading {
        usize::try_from(day - self.first)
            .ok()
            .and_then(|at| self.days.get(at).copied())
            .unwrap_or_default()
    }
}

/// How a data rule checks a day.
#[derive(Clone)]
pub struct Check {
    pub source: HabitSource,
    pub threshold: Threshold,
    pub limit: f64,
    pub readings: Rc<Readings>,
}

impl Check {
    fn passes(&self, value: f64) -> bool {
        // Bedtimes compare from 18:00 on, so 00:40 is later than 23:30.
        let scale = |minute: f64| match self.source {
            HabitSource::Bedtime => (minute - 18.0 * 60.0).rem_euclid(MINUTES_A_DAY),
            _ => minute,
        };
        let (value, limit) = (scale(value), scale(self.limit));
        match self.threshold {
            Threshold::AtLeast => value >= limit,
            Threshold::AtMost => value <= limit,
            Threshold::Before => value < limit,
            Threshold::After => value > limit,
        }
    }
}

/// One version of a habit's rule, in force from `starts_on` to the next one.
#[derive(Clone)]
pub struct Rule {
    pub starts_on: Day,
    /// Every day and chosen days are judged per day, "3 times" per week or month.
    pub period: Period,
    /// The days it is due on, 1 (Monday) to 7; None for all.
    pub weekdays: Option<Vec<i64>>,
    pub times: i64,
    /// None for a habit you tick.
    pub check: Option<Check>,
}

#[derive(Clone, Copy, Serialize)]
pub struct DayResult {
    pub day: Day,
    pub status: DayStatus,
    pub reason: Option<DayReason>,
    /// The day's reading, for a data habit that has one.
    pub value: Option<f64>,
}

impl DayResult {
    /// Scheduled and not frozen: the day is in "x of y done".
    pub fn counts(&self) -> bool {
        !matches!(
            self.status,
            DayStatus::NotScheduled | DayStatus::Frozen | DayStatus::Upcoming
        )
    }

    /// Whether the day can still become Done.
    fn is_ahead(&self) -> bool {
        matches!(
            self.status,
            DayStatus::Open | DayStatus::InProgress | DayStatus::Waiting | DayStatus::Upcoming
        )
    }
}

/// A day, week, or month of a habit, clipped to its days under one kind of rule.
#[derive(Clone, Copy, Serialize)]
pub struct Span {
    pub period: Period,
    pub start: Day,
    pub end: Day,
    pub target: i64,
    pub done: i64,
    pub state: PeriodState,
}

#[derive(Clone, Copy, Serialize)]
pub struct Target {
    pub period: Period,
    pub done: i64,
    pub target: i64,
    /// What would be done by now at an even pace.
    pub expected: i64,
    /// How much of the rest can still be done.
    pub left: i64,
    pub pace: Pace,
    /// Done beyond the target.
    pub extra: i64,
}

/// A habit's part of a challenge.
#[derive(Clone, Copy, Default)]
pub struct ChallengePart {
    pub done: i64,
    pub target: i64,
    pub expected: i64,
    /// A day of it is still waiting for data.
    pub waiting: bool,
}

/// Everything stored about one habit that its results are worked out from.
#[derive(Clone, Copy)]
pub struct Facts<'a> {
    pub first_day: Day,
    /// At least one, by `starts_on`.
    pub rules: &'a [Rule],
    pub marks: &'a HashMap<Day, MarkResult>,
    pub freezes: &'a [(Day, Day)],
    pub today: Today,
}

impl Facts<'_> {
    /// The version in force on `day`; before the first version, the first one.
    pub fn rule_on(&self, day: Day) -> &Rule {
        let known = self.rules.iter().rev().find(|rule| rule.starts_on <= day);
        known.unwrap_or(&self.rules[0])
    }

    /// One day's result. In order: not scheduled, frozen (a freeze wins over a mark, which stays
    /// stored), upcoming, your mark, then the rule.
    pub fn day(&self, day: Day) -> DayResult {
        let found = |status, reason, value| DayResult {
            day,
            status,
            reason,
            value,
        };
        let plain = |status| found(status, None, None);
        let rule = self.rule_on(day);
        let due = rule
            .weekdays
            .as_ref()
            .is_none_or(|days| days.contains(&i64::from(day.weekday())));
        if day < self.first_day || !due {
            return plain(DayStatus::NotScheduled);
        }
        if (self.freezes.iter()).any(|(start, end)| (*start..=*end).contains(&day)) {
            return found(DayStatus::Frozen, Some(DayReason::Frozen), None);
        }
        if day > self.today.day {
            return plain(DayStatus::Upcoming);
        }
        let mark = self.marks.get(&day).map(|mark| match mark {
            MarkResult::Done => DayStatus::Done,
            MarkResult::NotDone => DayStatus::NotDone,
        });
        let mut result = match (&rule.check, mark) {
            (None, Some(status)) => plain(status),
            (None, None) if day == self.today.day => plain(DayStatus::Open),
            (None, None) => plain(DayStatus::NotDone),
            (Some(check), Some(status)) => {
                let value = check.readings.on(day).value;
                found(status, Some(DayReason::SetByYou), value)
            }
            (Some(check), None) => {
                let (status, reason, value) = self.judge(check, day);
                found(status, reason, value)
            }
        };
        let past = day < self.today.day;
        if rule.period != Period::Day && past && result.status == DayStatus::NotDone {
            result.status = DayStatus::Blank;
        }
        result
    }

    /// A data habit's day. Data never counts as success unless it arrived, is complete, and
    /// passes. A day's minutes only grow, so an "at least" already met is Done, and an "at most"
    /// already passed is Not done, complete or not.
    fn judge(&self, check: &Check, day: Day) -> (DayStatus, Option<DayReason>, Option<f64>) {
        let Reading {
            value,
            complete,
            received,
        } = check.readings.on(day);
        let today = day == self.today.day;
        if check.source == HabitSource::SessionsPlanned {
            return match value {
                Some(minute) if minute < check.limit => (DayStatus::Done, None, value),
                _ if today && self.today.minute < check.limit => (DayStatus::Open, None, None),
                _ => (DayStatus::NotDone, None, None),
            };
        }
        if let Some(minutes) = value {
            let met = check.passes(minutes);
            let over = check.threshold == Threshold::AtMost && !met;
            if met && (complete || check.threshold == Threshold::AtLeast) {
                return (DayStatus::Done, None, value);
            }
            if complete || over {
                let reason = over.then_some(DayReason::OverLimit);
                return (DayStatus::NotDone, reason, value);
            }
        }
        if today {
            return if super::readings::is_screen(check.source) {
                (DayStatus::InProgress, None, Some(value.unwrap_or(0.0)))
            } else {
                (DayStatus::Open, None, None)
            };
        }
        if day == self.today.day - 1 {
            return (DayStatus::Waiting, Some(DayReason::WaitingForData), value);
        }
        let reason = if received {
            DayReason::DataIncomplete
        } else {
            DayReason::NoData
        };
        (DayStatus::NotDone, Some(reason), value)
    }

    /// Stretches of days under one kind of period: the kind, its first day, and its last one
    /// (None for the stretch still in force). Versions of the same kind share a stretch.
    fn stretches(&self) -> Vec<(Period, Day, Option<Day>)> {
        let mut found: Vec<(Period, Day, Option<Day>)> = Vec::new();
        for (index, rule) in self.rules.iter().enumerate() {
            let start = if index == 0 {
                self.first_day
            } else {
                rule.starts_on.max(self.first_day)
            };
            // Versions that start on the same day: the last one is the one in force.
            if found.last().is_some_and(|(_, known, _)| *known >= start) {
                found.pop();
            }
            match found.last_mut() {
                Some((period, _, end)) if *period == rule.period => *end = None,
                last => {
                    if let Some((_, _, end)) = last {
                        *end = Some(start - 1);
                    }
                    found.push((rule.period, start, None));
                }
            }
        }
        found
    }

    /// Every period from the habit's first day that starts by `last`, oldest first; a period
    /// that runs past `last` is whole. `since` leaves out the ones that end before it: each
    /// depends only on its own days, so the ones kept are exactly those of the full list.
    ///
    /// Where the kind of period changes (every day, then 3 times a week) the periods are clipped
    /// at the change. A weekly or monthly target is N × open days ÷ days in the period, rounded
    /// up, open days being the clipped days that are not frozen.
    pub fn spans(&self, last: Day, since: Option<Day>) -> Vec<Span> {
        let mut found = Vec::new();
        for (period, mut start, stretch_end) in self.stretches() {
            if let Some(since) = since {
                if stretch_end.is_some_and(|end| end < since) {
                    continue;
                }
                start = start.max(period.around(since).0);
            }
            while start <= stretch_end.map_or(last, |end| end.min(last)) {
                let (whole_start, whole_end) = period.around(start);
                let end = stretch_end.map_or(whole_end, |end| end.min(whole_end));
                let length = i64::from(whole_end - whole_start + 1);
                found.extend(self.span(period, start, end, length));
                start = end + 1;
            }
        }
        found
    }

    /// One period; None for a day a daily habit does not ask for.
    fn span(&self, period: Period, start: Day, end: Day, length: i64) -> Option<Span> {
        let (mut done, mut open, mut waiting) = (0, 0, false);
        for day in start.to(end) {
            match self.day(day).status {
                DayStatus::NotScheduled if period == Period::Day => return None,
                DayStatus::Frozen => continue,
                DayStatus::Done => done += 1,
                DayStatus::Waiting => waiting = true,
                _ => {}
            }
            open += 1;
        }
        let target = match period {
            Period::Day => open,
            _ => (self.rule_on(end).times * open + length - 1).div_euclid(length),
        };
        let state = if start > self.today.day {
            PeriodState::Upcoming
        } else if target == 0 {
            PeriodState::Frozen
        } else if done >= target {
            PeriodState::Kept
        } else if end >= self.today.day {
            PeriodState::Running
        } else if waiting {
            PeriodState::Waiting
        } else {
            PeriodState::Missed
        };
        Some(Span {
            period,
            start,
            end,
            target,
            done,
            state,
        })
    }

    /// The target of the periods that end from `start` to `end` (months that touch it), and how
    /// it is going. None when they ask nothing.
    pub fn target(&self, spans: &[Span], start: Day, end: Day) -> Option<Target> {
        let (mut done, mut target, mut expected, mut left, mut extra) = (0, 0, 0, 0, 0);
        let mut last_period = None;
        for span in spans.iter().filter(|span| span.target > 0) {
            let counted = match span.period {
                Period::Month => span.end >= start && span.start <= end,
                _ => (start..=end).contains(&span.end),
            };
            if !counted {
                continue;
            }
            last_period = Some(span.period);
            let got = span.done.min(span.target);
            extra += span.done - got;
            target += span.target;
            done += got;
            let (mut ahead, mut open, mut gone) = (0, 0, 0);
            for day in span.start.to(span.end) {
                let result = self.day(day);
                ahead += i64::from(result.is_ahead());
                if result.status != DayStatus::Frozen {
                    open += 1;
                    // A day still waiting for data expects nothing yet.
                    let over = day < self.today.day && result.status != DayStatus::Waiting;
                    gone += i64::from(over);
                }
            }
            left += ahead.min(span.target - got);
            expected += span.target * gone / open;
        }
        Some(Target {
            period: last_period?,
            done,
            target,
            expected,
            left,
            pace: if done >= target {
                Pace::Kept
            } else if left == 0 {
                Pace::Missed
            } else if done >= expected {
                Pace::OnTrack
            } else {
                Pace::Behind
            },
            extra,
        })
    }
}

/// A habit's periods up to one day, and the figures read from them.
pub struct Run<'a> {
    pub facts: Facts<'a>,
    pub spans: Vec<Span>,
}

impl<'a> Run<'a> {
    pub fn new(facts: Facts<'a>, last: Day, since: Option<Day>) -> Self {
        Self {
            spans: facts.spans(last, since),
            facts,
        }
    }

    pub fn day(&self, day: Day) -> DayResult {
        self.facts.day(day)
    }

    /// Kept periods in a row, back from the last one that started. Frozen, waiting, and running
    /// periods are passed over.
    pub fn streak(&self) -> i64 {
        let started = |span: &&Span| span.start <= self.facts.today.day;
        self.spans
            .iter()
            .rev()
            .filter(started)
            .take_while(|span| span.state != PeriodState::Missed)
            .filter(|span| span.state == PeriodState::Kept)
            .count() as i64
    }

    pub fn best_streak(&self) -> i64 {
        let (mut best, mut run) = (0, 0);
        for span in &self.spans {
            match span.state {
                PeriodState::Kept => {
                    run += 1;
                    best = best.max(run);
                }
                PeriodState::Missed => run = 0,
                _ => {}
            }
        }
        best
    }

    /// The weekly or monthly period holding `day`.
    pub fn progress(&self, day: Day) -> Option<&Span> {
        self.spans
            .iter()
            .find(|span| span.period != Period::Day && (span.start..=span.end).contains(&day))
    }

    /// (kept, judged) over the periods that ended in the 28 days before today.
    pub fn kept_last_4_weeks(&self) -> (i64, i64) {
        let today = self.facts.today.day;
        let states = || {
            self.spans
                .iter()
                .filter(|span| (today - KEPT_WINDOW_DAYS..today).contains(&span.end))
                .map(|span| span.state)
        };
        let count = |state| states().filter(|found| *found == state).count() as i64;
        let kept = count(PeriodState::Kept);
        (kept, kept + count(PeriodState::Missed))
    }

    /// The habit's (done, target) in Habits kept for `start` to `end`: each judged day, and each
    /// week or month that touches them with its whole target.
    pub fn kept(&self, start: Day, end: Day) -> (i64, i64) {
        let (mut done, mut target) = (0, 0);
        for span in &self.spans {
            if span.end < start || span.start > end {
                continue;
            }
            match (span.period, span.state) {
                (_, PeriodState::Upcoming) => {}
                (Period::Day, state) => {
                    done += i64::from(state == PeriodState::Kept);
                    let judged = matches!(state, PeriodState::Kept | PeriodState::Missed);
                    target += i64::from(judged);
                }
                _ => {
                    let through = span
                        .start
                        .to(span.end.min(end))
                        .filter(|day| self.day(*day).status == DayStatus::Done)
                        .count() as i64;
                    target += span.target;
                    done += through.min(span.target);
                }
            }
        }
        (done, target)
    }

    /// The habit judged over a challenge's days alone, as if it had started with it.
    pub fn challenge_part(&self, starts_on: Day, ends_on: Day) -> ChallengePart {
        let after = [(ends_on + 1, ends_on + 1 + AFTER_CHALLENGE_DAYS)];
        let window = Facts {
            first_day: self.facts.first_day.max(starts_on),
            freezes: &after,
            ..self.facts
        };
        let spans = window.spans(ends_on, None);
        let waiting = window
            .first_day
            .to(ends_on)
            .any(|day| window.day(day).status == DayStatus::Waiting);
        let target = window.target(&spans, Day(i32::MIN), Day(i32::MAX));
        ChallengePart {
            done: target.map_or(0, |target| target.done),
            target: target.map_or(0, |target| target.target),
            expected: target.map_or(0, |target| target.expected),
            waiting,
        }
    }
}
