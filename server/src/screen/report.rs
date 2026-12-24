//! What screen time adds up to: one day by app, and a period against the one before.

use std::collections::HashMap;

use serde::Serialize;

use super::caps::{CapStatus, cap_statuses};
use super::{AppInfo, Spell, apps, spells};
use crate::base::*;
use crate::db::*;

const TREND_WEEKS: i32 = 8;

names! {
    ScoreBand { Good = "good", Ok = "ok", Poor = "poor" }
    InsightKind {
        WeekendSpike = "weekend_spike", WasteShare = "waste_share", LateNight = "late_night",
        Improving = "improving", Sequence = "sequence", Budget = "budget",
    }
}

#[derive(Clone, Copy, Serialize)]
pub struct Totals {
    pub useful: Option<f64>,
    pub waste: Option<f64>,
    pub neutral: Option<f64>,
    pub total: Option<f64>,
}

#[derive(Clone, Serialize)]
pub struct DayBar {
    pub date: Day,
    pub useful: f64,
    pub waste: f64,
    pub neutral: f64,
    pub total: f64,
}

/// One bar per day from `start` to `end`: minutes by judgment and in total.
pub fn daily_bars(spells: &[Spell], start: Day, end: Day) -> Vec<DayBar> {
    let mut bars: Vec<DayBar> = start
        .to(end)
        .map(|date| DayBar {
            date,
            useful: 0.0,
            waste: 0.0,
            neutral: 0.0,
            total: 0.0,
        })
        .collect();
    for spell in spells {
        for (day, minutes) in spell.between(start, end) {
            let bar = &mut bars[(day - start) as usize];
            *match spell.app.judgment {
                ScreenJudgment::Useful => &mut bar.useful,
                ScreenJudgment::Waste => &mut bar.waste,
                ScreenJudgment::Neutral => &mut bar.neutral,
            } += minutes;
        }
    }
    for bar in &mut bars {
        bar.total = sum([bar.useful, bar.waste, bar.neutral]);
    }
    bars
}

/// Minutes from `start` to `end`; None when no session counts toward them.
fn minutes_between_days(spells: &[Spell], start: Day, end: Day) -> Option<f64> {
    spells
        .iter()
        .flat_map(|spell| spell.between(start, end))
        .map(|(_, minutes)| minutes)
        .reduce(|total, minutes| total + minutes)
}

fn plus(total: &mut Option<f64>, minutes: Option<f64>) {
    if let Some(minutes) = minutes {
        *total = Some(total.unwrap_or(0.0) + minutes);
    }
}

// --- One day ---------------------------------------------------------------------------------

#[derive(Serialize)]
struct AppRow {
    slug: String,
    name: String,
    category: String,
    metric: String,
    minutes: Option<f64>,
    archived_at: Option<Instant>,
}

#[derive(Serialize)]
struct CategoryRow {
    slug: String,
    name: String,
    judgment: ScreenJudgment,
    minutes: Option<f64>,
    apps: Vec<AppRow>,
    archived_at: Option<Instant>,
}

#[derive(Serialize)]
struct SessionRow {
    id: i64,
    app: String,
    category: String,
    metric: String,
    occurred_on: Day,
    /// The part of the session on this day.
    minutes: f64,
    note: Option<String>,
}

#[derive(Serialize)]
pub struct ScreenDay {
    as_of: Day,
    categories: Vec<CategoryRow>,
    judgments: Totals,
    sessions: Vec<SessionRow>,
    budgets: Vec<CapStatus>,
}

