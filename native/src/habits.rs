//! A habit's days, periods, and streaks. The Python twin is `atlas/domain/habits.py`, which holds
//! the rules in words; `tests/native/` checks that both give the same answers.

use std::collections::HashMap;

use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;
use pyo3::pybacked::PyBackedStr;

use crate::feeds::{Feeds, Reading, Source};
use crate::time::{iso_weekday, month_of, parse_date, week_of};

const EVENING_SCALE_START: f64 = 18.0 * 60.0;
const KEPT_WINDOW_DAYS: i32 = 28;
/// Longer than any period: the days after a challenge that its last period leaves out.
const AFTER_CHALLENGE_DAYS: i32 = 62;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Day,
    Week,
    Month,
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Self::Day => "day",
            Self::Week => "week",
            Self::Month => "month",
        }
    }

    fn bucket(self, day: i32) -> (i32, i32) {
        match self {
            Self::Day => (day, day),
            Self::Week => week_of(day),
            Self::Month => month_of(day),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Status {
    NotScheduled,
    Upcoming,
    Frozen,
    Done,
    NotDone,
    Open,
    InProgress,
    Waiting,
    Blank,
}

impl Status {
    fn name(self) -> &'static str {
        match self {
            Self::NotScheduled => "not_scheduled",
            Self::Upcoming => "upcoming",
            Self::Frozen => "frozen",
            Self::Done => "done",
            Self::NotDone => "not_done",
            Self::Open => "open",
            Self::InProgress => "in_progress",
            Self::Waiting => "waiting",
            Self::Blank => "blank",
        }
    }

    fn still_possible(self) -> bool {
        matches!(
            self,
            Self::Open | Self::InProgress | Self::Waiting | Self::Upcoming
        )
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    Kept,
    Missed,
    Running,
    Waiting,
    Frozen,
    Upcoming,
}

impl State {
    fn name(self) -> &'static str {
        match self {
            Self::Kept => "kept",
            Self::Missed => "missed",
            Self::Running => "running",
            Self::Waiting => "waiting",
            Self::Frozen => "frozen",
            Self::Upcoming => "upcoming",
        }
    }
}

#[derive(Clone, Copy)]
enum Threshold {
    AtLeast,
    AtMost,
    Before,
    After,
}

#[derive(Clone, Copy)]
struct Day {
    status: Status,
    reason: Option<&'static str>,
    value: Option<f64>,
}

impl Day {
    fn plain(status: Status) -> Self {
        Self::new(status, None, None)
    }

    fn new(status: Status, reason: Option<&'static str>, value: Option<f64>) -> Self {
        Self {
            status,
            reason,
            value,
        }
    }
}

/// How a rule checks a day: you tick it, or it reads a source.
#[derive(Clone)]
struct Check {
    source: Source,
    reference: Option<usize>,
    threshold: Threshold,
    limit: f64,
}

#[derive(Clone)]
struct Rule {
    starts_on: i32,
    kind: Kind,
    /// Bit n is weekday n (1 Monday to 7 Sunday); None when every day is due.
    weekdays: Option<u8>,
    times: i64,
    check: Option<Check>,
}

#[derive(Clone, Copy)]
struct Period {
    kind: Kind,
    start: i32,
    end: i32,
    target: i64,
    done: i64,
    state: State,
}

/// Every habit's marks, read once for all of them.
#[pyclass(frozen, module = "atlas_native")]
pub struct Marks {
    by_habit: HashMap<i64, HashMap<i32, bool>>,
}

#[pymethods]
impl Marks {
    /// `rows` are SQLite's (habit id, day, result).
    #[new]
    fn new(rows: Vec<(i64, PyBackedStr, PyBackedStr)>) -> PyResult<Self> {
        let mut by_habit: HashMap<i64, HashMap<i32, bool>> = HashMap::new();
        for (habit, day, result) in &rows {
            by_habit
                .entry(*habit)
                .or_default()
                .insert(parse_date(day)?, &**result == "DONE");
        }
        Ok(Self { by_habit })
    }
}

/// (starts on, frequency, check, weekdays, times, source, source ref, threshold, value)
type RuleRow = (
    i32,
    PyBackedStr,
    PyBackedStr,
    Option<Vec<u32>>,
    Option<i64>,
    Option<PyBackedStr>,
    Option<PyBackedStr>,
    Option<PyBackedStr>,
    Option<f64>,
);
type DayRow = (i32, &'static str, Option<&'static str>, Option<f64>);
type PeriodRow = (&'static str, i32, i32, i64, i64, &'static str, Vec<DayRow>);
type TargetRow = (&'static str, i64, i64, i64, i64, &'static str, i64);

/// One habit's facts, the clock, and every period worked out from them.
#[pyclass(frozen, module = "atlas_native")]
pub struct Run {
    marks: Py<Marks>,
    feeds: Option<Py<Feeds>>,
    habit: i64,
    first_day: i32,
    rules: Vec<Rule>,
    freezes: Vec<(i32, i32)>,
    /// The days whose data was read; outside them a data habit has no reading.
    read: (i32, i32),
    today: i32,
    now_minute: f64,
    periods: Vec<Period>,
}

/// What working out a day needs, borrowed for the length of one call.
struct Facts<'a> {
    marks: Option<&'a HashMap<i32, bool>>,
    feeds: Option<&'a Feeds>,
    first_day: i32,
    rules: &'a [Rule],
    freezes: &'a [(i32, i32)],
    read: (i32, i32),
    today: i32,
    now_minute: f64,
}

