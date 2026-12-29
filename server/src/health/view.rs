//! The Health page's figures: each day's readings, their average, and where yours usually fall.
//! docs/domain/health.md

use std::collections::BTreeMap;

use serde::Serialize;

use crate::app::{Route, get};
use crate::base::*;
use crate::db::*;
use crate::sleep::{Night, nights};

/// Your usual is read from this many days before the one asked for, once so many have a reading.
const USUAL_DAYS: i32 = 30;
const USUAL_LEAST: usize = 7;
/// How many standard deviations it reaches to each side of the average: about nine days in ten.
const USUAL_REACH: f64 = 1.6;
/// A steadier sleeper than this would be out of the usual every other night.
const SLEEP_REACH_LEAST: f64 = 15.0;

pub fn routes() -> Vec<Route> {
    vec![get("/health/view", |store, ask| {
        let days = ask.count("days", 30, 1, 366)? as i32;
        let as_of = ask.query("as_of")?.unwrap_or_else(|| store.today());
        json(health_view(store, as_of, days)?)
    })]
}

type Days = BTreeMap<Day, f64>;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
struct Usual {
    low: f64,
    high: f64,
}

/// The newest reading against the oldest of the `USUAL_DAYS` before the day asked for.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
struct Change {
    by: f64,
    /// How many days lie between the two.
    days: i32,
}

#[derive(Debug, PartialEq, Serialize)]
struct Readings {
    /// One per day, oldest first.
    values: Vec<Option<f64>>,
    /// Over the days that are finished.
    average: Option<f64>,
    /// None until there is enough to go by.
    usual: Option<Usual>,
    /// Weight only: where it is going says more than whether it is usual.
    change: Option<Change>,
}

#[derive(Serialize)]
struct FigureView {
    kind: HealthKind,
    #[serde(flatten)]
    readings: Readings,
}

/// The `days` ending on `as_of`.
#[derive(Serialize)]
struct HealthView {
    as_of: Day,
    days: Vec<Day>,
    /// One per day, like the figures' values.
    nights: Vec<Option<Night>>,
    average_asleep: Option<f64>,
    usual_asleep: Option<Usual>,
    /// Only the kinds that ever arrived.
    figures: Vec<FigureView>,
}

fn health_view(store: &Store<'_>, as_of: Day, days: i32) -> Result<HealthView> {
    let start = as_of - (days - 1);
    let from = start.min(as_of - USUAL_DAYS);
    let mut nights = nights(store, from, as_of)?;
    let asleep: Days = nights
        .iter()
        .map(|(day, night)| (*day, night.asleep_minutes))
        .collect();
    let slept: Vec<f64> = asleep.range(start..).map(|(_, value)| *value).collect();

    let mut known: BTreeMap<HealthKind, Days> = store
        .query("SELECT DISTINCT kind FROM health_day", [], |row| row.get(0))?
        .into_iter()
        .map(|kind| (kind, Days::new()))
        .collect();
    let rows: Vec<HealthDay> = store.rows("WHERE day BETWEEN ? AND ?", [from, as_of])?;
    for row in rows {
        known
            .entry(row.kind)
            .or_default()
            .insert(row.day, row.value);
    }
    let today = store.today();
    Ok(HealthView {
        as_of,
        days: start.to(as_of).collect(),
        nights: start.to(as_of).map(|day| nights.remove(&day)).collect(),
        average_asleep: mean(&slept).map(|minutes| fixed(minutes, 0)),
        usual_asleep: usual(&asleep, as_of, 0, SLEEP_REACH_LEAST),
        figures: known
            .into_iter()
            .map(|(kind, all)| FigureView {
                kind,
                readings: readings(kind, all, start, as_of, today),
            })
            .collect(),
    })
}

/// The decimals a figure is shown with. Its range has the same, so a value never reads as inside
/// its range and counts as outside.
fn digits(kind: HealthKind) -> usize {
    match kind {
        HealthKind::BreathingRate | HealthKind::SkinTemperature | HealthKind::Weight => 1,
        _ => 0,
    }
}

fn readings(kind: HealthKind, mut all: Days, start: Day, as_of: Day, today: Day) -> Readings {
    if kind == HealthKind::SkinTemperature {
        // A wrist's own degrees say little: what is shown is how far a night was from its normal.
        let normal = normal_days(&all, as_of).and_then(|before| mean(&before));
        match normal {
            Some(normal) => all.values_mut().for_each(|value| *value -= normal),
            None => all.clear(),
        }
    }
    let digits = digits(kind);
    let finished: Vec<f64> = all
        .range(start..=as_of)
        .filter(|(day, _)| !kind.is_counted() || **day < today)
        .map(|(_, value)| *value)
        .collect();
    Readings {
        values: start
            .to(as_of)
            .map(|day| all.get(&day).map(|value| shown(*value, digits)))
            .collect(),
        average: mean(&finished).map(|value| shown(value, digits)),
        usual: usual(&all, as_of, digits, 0.1_f64.powi(digits as i32)),
        change: (kind == HealthKind::Weight)
            .then(|| change(&all, as_of, digits))
            .flatten(),
    }
}

