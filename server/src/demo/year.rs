//! A made-up year for `atlas seed --year`, so Prism has a story to show: a work crunch in spring,
//! a holiday in summer, a goal finished in autumn, and an illness soon after. Everything in it is
//! invented, and the same on every run for the same day.

use serde_json::{Map, json as object};

use super::{stages, utc};
use crate::base::*;
use crate::db::SCHEMA_VERSION;
use crate::prism::{PRESETS, USUAL_DAYS};

const DAYS: i32 = 365;

/// Days ago, the first and the last of each part of the story.
const CRUNCH: (i32, i32) = (293, 245);
const NO_TRACKER: (i32, i32) = (195, 189);
const HOLIDAY: (i32, i32) = (141, 126);
const ILL: (i32, i32) = (48, 42);
/// From this many days ago on, training goes well.
const FITTER: i32 = 111;
const SALES_DONE: i32 = 79;

/// Slug, name, times, how often, chance on a usual day, in the crunch, and on holiday.
type Ticked = (&'static str, &'static str, i64, &'static str, f64, f64, f64);
const TICKED: [Ticked; 8] = [
    ("meditate", "Meditate", 5, "times_a_week", 0.6, 0.25, 0.3),
    (
        "strength-training",
        "Strength training",
        2,
        "times_a_week",
        0.24,
        0.08,
        0.2,
    ),
    (
        "run-with-a-friend",
        "Run with a friend",
        1,
        "times_a_week",
        0.11,
        0.03,
        0.1,
    ),
    (
        "play-the-guitar",
        "Play the guitar",
        3,
        "times_a_week",
        0.36,
        0.1,
        0.1,
    ),
    (
        "something-new",
        "Try something new",
        2,
        "times_a_month",
        0.06,
        0.01,
        0.3,
    ),
    (
        "evening-for-two",
        "Evening for two",
        1,
        "times_a_week",
        0.16,
        0.06,
        0.5,
    ),
    (
        "call-family",
        "Call family",
        2,
        "times_a_week",
        0.3,
        0.16,
        0.2,
    ),
    (
        "see-friends",
        "See friends",
        2,
        "times_a_month",
        0.09,
        0.02,
        0.15,
    ),
];

/// Done on a few days only, so many days ago.
const NOW_AND_THEN: [(&str, &str, &[i32]); 5] = [
    ("medical-check-up", "Medical check-up", &[319]),
    ("dentist", "Dentist", &[341, 115]),
    (
        "budget-check",
        "Budget check",
        &[357, 328, 299, 236, 208, 175, 117, 84, 54, 25],
    ),
    ("trip-away", "A trip away", &[309, 211, 141, 64]),
    (
        "visit-family",
        "Visit family",
        &[355, 302, 231, 168, 98, 29, 2],
    ),
];

/// Minutes awake in a night, about.
const AWAKE: i64 = 18;

/// Numbers that look random and come out the same every time (mulberry32).
struct Chance(u32);

impl Chance {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut mixed = (self.0 ^ (self.0 >> 15)).wrapping_mul(1 | self.0);
        mixed ^= mixed.wrapping_add((mixed ^ (mixed >> 7)).wrapping_mul(61 | mixed));
        f64::from(mixed ^ (mixed >> 14)) / 4_294_967_296.0
    }

    /// Around `middle`, two times out of three within `spread` of it.
    fn around(&mut self, middle: f64, spread: f64) -> f64 {
        let (far, turn) = (self.next(), self.next());
        let size = (-2.0 * (1.0 - far).ln()).sqrt();
        middle + spread * size * (std::f64::consts::TAU * turn).cos()
    }
}