pub fn screen_day(store: &Store<'_>, as_of: Day) -> Result<ScreenDay> {
    let spells = spells(store, as_of, as_of)?;
    let mut judgments = Totals {
        useful: None,
        waste: None,
        neutral: None,
        total: minutes_between_days(&spells, as_of, as_of),
    };
    let mut by_app: HashMap<i64, Option<f64>> = HashMap::new();
    let mut sessions = Vec::new();
    for spell in &spells {
        for (_, minutes) in spell.between(as_of, as_of) {
            plus(by_app.entry(spell.app.id).or_default(), Some(minutes));
            sessions.push(SessionRow {
                id: spell.id,
                app: spell.app.slug.clone(),
                category: spell.app.category.clone(),
                metric: spell.app.metric.clone(),
                occurred_on: as_of,
                minutes,
                note: spell.note.clone(),
            });
        }
    }
    let mut categories: Vec<CategoryRow> = super::categories(store, false)?
        .into_iter()
        .map(|category| CategoryRow {
            slug: category.slug,
            name: category.name,
            judgment: category.judgment,
            minutes: None,
            apps: Vec::new(),
            archived_at: category.archived_at,
        })
        .collect();
    for app in apps(store, false)? {
        let Some(category) = categories.iter_mut().find(|row| row.slug == app.category) else {
            continue;
        };
        let minutes = by_app.get(&app.id).copied().flatten();
        plus(&mut category.minutes, minutes);
        plus(
            match app.judgment {
                ScreenJudgment::Useful => &mut judgments.useful,
                ScreenJudgment::Waste => &mut judgments.waste,
                ScreenJudgment::Neutral => &mut judgments.neutral,
            },
            minutes,
        );
        category.apps.push(AppRow {
            slug: app.slug,
            name: app.name,
            category: app.category,
            metric: app.metric,
            minutes,
            archived_at: app.archived_at,
        });
    }
    Ok(ScreenDay {
        as_of,
        categories,
        judgments,
        sessions,
        budgets: cap_statuses(store, as_of)?,
    })
}

// --- A period --------------------------------------------------------------------------------

#[derive(Clone, Serialize)]
struct AppShare {
    slug: String,
    name: String,
    category: String,
    category_name: String,
    judgment: ScreenJudgment,
    minutes: f64,
    share: f64,
}

#[derive(Serialize)]
struct CategoryShare {
    slug: String,
    name: String,
    judgment: ScreenJudgment,
    minutes: f64,
    share: f64,
    apps: Vec<AppShare>,
}

#[derive(Serialize)]
struct DeviceShare {
    slug: String,
    name: String,
    minutes: f64,
    share: f64,
}

#[derive(Serialize)]
struct LongestDay {
    date: Day,
    minutes: f64,
}

#[derive(Serialize)]
struct Pair {
    current: f64,
    previous: f64,
}

#[derive(Serialize)]
struct Week {
    week_start: Day,
    daily_average: Option<f64>,
}

#[derive(Serialize)]
struct Insight {
    kind: InsightKind,
    summary: String,
    prescription: String,
}

impl Insight {
    fn new(kind: InsightKind, summary: impl Into<String>, advice: impl Into<String>) -> Self {
        Self {
            kind,
            summary: summary.into(),
            prescription: advice.into(),
        }
    }
}

/// A period up to `as_of` against the same days of the one before.
#[derive(Serialize)]
pub struct Dashboard {
    period: Period,
    as_of: Day,
    range_start: Day,
    range_end: Day,
    previous_start: Day,
    previous_end: Day,
    pub total: Option<f64>,
    pub daily_average: Option<f64>,
    longest_day: Option<LongestDay>,
    pub delta_minutes: Option<f64>,
    pub delta_fraction: Option<f64>,
    /// 100 when all of it is useful, 0 when all is waste; neutral minutes count half.
    pub score: Option<i64>,
    pub score_band: Option<ScoreBand>,
    pub judgments: Totals,
    apps: Vec<AppShare>,
    categories: Vec<CategoryShare>,
    devices: Vec<DeviceShare>,
    daily: Vec<DayBar>,
    comparison: Vec<Pair>,
    /// Minutes by hour: one row for a day, Monday to Sunday for a week, and an average weekday
    /// for a month.
    hours: Vec<Vec<f64>>,
    trend: Vec<Week>,
    insights: Vec<Insight>,
    budgets: Vec<CapStatus>,
    last_recorded_at: Option<Instant>,
}

pub fn dashboard(store: &Store<'_>, as_of: Day, period: Period) -> Result<Dashboard> {
    let mut found = period_figures(store, as_of, period)?;
    found.budgets = cap_statuses(store, as_of)?;
    found.insights.extend(cap_insight(&found.budgets));
    found.last_recorded_at =
        store
            .db
            .query_row("SELECT max(created_at) FROM screen_session", [], |row| {
                row.get(0)
            })?;
    Ok(found)
}