/// None with less than a week between the two.
fn change(all: &Days, as_of: Day, digits: usize) -> Option<Change> {
    let mut known = all.range(as_of - USUAL_DAYS..=as_of);
    let (first, before) = known.next()?;
    let (last, now) = known.next_back()?;
    let days = last.0 - first.0;
    (days >= 7).then(|| Change {
        // Of the two as they are shown, so the sum adds up.
        by: shown(shown(*now, digits) - shown(*before, digits), digits),
        days,
    })
}

/// Rounded as shown, and never "-0".
fn shown(value: f64, digits: usize) -> f64 {
    fixed(value, digits) + 0.0
}

/// The readings your usual is worked out from. The day itself is not one of them.
fn normal_days(all: &Days, as_of: Day) -> Option<Vec<f64>> {
    let before = all.range(as_of - USUAL_DAYS..as_of);
    let before: Vec<f64> = before.map(|(_, value)| *value).collect();
    (before.len() >= USUAL_LEAST).then_some(before)
}

/// Where most of the days before fall, reaching at least `least` to each side of their average.
fn usual(all: &Days, as_of: Day, digits: usize, least: f64) -> Option<Usual> {
    let before = normal_days(all, as_of)?;
    let middle = mean(&before)?;
    let squares: Vec<f64> = before
        .iter()
        .map(|value| (value - middle).powi(2))
        .collect();
    let reach = (USUAL_REACH * mean(&squares)?.sqrt()).max(least);
    Some(Usual {
        low: shown(middle - reach, digits),
        high: shown(middle + reach, digits),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const TODAY: Day = Day(20_000);

    /// `count` days before today that go up and down by `swing` around `middle`, and `now` today.
    fn days(count: i32, middle: f64, swing: f64, now: f64) -> Days {
        let before = (1..=count).map(|ago| {
            let side = if ago % 2 == 0 { swing } else { -swing };
            (TODAY - ago, middle + side)
        });
        before.chain([(TODAY, now)]).collect()
    }

    fn read(kind: HealthKind, all: Days) -> Readings {
        readings(kind, all, TODAY - 6, TODAY, TODAY)
    }

    #[test]
    fn your_usual_is_where_most_days_before_fall() {
        let heart = read(HealthKind::RestingHeartRate, days(30, 54.0, 2.0, 70.0));
        // 1.6 times 2 each side, and today's 70 moves nothing.
        assert_eq!(
            heart.usual,
            Some(Usual {
                low: 51.0,
                high: 57.0
            })
        );
        assert_eq!(heart.values.last(), Some(&Some(70.0)));
    }

    #[test]
    fn a_week_of_readings_is_needed() {
        let usual = |count| read(HealthKind::RestingHeartRate, days(count, 54.0, 1.0, 54.0)).usual;
        assert_eq!(usual(6), None);
        assert!(usual(7).is_some());
    }

    #[test]
    fn a_steady_figure_still_has_some_room() {
        let breathing = read(HealthKind::BreathingRate, days(30, 14.5, 0.0, 14.5));
        let usual = breathing.usual.unwrap();
        assert!(usual.low < usual.high, "{usual:?}");
        assert!(usual.low <= 14.5 && 14.5 <= usual.high, "{usual:?}");
    }

    #[test]
    fn weight_says_where_it_is_going() {
        let weight = |all| read(HealthKind::Weight, all).change;
        let by = |by, days| Some(Change { by, days });
        let steady = Days::from([(TODAY - 40, 80.0), (TODAY - 28, 74.3), (TODAY - 1, 73.7)]);
        assert_eq!(weight(steady), by(-0.6, 27));
        assert_eq!(weight(Days::from([(TODAY - 6, 74.0), (TODAY, 73.0)])), None);
        assert_eq!(weight(Days::from([(TODAY, 73.0)])), None);
        let heart = days(30, 54.0, 2.0, 50.0);
        assert_eq!(read(HealthKind::RestingHeartRate, heart).change, None);
    }

    #[test]
    fn today_is_not_finished() {
        let steps = read(HealthKind::Steps, days(6, 8000.0, 0.0, 100.0));
        assert_eq!(steps.average, Some(8000.0));
        let weight = read(HealthKind::Weight, days(6, 70.0, 0.0, 77.0));
        assert_eq!(weight.average, Some(71.0));
    }

    #[test]
    fn skin_temperature_is_the_difference_from_your_own() {
        let skin = read(HealthKind::SkinTemperature, days(30, 35.0, 0.2, 35.5));
        assert_eq!(skin.values.last(), Some(&Some(0.5)));
        assert_eq!(
            skin.usual,
            Some(Usual {
                low: -0.3,
                high: 0.3
            })
        );
        let unknown = read(HealthKind::SkinTemperature, days(3, 35.0, 0.2, 35.5));
        assert_eq!(unknown.values, [None; 7]);
        assert_eq!(unknown.average, None);
    }
}