pub fn file(store: &Store<'_>, today: Day) -> Map<String, Value> {
    let mut year = Year {
        today,
        chance: Chance(20_261_227),
    };
    let (habits, trained) = year.habits();
    let (sleep, health, screen) = year.devices(&trained);
    let (tasks, sessions) = year.work();
    let since = |ago: i32| utc(today - ago, 9, 0);
    let goal = |id: i64, title: &str, done: Option<i32>| {
        object!({
            "id": id, "title": title, "position": id - 1,
            "status": if done.is_some() { "completed" } else { "active" },
            "completed_at": done.map(|ago| utc(today - ago, 17, 0)),
            "created_at": since(DAYS - 1), "updated_at": since(DAYS - 1),
        })
    };
    let file = object!({
        "schema_version": SCHEMA_VERSION,
        "metrics": [{
            "slug": "instagram", "origin": "screen", "name": "Instagram",
            "value_type": "duration", "unit": "min", "aggregation": "sum",
            "direction": "lower_is_better",
        }],
        "screen_categories": [{"slug": "social", "name": "Social", "judgment": "waste"}],
        "screen_apps": [{
            "slug": "instagram", "name": "Instagram", "category": "social", "metric": "instagram",
        }],
        "screen_devices": [
            {"slug": "iphone", "name": "iPhone", "complete_through": store.at(today, 0)},
        ],
        "screen_sessions": screen,
        "sleep_sessions": sleep,
        "health_days": health,
        "habits": habits,
        "habit_freezes": [
            {"start_on": today - HOLIDAY.0, "end_on": today - HOLIDAY.1, "reason": "Holiday"},
        ],
        "goals": [goal(1, "Launch the product", None), goal(2, "Learn sales", Some(SALES_DONE))],
        "tasks": tasks,
        "time_blocks": sessions,
        "areas": areas(),
        "area_links": links(),
        "seasons": [
            season("in-balance", year.first()),
            season("lock-in", today - 300),
            season("side-quest", today - 190),
            season("winter-arc", today - 87),
        ],
        "entries": [],
    });
    match file {
        Value::Object(file) => file,
        _ => Map::new(),
    }
}

/// Slug, name, and sub-areas.
const AREAS: [(&str, &str, &[&str]); 5] = [
    ("health", "Health", &["Sleep", "Mind", "Medical care"]),
    ("fitness", "Fitness", &["Movement", "Training"]),
    ("business", "Business", &["Deep work", "Growth", "Money"]),
    ("fun", "Fun", &["Hobbies", "Adventures"]),
    (
        "relationships",
        "Relationships",
        &["Partner", "Family", "Friends"],
    ),
];

/// A preset's season from a day on, as starting it would keep it.
pub fn season(key: &str, starts_on: Day) -> Value {
    let Some(preset) = PRESETS.iter().find(|preset| preset.key == key) else {
        return Value::Null;
    };
    let focus = preset.focus.iter();
    let focus = focus.map(|(area, focus)| object!({"area": area, "focus": focus}));
    object!({
        "preset": key, "name": preset.name, "description": preset.description,
        "starts_on": starts_on, "days": USUAL_DAYS, "focus": focus.collect::<Vec<_>>(),
    })
}

pub fn areas() -> Vec<Value> {
    let row = |(position, (slug, name, sub_areas)): (usize, &(_, _, &[&str]))| object!({"slug": slug, "name": name, "position": position, "sub_areas": sub_areas});
    AREAS.iter().enumerate().map(row).collect()
}

fn links() -> Vec<Value> {
    let mut links = Vec::new();
    let mut add = |area: &str, sub_area: &str, importance: i64, more: Value| {
        let mut link = object!({"area": area, "sub_area": sub_area, "importance": importance});
        for (name, value) in more.as_object().into_iter().flatten() {
            link[name] = value.clone();
        }
        links.push(link);
    };
    let habit = |slug: &str| object!({"habit": slug});
    let rare = |slug: &str, days: i64| object!({"habit": slug, "target": 1, "every_days": days});
    let night = object!({"reading": "asleep_minutes", "target": 450, "every_days": 1});
    add("health", "Sleep", 5, night);
    add("health", "Mind", 2, object!({"reading": "bad_app_minutes"}));
    add("health", "Mind", 2, habit("meditate"));
    add("health", "Medical care", 1, rare("medical-check-up", 365));
    add("health", "Medical care", 1, rare("dentist", 180));
    add("fitness", "Training", 4, habit("strength-training"));
    add("fitness", "Training", 3, habit("run-with-a-friend"));
    add("fitness", "Movement", 3, object!({"reading": "steps"}));
    let launch = object!({"goal_id": 1, "target": 540, "every_days": 7});
    add("business", "Deep work", 5, launch);
    add("business", "Growth", 2, object!({"goal_id": 2}));
    add("business", "Money", 1, habit("budget-check"));
    add("fun", "Adventures", 4, rare("trip-away", 90));
    add("fun", "Hobbies", 3, habit("play-the-guitar"));
    add("fun", "Hobbies", 2, habit("something-new"));
    add("relationships", "Partner", 5, habit("evening-for-two"));
    add("relationships", "Family", 3, habit("call-family"));
    add("relationships", "Family", 2, rare("visit-family", 60));
    add("relationships", "Friends", 3, habit("see-friends"));
    add("relationships", "Friends", 1, habit("run-with-a-friend"));
    links
}