#[pymethods]
impl Run {
    #[new]
    #[pyo3(signature = (marks, feeds, habit, first_day, rules, freezes, read_from, last, today, now_minute, since))]
    #[allow(clippy::too_many_arguments)]
    fn new(
        marks: Py<Marks>,
        feeds: Option<Py<Feeds>>,
        habit: i64,
        first_day: i32,
        rules: Vec<RuleRow>,
        freezes: Vec<(i32, i32)>,
        read_from: i32,
        last: i32,
        today: i32,
        now_minute: f64,
        since: Option<i32>,
    ) -> PyResult<Self> {
        if rules.is_empty() {
            return Err(PyValueError::new_err(
                "a habit needs at least one rule version",
            ));
        }
        let read = feeds.as_ref().map(|feeds| feeds.get());
        let mut rules = rules
            .iter()
            .map(|row| parse_rule(row, read))
            .collect::<PyResult<Vec<_>>>()?;
        rules.sort_by_key(|rule| rule.starts_on);
        let mut run = Self {
            marks,
            feeds,
            habit,
            first_day,
            rules,
            freezes,
            read: (read_from, last),
            today,
            now_minute,
            periods: Vec::new(),
        };
        run.periods = run.facts().periods(last, since);
        Ok(run)
    }

    /// One day's result, with the rules and freezes of any day, in the range read or not.
    fn day(&self, day: i32) -> DayRow {
        row(day, self.facts().day(day))
    }

    /// Consecutive kept periods back from the last one that has started.
    fn current_streak(&self) -> u32 {
        let mut streak = 0;
        for period in self.periods.iter().rev() {
            if period.start > self.today {
                continue;
            }
            match period.state {
                State::Kept => streak += 1,
                State::Missed => break,
                _ => {}
            }
        }
        streak
    }

    fn best_streak(&self) -> u32 {
        let (mut best, mut run) = (0, 0);
        for period in &self.periods {
            match period.state {
                State::Kept => {
                    run += 1;
                    best = best.max(run);
                }
                State::Missed => run = 0,
                _ => {}
            }
        }
        best
    }

    fn any_missed(&self) -> bool {
        self.periods.iter().any(|p| p.state == State::Missed)
    }

    /// The weekly or monthly period holding `day`: (period, done, target).
    fn progress(&self, day: i32) -> Option<(&'static str, i64, i64)> {
        self.periods
            .iter()
            .find(|p| p.kind != Kind::Day && p.start <= day && day <= p.end)
            .map(|p| (p.kind.name(), p.done, p.target))
    }

    /// (kept, judged) over the periods that ended in the 28 days before `today`.
    fn kept_last_4_weeks(&self, today: i32) -> (u32, u32) {
        let (mut kept, mut judged) = (0, 0);
        for period in &self.periods {
            if period.end < today - KEPT_WINDOW_DAYS || period.end >= today {
                continue;
            }
            match period.state {
                State::Kept => {
                    kept += 1;
                    judged += 1;
                }
                State::Missed => judged += 1,
                _ => {}
            }
        }
        (kept, judged)
    }

