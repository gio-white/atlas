//! Screen-time caps: a target on the minutes of each day, week, or month ("Bad apps at most
//! 1h 30m a day"). Each period is met or missed; streaks and adherence count periods.

use std::collections::HashMap;

use serde::Serialize;

use super::{Spell, apps};
use crate::base::*;
use crate::db::*;

#[derive(Serialize)]
pub struct CapStatus {
    slug: String,
    pub name: String,
    pub target_kind: BudgetTarget,
    pub target_slug: String,
    period: Period,
    target_value: f64,
    comparator: Comparator,
    current_value: Option<f64>,
    pub satisfied: bool,
    pub scheduled: bool,
    current_streak: u32,
    longest_streak: u32,
    /// The share of finished periods that were met.
    adherence: Option<f64>,
    as_of: Day,
}

fn met(comparator: Comparator, target: f64, value: Option<f64>) -> bool {
    match (comparator, value) {
        (Comparator::AtMost, None) => true,
        (_, None) => false,
        (Comparator::AtLeast, Some(value)) => value >= target,
        (Comparator::AtMost, Some(value)) => value <= target,
        (Comparator::Exactly, Some(value)) => value == target,
    }
}

/// Every cap on `as_of`. Reads back to the first day of the oldest one.
pub fn cap_statuses(store: &Store<'_>, as_of: Day) -> Result<Vec<CapStatus>> {
    let caps: Vec<ScreenBudget> = store.rows("ORDER BY slug", [])?;
    let first = |cap: &ScreenBudget| cap.period.around(cap.active_from.min(as_of)).0;
    let Some(start) = caps.iter().map(first).min() else {
        return Ok(Vec::new());
    };
    let mut by_app: HashMap<i64, Vec<(Day, f64)>> = HashMap::new();
    for Spell { app, days, .. } in super::spells(store, start, as_of)? {
        by_app.entry(app.id).or_default().extend(days);
    }
    let apps = apps(store, false)?;
    Ok(caps
        .into_iter()
        .map(|cap| {
            let minutes = apps
                .iter()
                .filter(|app| match cap.target_kind {
                    BudgetTarget::Total => true,
                    BudgetTarget::Judgment => app.judgment.word() == cap.target_slug,
                    BudgetTarget::Category => app.category == cap.target_slug,
                })
                .filter_map(|app| by_app.get(&app.id))
                .flatten()
                .copied();
            status(&cap, minutes, as_of)
        })
        .collect())
}

fn status(cap: &ScreenBudget, minutes: impl Iterator<Item = (Day, f64)>, as_of: Day) -> CapStatus {
    let mut periods: HashMap<Day, Vec<f64>> = HashMap::new();
    for (day, minutes) in minutes.filter(|(day, _)| *day <= as_of) {
        periods
            .entry(cap.period.around(day).0)
            .or_default()
            .push(minutes);
    }
    let value = |start: Day| periods.get(&start).map(|parts| sum(parts.iter().copied()));
    let is_met = |start: Day| met(cap.comparator, cap.target_value, value(start));

    let (now, now_end) = cap.period.around(as_of);
    let counted = |start: Day, end: Day| {
        end >= cap.active_from && cap.active_to.is_none_or(|last| start <= last) && start <= as_of
    };
    let (mut run, mut longest, mut kept, mut judged) = (0, 0, 0, 0);
    let (mut start, mut end) = cap.period.around(cap.active_from);
    while as_of >= cap.active_from && counted(start, end) {
        let met = is_met(start);
        if met {
            run += 1;
            longest = longest.max(run);
        } else if start != now || cap.comparator == Comparator::AtMost {
            // A period under way can still be met, unless it is a ceiling already crossed.
            run = 0;
        }
        if end < as_of {
            judged += 1;
            kept += u32::from(met);
        }
        (start, end) = cap.period.around(end + 1);
    }
    CapStatus {
        current_value: value(now),
        satisfied: is_met(now),
        scheduled: counted(now, now_end),
        current_streak: run,
        longest_streak: longest,
        adherence: (judged > 0).then(|| f64::from(kept) / f64::from(judged)),
        slug: cap.slug.clone(),
        name: cap.name.clone(),
        target_kind: cap.target_kind,
        target_slug: cap.target_slug.clone(),
        period: cap.period,
        target_value: cap.target_value,
        comparator: cap.comparator,
        as_of,
    }
}