/// The dashboard without its caps, which read back to their first day: what This week compares.
pub fn period_figures(store: &Store<'_>, as_of: Day, period: Period) -> Result<Dashboard> {
    let (start, end) = (period.around(as_of).0, as_of);
    let elapsed = end - start + 1;
    let (previous_start, previous_last) = period.around(start - 1);
    let previous_end = (previous_start + (elapsed - 1)).min(previous_last);
    let this_week = Period::Week.around(as_of).0;
    let trend_start = this_week - 7 * (TREND_WEEKS - 1);

    let spells = spells(store, previous_start.min(trend_start), as_of)?;
    let total = minutes_between_days(&spells, start, end);
    let daily = daily_bars(&spells, start, end);
    let previous = daily_bars(&spells, previous_start, previous_end);
    let previous_total = minutes_between_days(&spells, previous_start, previous_end);
    let of = |part: fn(&DayBar) -> f64| total.map(|_| sum(daily.iter().map(part)));
    let judgments = Totals {
        useful: of(|bar| bar.useful),
        waste: of(|bar| bar.waste),
        neutral: of(|bar| bar.neutral),
        total,
    };
    let score = score(&judgments);
    let apps = app_shares(&spells, start, end, total);
    let (delta_minutes, delta_fraction) = match (total, previous_total) {
        (None, None) => (None, None),
        (now, before) => {
            let (now, before) = (now.unwrap_or(0.0), before.unwrap_or(0.0));
            let change = now - before;
            (Some(change), (before != 0.0).then(|| change / before))
        }
    };
    Ok(Dashboard {
        period,
        as_of,
        range_start: start,
        range_end: end,
        previous_start,
        previous_end,
        total,
        daily_average: total.map(|total| total / f64::from(elapsed)),
        longest_day: longest_day(&daily),
        delta_minutes,
        delta_fraction,
        score,
        score_band: score.map(|score| match score {
            70.. => ScoreBand::Good,
            40.. => ScoreBand::Ok,
            _ => ScoreBand::Poor,
        }),
        judgments,
        categories: category_shares(&apps, total),
        apps,
        devices: device_shares(&spells, start, end, total),
        comparison: daily
            .iter()
            .zip(&previous)
            .map(|(now, before)| Pair {
                current: now.total,
                previous: before.total,
            })
            .collect(),
        hours: hour_grid(&spells, start, end, period),
        trend: (0..TREND_WEEKS)
            .map(|week| {
                let start = trend_start + 7 * week;
                let end = (start + 6).min(as_of);
                Week {
                    week_start: start,
                    daily_average: minutes_between_days(&spells, start, end)
                        .map(|total| total / f64::from(end - start + 1)),
                }
            })
            .collect(),
        insights: insights(&spells, &daily, start, end, &judgments, delta_fraction),
        daily,
        budgets: Vec::new(),
        last_recorded_at: None,
    })
}

fn score(minutes: &Totals) -> Option<i64> {
    let total = minutes.total.filter(|total| *total > 0.0)?;
    let part = |minutes: Option<f64>| minutes.unwrap_or(0.0);
    let good = part(minutes.useful) + 0.5 * part(minutes.neutral);
    Some(rounded(100.0 * good / total))
}

/// The earliest of the longest days.
fn longest_day(daily: &[DayBar]) -> Option<LongestDay> {
    let first = daily
        .iter()
        .reduce(|best, bar| if bar.total > best.total { bar } else { best });
    first.filter(|bar| bar.total > 0.0).map(|bar| LongestDay {
        date: bar.date,
        minutes: bar.total,
    })
}

/// Minutes per key, in the order the keys first come.
fn by_key<'a>(
    spells: &'a [Spell],
    start: Day,
    end: Day,
    key: impl Fn(&'a Spell) -> &'a str,
) -> Vec<(&'a Spell, f64)> {
    let mut places: HashMap<&str, usize> = HashMap::new();
    let mut found: Vec<(&Spell, f64)> = Vec::new();
    for spell in spells {
        let minutes = sum(spell.between(start, end).map(|(_, minutes)| minutes));
        if minutes > 0.0 {
            let place = *places.entry(key(spell)).or_insert(found.len());
            match found.get_mut(place) {
                Some((_, total)) => *total += minutes,
                None => found.push((spell, minutes)),
            }
        }
    }
    found
}