    /// The habit's (done, target) in Habits kept for `start` to `end`.
    fn kept_counts(&self, start: i32, end: i32) -> (i64, i64) {
        let facts = self.facts();
        let (mut done, mut target) = (0, 0);
        for period in &self.periods {
            if period.end < start || period.start > end {
                continue;
            }
            if period.kind == Kind::Day {
                done += i64::from(period.state == State::Kept);
                target += i64::from(matches!(period.state, State::Kept | State::Missed));
                continue;
            }
            if period.state == State::Upcoming {
                continue;
            }
            let through = (period.start..=period.end.min(end))
                .filter(|day| facts.day(*day).status == Status::Done)
                .count() as i64;
            target += period.target;
            done += through.min(period.target);
        }
        (done, target)
    }

    /// The target and pace for `start` to `end`:
    /// (period, done, target, expected, left, pace, extra), or None when it asks nothing.
    fn target(&self, start: i32, end: i32, today: i32) -> Option<TargetRow> {
        self.facts().target(&self.periods, start, end, today)
    }

    /// Every period that ends on or after `since`, with its days.
    fn history(&self, since: i32) -> Vec<PeriodRow> {
        let facts = self.facts();
        self.periods
            .iter()
            .filter(|period| period.end >= since)
            .map(|p| {
                let days = (p.start..=p.end)
                    .map(|day| row(day, facts.day(day)))
                    .collect();
                (
                    p.kind.name(),
                    p.start,
                    p.end,
                    p.target,
                    p.done,
                    p.state.name(),
                    days,
                )
            })
            .collect()
    }

    /// The habit's part of a challenge (`domain.challenges.habit_part`):
    /// (done, target, expected, waiting).
    fn challenge_part(&self, starts_on: i32, ends_on: i32) -> (i64, i64, i64, bool) {
        let first = self.first_day.max(starts_on);
        if first > ends_on {
            return (0, 0, 0, false);
        }
        let after = [(ends_on + 1, ends_on + 1 + AFTER_CHALLENGE_DAYS)];
        let window = Facts {
            first_day: first,
            freezes: &after,
            ..self.facts()
        };
        let periods = window.periods(ends_on, None);
        let waiting = periods.iter().any(|period| {
            (period.start.max(starts_on)..=period.end.min(ends_on))
                .any(|day| window.day(day).status == Status::Waiting)
        });
        match window.target(&periods, i32::MIN, i32::MAX, self.today) {
            Some((_, done, target, expected, ..)) => (done, target, expected, waiting),
            None => (0, 0, 0, waiting),
        }
    }
}

impl Run {
    fn facts(&self) -> Facts<'_> {
        Facts {
            marks: self.marks.get().by_habit.get(&self.habit),
            feeds: self.feeds.as_ref().map(|feeds| feeds.get()),
            first_day: self.first_day,
            rules: &self.rules,
            freezes: &self.freezes,
            read: self.read,
            today: self.today,
            now_minute: self.now_minute,
        }
    }
}

