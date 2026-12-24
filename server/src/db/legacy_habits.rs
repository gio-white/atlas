//! Turns a habit from before schema 15 into today's model, for the upgrade and for importing an
//! old export, so both give the same result. Such a habit read a metric against a target. It
//! becomes its first rule plus the days it was Done; its skips and pauses become freezes.
//!
//! Only a daily habit on a screen app's minutes can be read from data, so it reads that app.
//! Everything else is ticked by you, with one Done mark per day the old rule met:
//!
//! - check: a day with a yes;
//! - quit: a day with no slip;
//! - count or duration, daily: a day whose total met the target (nothing logged counts as 0);
//! - count or duration, weekly or monthly "at least": a day with anything logged;
//! - weekly or monthly "at most" or "exactly": a day on which the period's running total was
//!   still within the target. "N times" cannot express a ceiling, so it becomes a daily habit.
//!
//! Today counts only when the answer is already certain: a tick, or an "at least" already met.

use std::collections::HashMap;

use super::names::*;
use crate::base::{Day, Instant, Period, sum};

#[derive(Clone, Debug)]
pub struct LegacyHabit {
    /// check, count, duration, or quit.
    pub kind: String,
    pub period: Period,
    pub comparator: Comparator,
    pub target: f64,
    pub active_from: Day,
    pub active_to: Option<Day>,
    pub aggregation: Aggregation,
    /// Sorted; empty when every day is due.
    pub weekdays: Vec<i64>,
    pub breaks: Vec<(Day, Day)>,
    pub screen_app: Option<String>,
}

/// What one entry of the habit's metric said.
#[derive(Clone, Copy, Debug)]
pub struct LegacyEntry {
    pub id: i64,
    pub day: Day,
    pub at: Option<Instant>,
    pub created_at: Option<Instant>,
    pub value: Option<f64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct LegacyRule {
    pub frequency: Frequency,
    pub weekdays: Option<Vec<i64>>,
    pub times: Option<i64>,
    /// The screen app it reads, with its threshold and minutes; None when you tick it.
    pub reads: Option<(String, Threshold, f64)>,
}

pub fn convert_legacy_habit(
    habit: &LegacyHabit,
    entries: &[LegacyEntry],
    today: Day,
) -> (LegacyRule, Vec<Day>) {
    let daily = |weekdays: &[i64]| LegacyRule {
        frequency: if weekdays.is_empty() {
            Frequency::EveryDay
        } else {
            Frequency::SpecificDays
        },
        weekdays: (!weekdays.is_empty()).then(|| weekdays.to_vec()),
        times: None,
        reads: None,
    };
    let quit = habit.kind == "quit";
    if let Some(app) = &habit.screen_app
        && habit.period == Period::Day
        && habit.comparator != Comparator::Exactly
        && !quit
    {
        let threshold = if habit.comparator == Comparator::AtLeast {
            Threshold::AtLeast
        } else {
            Threshold::AtMost
        };
        let mut rule = daily(&habit.weekdays);
        rule.reads = Some((app.clone(), threshold, habit.target));
        return (rule, Vec::new());
    }
    let rule = if quit {
        daily(&[])
    } else if habit.period == Period::Day {
        daily(&habit.weekdays)
    } else if habit.comparator != Comparator::AtLeast {
        daily(&[])
    } else {
        let (frequency, most) = if habit.period == Period::Week {
            (Frequency::TimesAWeek, 7)
        } else {
            (Frequency::TimesAMonth, 31)
        };
        LegacyRule {
            frequency,
            weekdays: None,
            times: Some((habit.target.ceil() as i64).clamp(1, most)),
            reads: None,
        }
    };
    let done = done_days(habit, &rule, entries, today);
    (rule, done)
}

fn done_days(
    habit: &LegacyHabit,
    rule: &LegacyRule,
    entries: &[LegacyEntry],
    today: Day,
) -> Vec<Day> {
    let mut by_day: HashMap<Day, Vec<LegacyEntry>> = HashMap::new();
    for entry in entries {
        by_day.entry(entry.day).or_default().push(*entry);
    }
    let last = habit.active_to.map_or(today, |end| end.min(today));
    let ceiling = rule.frequency == Frequency::EveryDay && habit.period != Period::Day;
    let mut period_totals: HashMap<Day, f64> = HashMap::new();
    let mut done = Vec::new();
    for day in habit.active_from.to(last) {
        let value = by_day
            .get(&day)
            .and_then(|entries| roll_up(entries, habit.aggregation));
        let total = period_totals.entry(habit.period.around(day).0).or_default();
        *total += value.unwrap_or(0.0);
        let due = rule
            .weekdays
            .as_ref()
            .is_none_or(|days| days.contains(&day.weekday().into()));
        let on_break = habit
            .breaks
            .iter()
            .any(|(start, end)| (*start..=*end).contains(&day));
        let met = if ceiling {
            within(*total, habit) && day != today
        } else {
            day_met(habit, value, day == today)
        };
        if due && !on_break && met {
            done.push(day);
        }
    }
    done
}

fn day_met(habit: &LegacyHabit, value: Option<f64>, today: bool) -> bool {
    let amount = value.unwrap_or(0.0);
    if habit.kind == "quit" {
        return !today && amount <= 0.0;
    }
    if habit.kind == "check" || habit.period != Period::Day {
        return amount > 0.0;
    }
    if habit.comparator == Comparator::AtLeast {
        return value.is_some_and(|value| value >= habit.target);
    }
    !today && within(amount, habit)
}

fn within(total: f64, habit: &LegacyHabit) -> bool {
    if habit.comparator == Comparator::Exactly {
        total == habit.target
    } else {
        total <= habit.target
    }
}

fn roll_up(entries: &[LegacyEntry], aggregation: Aggregation) -> Option<f64> {
    if aggregation == Aggregation::Last {
        return entries
            .iter()
            .max_by_key(|entry| (entry.at, entry.created_at, entry.id))
            .and_then(|entry| entry.value);
    }
    let values: Vec<f64> = entries.iter().filter_map(|entry| entry.value).collect();
    if values.is_empty() {
        return None;
    }
    let total = sum(values.iter().copied());
    Some(match aggregation {
        Aggregation::Mean => total / values.len() as f64,
        Aggregation::Max => values.into_iter().fold(f64::MIN, f64::max),
        Aggregation::Min => values.into_iter().fold(f64::MAX, f64::min),
        _ => total,
    })
}
