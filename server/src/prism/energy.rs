//! How charged you are in the morning, out of 100: last night, the week's sleep, and your body
//! against its own last four weeks (docs/domain/prism.md). It is worked out only; nothing sets it.

use std::collections::BTreeMap;

use serde::Serialize;

use crate::base::*;
use crate::db::*;
use crate::habits::{SleepGoal, sleep_goal};
use crate::health::by_day;
use crate::sleep::nights;

/// What is usual for you is the average of the days before, over this many.
const USUAL_DAYS: i32 = 28;
/// Fewer days than this say nothing about what is usual.
const USUAL_LEAST: usize = 14;
/// What your usual scores, and what a usual day's difference from it is worth.
const USUAL_SCORE: f64 = 75.0;
const USUAL_SPREAD: f64 = 15.0;
const RECENT_DAYS: i32 = 3;
const WEEK: i32 = 7;
/// Going to bed this much off your usual time costs nothing.
const BEDTIME_SLACK: f64 = 15.0;

names! {
    PartKind {
        HeartRateVariability = "heart_rate_variability",
        LastNight = "last_night",
        RestingHeartRate = "resting_heart_rate",
        WeekSleep = "week_sleep",
        Bedtime = "bedtime",
        RecentEffort = "recent_effort",
    }
}

impl PartKind {
    /// Its share of the level when every part is known. The heart weighs most: after a long night
    /// in bed with a fever, sleep alone would call you rested.
    fn weight(self) -> f64 {
        match self {
            Self::HeartRateVariability => 30.0,
            Self::LastNight => 25.0,
            Self::RestingHeartRate => 20.0,
            Self::WeekSleep => 15.0,
            Self::Bedtime | Self::RecentEffort => 5.0,
        }
    }
}

type Days = BTreeMap<Day, f64>;

/// The body's figures by day.
#[derive(Default)]
pub struct Body {
    asleep: Days,
    /// What a full night is.
    goal: SleepGoal,
    /// Minutes from midnight, below 0 before it.
    bedtime: Days,
    variability: Days,
    resting: Days,
    steps: Days,
}

#[derive(Debug, Serialize)]
pub struct Part {
    kind: PartKind,
    /// 0 to 100.
    score: f64,
    /// Its share of the level, 0 to 1, once parts that are not known are left out.
    share: f64,
    value: f64,
    /// What it is compared with: your usual, or what a full night takes.
    usual: f64,
}

#[derive(Serialize)]
pub struct Energy {
    as_of: Day,
    /// None without last night's sleep.
    pub level: Option<f64>,
    parts: Vec<Part>,
    /// The parts there is not enough data for yet.
    missing: Vec<PartKind>,
}

impl Body {
    /// What the levels of the days from `first` to `last` need.
    pub fn load(store: &Store<'_>, first: Day, last: Day) -> Result<Self> {
        let from = first - USUAL_DAYS;
        let nights = nights(store, from, last)?;
        let read = |kind| by_day(store, kind, from, last);
        Ok(Self {
            asleep: (nights
                .iter()
                .map(|(day, night)| (*day, night.asleep_minutes)))
            .collect(),
            goal: sleep_goal(store)?,
            bedtime: (nights.iter().map(|(day, night)| (*day, night.bed_offset))).collect(),
            variability: read(HealthKind::HeartRateVariability)?,
            resting: read(HealthKind::RestingHeartRate)?,
            steps: read(HealthKind::Steps)?,
        })
    }

    pub fn energy(&self, day: Day) -> Energy {
        let found = PartKind::ALL
            .iter()
            .map(|kind| (*kind, self.part(*kind, day)));
        let (known, missing): (Vec<_>, Vec<_>) = found.partition(|(_, part)| part.is_some());
        let all = sum(known.iter().map(|(kind, _)| kind.weight()));
        let parts: Vec<Part> = known
            .into_iter()
            .filter_map(|(kind, part)| {
                let (score, value, usual) = part?;
                Some(Part {
                    kind,
                    score: fixed(score, 1),
                    share: fixed(kind.weight() / all, 3),
                    value: fixed(value, 1),
                    usual: fixed(usual, 1),
                })
            })
            .collect();
        let slept = self.asleep.contains_key(&day);
        let level = sum(parts.iter().map(|part| part.score * part.kind.weight())) / all;
        Energy {
            as_of: day,
            level: slept.then(|| fixed(level, 1)),
            parts: if slept { parts } else { vec![] },
            missing: missing.into_iter().map(|(kind, _)| kind).collect(),
        }
    }