impl Facts<'_> {
    /// The version in force on `day`; before the first version, the first one.
    fn rule_on(&self, day: i32) -> &Rule {
        self.rules
            .iter()
            .rev()
            .find(|rule| rule.starts_on <= day)
            .unwrap_or(&self.rules[0])
    }

    /// `domain.habits.day_result`.
    fn day(&self, day: i32) -> Day {
        let rule = self.rule_on(day);
        let due = rule
            .weekdays
            .is_none_or(|days| days & (1 << iso_weekday(day)) != 0);
        if day < self.first_day || !due {
            return Day::plain(Status::NotScheduled);
        }
        if self
            .freezes
            .iter()
            .any(|(start, end)| *start <= day && day <= *end)
        {
            return Day::new(Status::Frozen, Some("frozen"), None);
        }
        if day > self.today {
            return Day::plain(Status::Upcoming);
        }
        let mut result = self.answer(rule, day);
        if rule.kind != Kind::Day && day < self.today && result.status == Status::NotDone {
            result.status = Status::Blank;
        }
        result
    }

    fn reading(&self, check: &Check, day: i32) -> Reading {
        match self.feeds {
            Some(feeds) if self.read.0 <= day && day <= self.read.1 => {
                feeds.reading(check.source, check.reference, day)
            }
            _ => Reading::default(),
        }
    }

    fn answer(&self, rule: &Rule, day: i32) -> Day {
        let mark = self.marks.and_then(|marks| marks.get(&day)).copied();
        if let Some(done) = mark {
            let status = if done { Status::Done } else { Status::NotDone };
            return match &rule.check {
                None => Day::plain(status),
                Some(check) => Day::new(status, Some("set_by_you"), self.reading(check, day).value),
            };
        }
        match &rule.check {
            None if day == self.today => Day::plain(Status::Open),
            None => Day::plain(Status::NotDone),
            Some(check) => self.judge(check, day),
        }
    }

    /// A data habit's day. Data never counts as success unless it arrived, is complete, and
    /// passes; an "at least" already met and an "at most" already passed are final early.
    fn judge(&self, check: &Check, day: i32) -> Day {
        let reading = self.reading(check, day);
        let today = day == self.today;
        let value = reading.value;
        if check.source == Source::SessionsPlanned {
            if value.is_some_and(|minute| minute < check.limit) {
                return Day::new(Status::Done, None, value);
            }
            if today && self.now_minute < check.limit {
                return Day::plain(Status::Open);
            }
            return Day::plain(Status::NotDone);
        }
        if let Some(minute) = value {
            let met = check.passes(minute);
            let over = matches!(check.threshold, Threshold::AtMost) && !met;
            let over_limit = over.then_some("over_limit");
            if reading.complete {
                let status = if met { Status::Done } else { Status::NotDone };
                return Day::new(status, over_limit, value);
            }
            if matches!(check.threshold, Threshold::AtLeast) && met {
                return Day::new(Status::Done, None, value);
            }
            if over {
                return Day::new(Status::NotDone, over_limit, value);
            }
        }
        if today {
            if check.source.is_screen() {
                return Day::new(Status::InProgress, None, Some(value.unwrap_or(0.0)));
            }
            return Day::plain(Status::Open);
        }
        if day == self.today - 1 {
            return Day::new(Status::Waiting, Some("waiting_for_data"), value);
        }
        let reason = if reading.received {
            "data_incomplete"
        } else {
            "no_data"
        };
        Day::new(Status::NotDone, Some(reason), value)
    }

    /// Stretches of days under one kind of period: (kind, first day, last day before the kind
    /// changes, None for the stretch still in force).
    fn segments(&self, last: i32) -> Vec<(Kind, i32, Option<i32>)> {
        if last < self.first_day {
            return Vec::new();
        }
        let mut bounds: Vec<(Kind, i32)> = Vec::new();
        for (index, rule) in self.rules.iter().enumerate() {
            let start = if index == 0 {
                self.first_day
            } else {
                rule.starts_on.max(self.first_day)
            };
            match bounds.last().copied() {
                // Both versions start on the first day: the later one is the one in force.
                Some((_, known)) if known >= start => {
                    let at = bounds.len() - 1;
                    bounds[at].0 = rule.kind;
                    if at > 0 && bounds[at - 1].0 == rule.kind {
                        bounds.pop();
                    }
                }
                Some((kind, _)) if kind == rule.kind => {}
                _ => bounds.push((rule.kind, start)),
            }
        }
        bounds
            .iter()
            .enumerate()
            .take_while(|(_, (_, start))| *start <= last)
            .map(|(index, (kind, start))| {
                (*kind, *start, bounds.get(index + 1).map(|next| next.1 - 1))
            })
            .collect()
    }

    /// `domain.habits.periods`.
    fn periods(&self, last: i32, since: Option<i32>) -> Vec<Period> {
        let mut out = Vec::new();
        for (kind, mut start, rule_end) in self.segments(last) {
            if let Some(since) = since {
                if rule_end.is_some_and(|end| end < since) {
                    continue;
                }
                start = start.max(kind.bucket(since).0);
            }
            let stop = rule_end.map_or(last, |end| end.min(last));
            let mut cursor = start;
            while cursor <= stop {
                let (bucket_start, bucket_end) = kind.bucket(cursor);
                let end = rule_end.map_or(bucket_end, |rule_end| bucket_end.min(rule_end));
                if let Some(period) =
                    self.period(kind, cursor, end, i64::from(bucket_end - bucket_start + 1))
                {
                    out.push(period);
                }
                cursor = end + 1;
            }
        }
        out
    }

    /// One period; None for a daily habit's day that is not scheduled.
    fn period(&self, kind: Kind, start: i32, end: i32, length: i64) -> Option<Period> {
        let (mut done, mut open, mut waiting) = (0, 0, false);
        for day in start..=end {
            match self.day(day).status {
                Status::NotScheduled if kind == Kind::Day => return None,
                Status::Frozen => continue,
                Status::Done => done += 1,
                Status::Waiting => waiting = true,
                _ => {}
            }
            open += 1;
        }
        let target = if kind == Kind::Day {
            open
        } else {
            // ceil(times × open days ÷ days in the period)
            (self.rule_on(end).times * open + length - 1).div_euclid(length)
        };
        let state = if start > self.today {
            State::Upcoming
        } else if target == 0 {
            State::Frozen
        } else if done >= target {
            State::Kept
        } else if end >= self.today {
            State::Running
        } else if waiting {
            State::Waiting
        } else {
            State::Missed
        };
        Some(Period {
            kind,
            start,
            end,
            target,
            done,
            state,
        })
    }

    /// `domain.habits.period_target`.
    fn target(&self, periods: &[Period], start: i32, end: i32, today: i32) -> Option<TargetRow> {
        let (mut done, mut target, mut expected, mut left, mut extra) = (0, 0, 0, 0, 0);
        let mut kind = None;
        for period in periods {
            let counts = if period.kind == Kind::Month {
                period.end >= start && period.start <= end
            } else {
                start <= period.end && period.end <= end
            };
            if period.target <= 0 || !counts {
                continue;
            }
            kind = Some(period.kind);
            let got = period.done.min(period.target);
            extra += period.done - got;
            target += period.target;
            done += got;
            let (mut possible, mut open, mut gone) = (0, 0, 0);
            for day in period.start..=period.end {
                let status = self.day(day).status;
                possible += i64::from(status.still_possible());
                if status != Status::Frozen {
                    open += 1;
                    gone += i64::from(day < today && status != Status::Waiting);
                }
            }
            left += possible.min(period.target - got);
            if open > 0 {
                expected += period.target * gone / open;
            }
        }
        let pace = if done >= target {
            "kept"
        } else if left == 0 {
            "missed"
        } else if done >= expected {
            "on_track"
        } else {
            "behind"
        };
        Some((kind?.name(), done, target, expected, left, pace, extra))
    }
}

