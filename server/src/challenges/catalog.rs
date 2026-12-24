//! The challenges Atlas offers. Joining one copies it into a challenge of your own, so changing
//! an entry here never changes a challenge under way.

use std::sync::LazyLock;

use crate::db::*;
use crate::habits::RuleSpec;

pub const AUTHOR: &str = "Atlas";

pub struct Entry {
    pub key: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub badge: &'static str,
    pub difficulty: Difficulty,
    pub days: i32,
    /// Thresholds in percent, from Bronze up.
    pub tiers: &'static [i64],
    pub habits: Vec<EntryHabit>,
    pub totals: Vec<EntryTotal>,
}

/// A habit the challenge asks for. Joining makes it, unless you count one you have.
pub struct EntryHabit {
    pub key: &'static str,
    pub name: &'static str,
    pub time_of_day: TimeOfDay,
    pub rule: RuleSpec,
}

/// A running total: a metric's sum, or, without one, minutes of sessions done.
pub struct EntryTotal {
    pub key: &'static str,
    pub label: &'static str,
    pub target: f64,
    pub metric: Option<EntryMetric>,
}

/// Joining uses your metric with this slug, or makes it.
pub struct EntryMetric {
    pub slug: &'static str,
    pub name: &'static str,
    pub value_type: ValueType,
    pub unit: &'static str,
}

fn every_day(source: HabitSource, threshold: Threshold, value: f64) -> RuleSpec {
    RuleSpec {
        check: HabitCheck::Data,
        source: Some(source),
        threshold: Some(threshold),
        value: Some(value),
        ..RuleSpec::manual(Frequency::EveryDay)
    }
}

pub static CATALOG: LazyLock<Vec<Entry>> = LazyLock::new(|| {
    vec![
        Entry {
            key: "screen-detox",
            title: "Screen detox",
            description: "A week with at most 2 hours of screen time a day.",
            badge: "leaf",
            difficulty: Difficulty::Easy,
            days: 7,
            tiers: &[70, 85, 100],
            habits: vec![EntryHabit {
                key: "screen",
                name: "Screen time at most 2h",
                time_of_day: TimeOfDay::Anytime,
                rule: every_day(HabitSource::ScreenTotal, Threshold::AtMost, 120.0),
            }],
            totals: vec![],
        },
        Entry {
            key: "early-riser",
            title: "Early riser",
            description: "Three weeks of getting up before 7:00.",
            badge: "sunrise",
            difficulty: Difficulty::Normal,
            days: 21,
            tiers: &[70, 85, 100],
            habits: vec![EntryHabit {
                key: "wake",
                name: "Up before 7:00",
                time_of_day: TimeOfDay::Morning,
                rule: every_day(HabitSource::WakeTime, Threshold::Before, 7.0 * 60.0),
            }],
            totals: vec![],
        },
        Entry {
            key: "read-every-day",
            title: "Read every day",
            description: "A month of reading, a little every day.",
            badge: "book",
            difficulty: Difficulty::Normal,
            days: 30,
            tiers: &[70, 80, 90, 100],
            habits: vec![EntryHabit {
                key: "read",
                name: "Read 20 minutes",
                time_of_day: TimeOfDay::Evening,
                rule: RuleSpec::manual(Frequency::EveryDay),
            }],
            totals: vec![],
        },
        Entry {
            key: "move-three-times",
            title: "Move three times a week",
            description: "Four weeks with three workouts each.",
            badge: "run",
            difficulty: Difficulty::Normal,
            days: 28,
            tiers: &[75, 100],
            habits: vec![EntryHabit {
                key: "workout",
                name: "Workout",
                time_of_day: TimeOfDay::Anytime,
                rule: RuleSpec {
                    times: Some(3),
                    ..RuleSpec::manual(Frequency::TimesAWeek)
                },
            }],
            totals: vec![],
        },
        Entry {
            key: "sleep-reset",
            title: "Sleep reset",
            description: "Two weeks in bed by 23:30 with at least 7 hours asleep.",
            badge: "moon",
            difficulty: Difficulty::Hard,
            days: 14,
            tiers: &[60, 80, 90, 100],
            habits: vec![
                EntryHabit {
                    key: "bedtime",
                    name: "In bed by 23:30",
                    time_of_day: TimeOfDay::Evening,
                    rule: every_day(HabitSource::Bedtime, Threshold::Before, 23.5 * 60.0),
                },
                EntryHabit {
                    key: "asleep",
                    name: "Asleep at least 7h",
                    time_of_day: TimeOfDay::Morning,
                    rule: every_day(HabitSource::TimeAsleep, Threshold::AtLeast, 7.0 * 60.0),
                },
            ],
            totals: vec![],
        },
        Entry {
            key: "deep-work-sprint",
            title: "Deep work sprint",
            description: "Twenty hours of focused sessions in two weeks, planned each morning.",
            badge: "bolt",
            difficulty: Difficulty::Hard,
            days: 14,
            tiers: &[60, 80, 100],
            habits: vec![EntryHabit {
                key: "plan",
                name: "A session planned before 12:00",
                time_of_day: TimeOfDay::Morning,
                rule: every_day(HabitSource::SessionsPlanned, Threshold::Before, 12.0 * 60.0),
            }],
            totals: vec![EntryTotal {
                key: "focus",
                label: "Focused sessions",
                target: 20.0 * 60.0,
                metric: None,
            }],
        },
        Entry {
            key: "thousand-pushups",
            title: "1,000 push-ups",
            description: "A thousand push-ups in a month, logged as you go.",
            badge: "flame",
            difficulty: Difficulty::Epic,
            days: 30,
            tiers: &[50, 75, 100],
            habits: vec![],
            totals: vec![EntryTotal {
                key: "pushups",
                label: "Push-ups",
                target: 1000.0,
                metric: Some(EntryMetric {
                    slug: "pushups",
                    name: "Push-ups",
                    value_type: ValueType::Count,
                    unit: "reps",
                }),
            }],
        },
    ]
});