    /// A part's score, its value, and what that is compared with.
    fn part(&self, kind: PartKind, day: Day) -> Option<(f64, f64, f64)> {
        let out_of_100 = |score: f64| score.clamp(0.0, 100.0);
        match kind {
            PartKind::HeartRateVariability => against_usual(&self.variability, day, 1.0),
            PartKind::RestingHeartRate => against_usual(&self.resting, day, -1.0),
            PartKind::LastNight => {
                let asleep = *self.asleep.get(&day)?;
                let goal = self.goal.on(day);
                Some((out_of_100(100.0 * asleep / goal), asleep, goal))
            }
            PartKind::WeekSleep => {
                let asleep = mean(&between(&self.asleep, day - (WEEK - 1), day))?;
                let goal = self.goal.on(day);
                Some((out_of_100(100.0 * asleep / goal), asleep, goal))
            }
            PartKind::Bedtime => {
                let (now, usual) = (*self.bedtime.get(&day)?, usual(&self.bedtime, day)?);
                let off = ((now - usual).abs() - BEDTIME_SLACK).max(0.0);
                Some((out_of_100(100.0 - off), now, usual))
            }
            PartKind::RecentEffort => {
                let recent = mean(&between(&self.steps, day - RECENT_DAYS, day - 1))?;
                let usual = usual(&self.steps, day).filter(|usual| *usual > 0.0)?;
                let over = (recent / usual - 1.0).max(0.0);
                Some((out_of_100(100.0 - 100.0 * over), recent, usual))
            }
        }
    }
}

fn between(days: &Days, first: Day, last: Day) -> Vec<f64> {
    days.range(first..=last).map(|(_, value)| *value).collect()
}

fn usual_days(days: &Days, day: Day) -> Option<Vec<f64>> {
    let before = between(days, day - USUAL_DAYS, day - 1);
    (before.len() >= USUAL_LEAST).then_some(before)
}

fn usual(days: &Days, day: Day) -> Option<f64> {
    mean(&usual_days(days, day)?)
}

/// 75 at your usual, 15 more or less for each step of how much it usually varies. `better` is 1
/// when more is better and -1 when less is.
fn against_usual(days: &Days, day: Day, better: f64) -> Option<(f64, f64, f64)> {
    let now = *days.get(&day)?;
    let before = usual_days(days, day)?;
    let usual = mean(&before)?;
    let squares: Vec<f64> = before.iter().map(|value| (value - usual).powi(2)).collect();
    let spread = mean(&squares)?.sqrt();
    let steps = match spread > 0.0 {
        true => (now - usual) / spread,
        false => now - usual,
    };
    let score = (USUAL_SCORE + better * USUAL_SPREAD * steps).clamp(0.0, 100.0);
    Some((score, now, usual))
}

#[cfg(test)]
mod tests {
    use super::*;

    const TODAY: Day = Day(20_000);

    /// Four weeks that go up and down by 2 around `usual`, and `now` today.
    fn days(usual: f64, now: f64) -> Days {
        let before = (1..=USUAL_DAYS).map(|ago| (TODAY - ago, usual + f64::from(ago % 2 * 4 - 2)));
        before.chain([(TODAY, now)]).collect()
    }

    fn body(asleep: f64, variability: f64, resting: f64) -> Body {
        Body {
            asleep: days(asleep, asleep),
            goal: SleepGoal::default(),
            bedtime: days(-20.0, -20.0),
            variability: days(50.0, variability),
            resting: days(58.0, resting),
            steps: days(8000.0, 8000.0),
        }
    }

    fn level(body: &Body) -> f64 {
        body.energy(TODAY).level.unwrap()
    }

    #[test]
    fn a_usual_day_after_a_full_night() {
        // The heart's half is 75, the rest 100.
        assert_eq!(level(&body(482.0, 50.0, 58.0)), 87.5);
    }

    #[test]
    fn a_long_night_does_not_hide_a_tired_heart() {
        let ill = body(500.0, 42.0, 64.0);
        assert!(level(&ill) < 65.0, "{}", level(&ill));
        let short = body(360.0, 50.0, 58.0);
        assert!(level(&short) < level(&body(480.0, 50.0, 58.0)));
    }

    #[test]
    fn a_full_night_is_your_sleep_goal() {
        let mut night = body(450.0, 50.0, 58.0);
        assert_eq!(level(&night), 87.5);
        night.goal = SleepGoal::from([(TODAY, 500.0)]);
        let energy = night.energy(TODAY);
        let last = energy
            .parts
            .iter()
            .find(|part| part.kind == PartKind::LastNight);
        assert_eq!(
            last.map(|part| (part.score, part.usual)),
            Some((90.0, 500.0))
        );
    }

    #[test]
    fn what_is_missing_is_left_out_and_named() {
        let mut only_sleep = body(480.0, 50.0, 58.0);
        only_sleep.variability.clear();
        only_sleep.resting = Days::from([(TODAY, 58.0)]);
        only_sleep.steps.clear();
        let energy = only_sleep.energy(TODAY);
        let missing = [
            PartKind::HeartRateVariability,
            PartKind::RestingHeartRate,
            PartKind::RecentEffort,
        ];
        assert_eq!(energy.missing, missing);
        assert!((sum(energy.parts.iter().map(|part| part.share)) - 1.0).abs() < 0.002);
        assert!(energy.level.unwrap() > 95.0);
    }

    #[test]
    fn no_night_no_level() {
        let mut awake = body(480.0, 50.0, 58.0);
        awake.asleep.remove(&TODAY);
        let energy = awake.energy(TODAY);
        assert_eq!(energy.level, None);
        assert!(energy.parts.is_empty());
        assert_eq!(energy.missing, [PartKind::LastNight]);
    }
}