struct Year {
    today: Day,
    chance: Chance,
}

impl Year {
    fn first(&self) -> Day {
        self.today - (DAYS - 1)
    }

    fn all(&self) -> impl DoubleEndedIterator<Item = Day> + use<> {
        self.first().to(self.today)
    }

    fn during(&self, (first, last): (i32, i32), day: Day) -> bool {
        (self.today - first..=self.today - last).contains(&day)
    }

    /// The habits with their ticks, and the days with training.
    fn habits(&mut self) -> (Vec<Value>, Vec<Day>) {
        let (today, first) = (self.today, self.first());
        let mut trained = Vec::new();
        let mut habits = Vec::new();
        let row = |slug: &str, name: &str, rule: Value, done: &[Day]| {
            let mut rule = rule;
            rule["starts_on"] = object!(first);
            rule["check"] = "manual".into();
            let marks = done
                .iter()
                .map(|day| object!({"day": day, "result": "done"}));
            object!({
                "slug": slug, "name": name, "first_day": first, "rules": [rule],
                "marks": marks.collect::<Vec<_>>(),
            })
        };
        for (slug, name, times, frequency, usual, crunch, holiday) in TICKED {
            let sport = ["strength-training", "run-with-a-friend"].contains(&slug);
            let mut done = Vec::new();
            for day in self.all() {
                let chance = if self.during(CRUNCH, day) {
                    crunch
                } else if self.during(HOLIDAY, day) {
                    holiday
                } else if self.during(ILL, day) {
                    if sport { 0.0 } else { usual / 4.0 }
                } else if sport && today - day <= FITTER {
                    usual * 2.0
                } else {
                    usual
                };
                if self.chance.next() < chance {
                    done.push(day);
                }
            }
            if sport {
                trained.extend(&done);
            }
            let rule = object!({"frequency": frequency, "times": times});
            habits.push(row(slug, name, rule, &done));
        }
        for (slug, name, ago) in NOW_AND_THEN {
            let done: Vec<Day> = ago.iter().map(|ago| today - *ago).collect();
            let rule = object!({"frequency": "times_a_month", "times": 1});
            habits.push(row(slug, name, rule, &done));
        }
        (habits, trained)
    }