/// Most minutes first, then by slug.
fn rank<T>(rows: &mut [T], of: impl Fn(&T) -> (f64, &str)) {
    rows.sort_by(|a, b| {
        let ((a, a_slug), (b, b_slug)) = (of(a), of(b));
        b.total_cmp(&a).then_with(|| a_slug.cmp(b_slug))
    });
}

fn app_shares(spells: &[Spell], start: Day, end: Day, total: Option<f64>) -> Vec<AppShare> {
    let mut rows: Vec<AppShare> = by_key(spells, start, end, |spell| &spell.app.slug)
        .into_iter()
        .map(|(spell, minutes)| {
            let app: &AppInfo = &spell.app;
            AppShare {
                slug: app.slug.clone(),
                name: app.name.clone(),
                category: app.category.clone(),
                category_name: app.category_name.clone(),
                judgment: app.judgment,
                minutes,
                share: minutes / total.unwrap_or(minutes),
            }
        })
        .collect();
    rank(&mut rows, |row| (row.minutes, &row.slug));
    rows
}

fn category_shares(apps: &[AppShare], total: Option<f64>) -> Vec<CategoryShare> {
    let mut rows: Vec<CategoryShare> = Vec::new();
    for app in apps {
        match rows.iter_mut().find(|row| row.slug == app.category) {
            Some(row) => row.apps.push(app.clone()),
            None => rows.push(CategoryShare {
                slug: app.category.clone(),
                name: app.category_name.clone(),
                judgment: app.judgment,
                minutes: 0.0,
                share: 0.0,
                apps: vec![app.clone()],
            }),
        }
    }
    for row in &mut rows {
        row.minutes = sum(row.apps.iter().map(|app| app.minutes));
        row.share = row.minutes / total.unwrap_or(row.minutes);
    }
    rank(&mut rows, |row| (row.minutes, &row.slug));
    rows
}

fn device_shares(spells: &[Spell], start: Day, end: Day, total: Option<f64>) -> Vec<DeviceShare> {
    let mut rows: Vec<DeviceShare> = by_key(spells, start, end, |spell| match &spell.device {
        Some((slug, _)) => slug,
        None => "unknown",
    })
    .into_iter()
    .map(|(spell, minutes)| {
        let (slug, name) = spell
            .device
            .clone()
            .unwrap_or_else(|| ("unknown".into(), "Unknown".into()));
        DeviceShare {
            slug,
            name,
            minutes,
            share: minutes / total.unwrap_or(minutes),
        }
    })
    .collect();
    rank(&mut rows, |row| (row.minutes, &row.slug));
    rows
}

fn hour_grid(spells: &[Spell], start: Day, end: Day, period: Period) -> Vec<Vec<f64>> {
    let mut by_day = vec![vec![0.0; 24]; (end - start + 1) as usize];
    for (day, hour, minutes) in spells.iter().flat_map(|spell| &spell.hours) {
        if (start..=end).contains(day) {
            by_day[(*day - start) as usize][*hour] += minutes;
        }
    }
    match period {
        Period::Day => by_day,
        Period::Week => {
            by_day.resize(7, vec![0.0; 24]);
            by_day
        }
        Period::Month => {
            let mut weekdays = vec![vec![0.0; 24]; 7];
            let mut counts = [0.0; 7];
            for (day, hours) in start.to(end).zip(&by_day) {
                let row = (day.weekday() - 1) as usize;
                counts[row] += 1.0;
                for (total, minutes) in weekdays[row].iter_mut().zip(hours) {
                    *total += minutes;
                }
            }
            for (row, count) in weekdays.iter_mut().zip(counts) {
                if count > 0.0 {
                    row.iter_mut().for_each(|total| *total /= count);
                }
            }
            weekdays
        }
    }
}

// --- What stands out -------------------------------------------------------------------------