impl Check {
    /// Bedtime compares on an evening-to-morning scale, so 00:40 is later than 23:30.
    fn passes(&self, value: f64) -> bool {
        let (value, limit) = if self.source == Source::Bedtime {
            (evening(value), evening(self.limit))
        } else {
            (value, self.limit)
        };
        match self.threshold {
            Threshold::AtLeast => value >= limit,
            Threshold::AtMost => value <= limit,
            Threshold::Before => value < limit,
            Threshold::After => value > limit,
        }
    }
}

fn evening(minute: f64) -> f64 {
    (minute - EVENING_SCALE_START).rem_euclid(1440.0)
}

fn row(day: i32, result: Day) -> DayRow {
    (day, result.status.name(), result.reason, result.value)
}

fn parse_rule(row: &RuleRow, feeds: Option<&Feeds>) -> PyResult<Rule> {
    let (starts_on, frequency, check, weekdays, times, source, reference, threshold, value) = row;
    let (kind, picks_days) = match &**frequency {
        "every_day" => (Kind::Day, false),
        "specific_days" => (Kind::Day, true),
        "times_a_week" => (Kind::Week, false),
        "times_a_month" => (Kind::Month, false),
        other => {
            return Err(PyValueError::new_err(format!(
                "unknown frequency {other:?}"
            )))
        }
    };
    let mut mask = 0;
    for day in weekdays.iter().flatten() {
        if !(1..=7).contains(day) {
            return Err(PyValueError::new_err(format!("unknown weekday {day}")));
        }
        mask |= 1 << day;
    }
    let check = match &**check {
        "manual" => None,
        "data" => {
            let (Some(source), Some(threshold), Some(limit)) = (source, threshold, value) else {
                return Err(PyValueError::new_err(
                    "a data rule needs a source, a threshold, and a value",
                ));
            };
            let source = Source::parse(source)?;
            let slug = reference.as_deref().unwrap_or("");
            Some(Check {
                source,
                reference: feeds.and_then(|feeds| match source {
                    Source::ScreenCategory => feeds.category(slug),
                    Source::ScreenApp => feeds.app(slug),
                    _ => None,
                }),
                threshold: match &**threshold {
                    "at_least" => Threshold::AtLeast,
                    "at_most" => Threshold::AtMost,
                    "before" => Threshold::Before,
                    "after" => Threshold::After,
                    other => {
                        return Err(PyValueError::new_err(format!(
                            "unknown threshold {other:?}"
                        )))
                    }
                },
                limit: *limit,
            })
        }
        other => return Err(PyValueError::new_err(format!("unknown check {other:?}"))),
    };
    Ok(Rule {
        starts_on: *starts_on,
        kind,
        weekdays: picks_days.then_some(mask),
        times: times.unwrap_or(0),
        check,
    })
}