    /// Nights, daily figures, and screen time.
    fn devices(&mut self, trained: &[Day]) -> (Vec<Value>, Vec<Value>, Vec<Value>) {
        let (mut nights, mut figures, mut screen) = (Vec::new(), Vec::new(), Vec::new());
        // Numbers of their own, so the rest of the year stays as it was.
        let mut sensors = Chance(20_261_229);
        for day in self.all() {
            let crunch = self.during(CRUNCH, day);
            let holiday = self.during(HOLIDAY, day);
            let ill = self.during(ILL, day);
            let fitter = self.today - day <= FITTER;
            let weekend = day.weekday() > 5;
            let pick = |in_crunch, on_holiday, when_ill, usual| match (crunch, holiday, ill) {
                (true, ..) => in_crunch,
                (_, true, _) => on_holiday,
                (.., true) => when_ill,
                _ => usual,
            };
            let bad = self.chance.around(pick(82.0, 40.0, 58.0, 58.0), 22.0);
            screen.push(object!({
                "app": "instagram", "device": "iphone", "minutes": bad.max(5.0).round(),
                "occurred_on": day, "created_at": utc(day, 21, 0),
            }));
            if self.during(NO_TRACKER, day) {
                continue;
            }
            let usual = if weekend { 455.0 } else { 428.0 };
            let asleep = self.chance.around(pick(372.0, 475.0, 500.0, usual), 34.0);
            let asleep = asleep.clamp(230.0, 570.0).round();
            let usual = if weekend { 20.0 } else { -20.0 };
            let bed = self.chance.around(pick(45.0, usual, usual, usual), 26.0);
            let start = day.utc(bed.round() as i64 - 60);
            let end = start.plus_minutes(asleep as i64 + AWAKE);
            nights.push(object!({
                "started_at": start, "ended_at": end, "occurred_on": day, "created_at": end,
                "device": "Watch", "stages": stages(start, end, (self.today - day) as usize),
            }));
            let usual = if fitter { 8900.0 } else { 7600.0 };
            let walked = self
                .chance
                .around(pick(5200.0, 12500.0, 1800.0, usual), 1900.0);
            let sport = if trained.contains(&day) { 1500.0 } else { 0.0 };
            let strain = (450.0 - asleep) / 60.0
                + if ill { 4.0 } else { 0.0 }
                + if trained.contains(&(day - 1)) {
                    0.7
                } else {
                    0.0
                }
                - if fitter { 0.8 } else { 0.0 };
            let resting = self.chance.around(57.0 + strain * 1.1, 1.2);
            let variability = self.chance.around(52.0 - strain * 3.2, 5.0).max(18.0);
            for (kind, value) in [
                ("steps", (walked + sport).max(900.0)),
                ("resting_heart_rate", resting),
                ("heart_rate_variability", variability),
            ] {
                figures.push(object!({"kind": kind, "day": day, "value": value.round()}));
            }
            let active = if trained.contains(&day) { 62.0 } else { 24.0 };
            let active = if ill { 3.0 } else { active };
            let fever = if ill { 1.0 } else { 0.0 };
            for (kind, value) in [
                (
                    "active_minutes",
                    sensors.around(active, 9.0).max(0.0).round(),
                ),
                ("breathing_rate", sensors.around(14.4 + fever * 1.8, 0.35)),
                (
                    "blood_oxygen",
                    sensors.around(96.6 - fever, 0.7).min(100.0).round(),
                ),
                ("skin_temperature", sensors.around(35.1 + fever * 0.9, 0.16)),
            ] {
                figures.push(object!({"kind": kind, "day": day, "value": value}));
            }
            if day.weekday() == 1 || day.weekday() == 5 {
                let gone = f64::from(day - self.first()) / f64::from(DAYS);
                let value = fixed(sensors.around(76.8 - 2.6 * gone, 0.3), 1);
                figures.push(object!({"kind": "weight", "day": day, "value": value}));
            }
        }
        (nights, figures, screen)
    }

    /// The two goals' tasks and the sessions kept on them.
    fn work(&mut self) -> (Vec<Value>, Vec<Value>) {
        let start = utc(self.first(), 9, 0);
        let mut tasks = Vec::new();
        let mut sessions = Vec::new();
        for (goal, title, ended, usual, in_crunch, weekend) in [
            (1, "Build the first version", None, 0.8, 0.97, 0.1),
            (2, "Take the sales course", Some(SALES_DONE), 0.2, 0.03, 0.1),
        ] {
            tasks.push(object!({
                "id": goal, "goal_id": goal, "title": title, "organized_at": start,
                "status": if ended.is_some() { "completed" } else { "in_progress" },
                "started_at": start, "created_at": start, "updated_at": start,
                "completed_at": ended.map(|ago| utc(self.today - ago, 17, 0)),
            }));
            for day in self.all() {
                let over = ended.is_some_and(|ago| day > self.today - ago);
                let crunch = self.during(CRUNCH, day);
                let chance = match (crunch, day.weekday() > 5) {
                    (true, true) if goal == 1 => 0.7,
                    (_, true) => weekend,
                    (true, _) => in_crunch,
                    _ => usual,
                };
                let off = self.during(HOLIDAY, day) || self.during(ILL, day);
                let kept = self.chance.next() < chance;
                let long = self.chance.around(if crunch { 190.0 } else { 125.0 }, 35.0);
                if over || off || !kept || day == self.today {
                    continue;
                }
                let begin = utc(day, if goal == 1 { 9 } else { 17 }, 0);
                let minutes = (long.max(25.0) / 5.0).round() as i64 * 5;
                sessions.push(object!({
                    "id": sessions.len() + 1, "task_id": goal, "status": "completed",
                    "start_at": begin, "end_at": begin.plus_minutes(minutes),
                    "created_at": begin, "updated_at": begin,
                }));
            }
        }
        (tasks, sessions)
    }
}