fn insights(
    spells: &[Spell],
    daily: &[DayBar],
    start: Day,
    end: Day,
    minutes: &Totals,
    delta_fraction: Option<f64>,
) -> Vec<Insight> {
    let mut found = Vec::new();
    let average = |weekend: bool| {
        let totals: Vec<f64> = daily
            .iter()
            .filter(|bar| (bar.date.weekday() >= 6) == weekend)
            .map(|bar| bar.total)
            .collect();
        mean(&totals)
    };
    if let (Some(week), Some(weekend)) = (average(false), average(true))
        && week > 0.0
        && weekend > week * 1.25
    {
        found.push(Insight::new(
            InsightKind::WeekendSpike,
            "Weekend daily average is more than 25% above weekdays.",
            "Set a weekend cap so Saturday and Sunday do not outrun the weekday pace.",
        ));
    }
    if let (Some(waste), Some(total)) = (minutes.waste, minutes.total)
        && total > 0.0
        && waste / total > 0.4
    {
        found.push(Insight::new(
            InsightKind::WasteShare,
            "Waste apps are more than 40% of this period.",
            "Cap the waste category before it becomes the default evening loop.",
        ));
    }
    let (mut timed, mut late) = (0.0, 0.0);
    for (day, hour, minutes) in spells.iter().flat_map(|spell| &spell.hours) {
        if (start..=end).contains(day) {
            timed += minutes;
            if !(5..22).contains(hour) {
                late += minutes;
            }
        }
    }
    if timed > 0.0 && late / timed > 0.2 {
        found.push(Insight::new(
            InsightKind::LateNight,
            "More than 20% of timed minutes fall between 22:00 and 05:00.",
            "Wind down earlier; move late-night sessions before 22:00.",
        ));
    }
    if delta_fraction.is_some_and(|change| change <= -0.1) {
        found.push(Insight::new(
            InsightKind::Improving,
            "This period is at least 10% below the last one.",
            "Keep the current pace — the cut is holding versus last period.",
        ));
    }
    if let Some((from, to)) = usual_handoff(spells, start, end) {
        found.push(Insight::new(
            InsightKind::Sequence,
            format!("The most common handoff is {from} → {to}."),
            format!("Break the {from} → {to} chain; insert a pause before opening {to}."),
        ));
    }
    found
}

/// The two apps most often opened one after the other, within 15 minutes.
fn usual_handoff(spells: &[Spell], start: Day, end: Day) -> Option<(&str, &str)> {
    let mut timed: Vec<(&Spell, Instant, Instant)> = spells
        .iter()
        .filter(|spell| spell.between(start, end).next().is_some())
        .filter_map(|spell| spell.interval.map(|(start, end)| (spell, start, end)))
        .collect();
    timed.sort_by_key(|(_, start, _)| *start);
    let mut pairs: Vec<(&AppInfo, &AppInfo, u32)> = Vec::new();
    for pair in timed.windows(2) {
        let ((left, _, left_end), (right, right_start, _)) = (pair[0], pair[1]);
        let gap = minutes_between(left_end, right_start);
        if !(0.0..=15.0).contains(&gap) || left.app.id == right.app.id {
            continue;
        }
        let known = pairs
            .iter_mut()
            .find(|(from, to, _)| from.id == left.app.id && to.id == right.app.id);
        match known {
            Some((_, _, times)) => *times += 1,
            None => pairs.push((&left.app, &right.app, 1)),
        }
    }
    let first = pairs
        .into_iter()
        .reduce(|best, pair| if pair.2 > best.2 { pair } else { best });
    first.map(|(from, to, _)| (from.name.as_str(), to.name.as_str()))
}

fn cap_insight(caps: &[CapStatus]) -> Option<Insight> {
    let on_waste: Vec<&CapStatus> = caps
        .iter()
        .filter(|cap| {
            cap.target_kind == BudgetTarget::Judgment
                && cap.target_slug == ScreenJudgment::Waste.word()
        })
        .collect();
    if on_waste.is_empty() {
        return Some(Insight::new(
            InsightKind::Budget,
            "No waste cap is set.",
            "Add a waste cap so the dashboard can flag when the ceiling breaks.",
        ));
    }
    let over: Vec<&str> = on_waste
        .iter()
        .filter(|cap| cap.scheduled && !cap.satisfied)
        .map(|cap| cap.name.as_str())
        .collect();
    (!over.is_empty()).then(|| {
        Insight::new(
            InsightKind::Budget,
            format!("{} is over its cap.", over.join(", ")),
            "Lower tonight's waste minutes or raise the cap if it is no longer the right ceiling.",
        )
    })
}
