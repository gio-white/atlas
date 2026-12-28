//! Made-up data for `atlas seed`: four weeks of a life that touches every feature, dated
//! relative to today. It is written as an export file and loaded by the import.

mod year;

use serde_json::{Map, json as object};

use crate::base::*;
use crate::db::SCHEMA_VERSION;
use crate::port;

const HISTORY_DAYS: i32 = 28;
const WORK_DAYS: [i64; 5] = [1, 2, 3, 4, 5];
/// How many days ago doomscrolling won.
const SLIPS: [(i32, &str); 2] = [(23, "Late night feed"), (9, "Couldn't sleep")];

/// Which made-up life to load.
#[derive(Clone, Copy, PartialEq)]
pub enum Demo {
    /// Four weeks that touch every feature.
    Weeks,
    /// A whole year, for Prism.
    Year,
}

/// Loads the demo data and says what it holds. Refuses to mix it into yours.
pub fn load(store: &Store<'_>, today: Day, demo: Demo, replace: bool) -> Result<String> {
    // Every kind of data hangs off one of these, so when they are empty the database is.
    let used = [
        "metric",
        "task",
        "goal",
        "ambition",
        "side_quest",
        "library_title",
        "sleep_session",
        "screen_category",
    ];
    for table in used {
        let sql = format!("SELECT EXISTS (SELECT 1 FROM {table})");
        if !replace
            && store
                .query(&sql, [], |row| row.get::<_, bool>(0))?
                .contains(&true)
        {
            return Err(Error::invalid(
                "database already has data; pass --replace to overwrite",
            ));
        }
    }
    let file = match demo {
        Demo::Weeks => file(store, today),
        Demo::Year => year::file(store, today),
    };
    let counts: Vec<_> = [
        "metrics",
        "habits",
        "entries",
        "screen_categories",
        "screen_apps",
        "screen_devices",
        "screen_sessions",
        "library_topics",
        "library_titles",
        "sleep_sessions",
        "ambitions",
        "goals",
        "milestones",
        "side_quests",
        "chapters",
        "tasks",
        "time_blocks",
        "area_links",
        "seasons",
    ]
    .iter()
    .map(|section| {
        let rows = file.get(*section).and_then(Value::as_array);
        let rows = rows.map_or(0, Vec::len);
        format!("{rows} {}", section.replace('_', " "))
    })
    .collect();
    port::import(store, file, replace)?;
    Ok(format!("seeded demo as of {today}: {}", counts.join(", ")))
}

fn file(store: &Store<'_>, today: Day) -> Map<String, Value> {
    let days = Days {
        first: today + (1 - HISTORY_DAYS),
        today,
    };
    let file = object!({
        "schema_version": SCHEMA_VERSION,
        "metrics": metrics(),
        "habits": habits(&days),
        "habit_freezes": [
            {"start_on": today - 18, "end_on": today - 16, "reason": "Holiday"},
            {
                "habit": "meditated-daily", "start_on": today - 10, "end_on": today - 10,
                "reason": "Travel day",
            },
        ],
        "screen_categories": [
            {"slug": "entertainment", "name": "Entertainment", "judgment": "waste"},
            {"slug": "social", "name": "Social", "judgment": "waste"},
            {"slug": "productivity", "name": "Productivity", "judgment": "useful"},
            {"slug": "learning", "name": "Learning", "judgment": "useful"},
        ],
        "screen_apps": SCREEN_APPS.map(|(slug, name, category, _)| {
            object!({"slug": slug, "name": name, "category": category, "metric": slug})
        }),
        // The phone has sent everything up to midnight, the laptop up to noon today: a screen
        // habit is already judged for yesterday and still waiting for today.
        "screen_devices": [
            {"slug": "iphone", "name": "iPhone", "complete_through": store.at(today, 0)},
            {"slug": "macbook", "name": "MacBook", "complete_through": store.at(today, 12 * 60)},
        ],
        "screen_budgets": [{
            "slug": "waste-cap", "name": "Waste cap", "target_kind": "judgment",
            "target_slug": "waste", "period": "day", "target_value": 90, "comparator": "at_most",
            "active_from": days.first,
        }],
        "screen_sessions": screen_sessions(&days),
        "library_topics": [
            {"slug": "programming", "name": "Programming"},
            {"slug": "physics", "name": "Physics"},
            {"slug": "finance", "name": "Finance"},
            {"slug": "math", "name": "Math"},
        ],
        "library_titles": library_titles(today),
        "sleep_sessions": sleep_sessions(&days),
        "entries": entries(&days),
        "areas": year::areas(),
        "area_links": area_links(),
        "seasons": [year::season("winter-arc", today - 20)],
        // Habits that support quest items, at several levels.
        "habit_supports": [
            {"habit": "meditated-daily", "kind": "ambition", "id": "Live a calmer life"},
            {"habit": "runs-weekly", "kind": "goal", "id": "Run a half marathon"},
            {"habit": "runs-weekly", "kind": "milestone", "id": "Run 10 km without stopping"},
            {"habit": "deep-work-weekdays", "kind": "chapter", "id": "Rust fundamentals"},
            {
                "habit": "deep-work-weekdays", "kind": "task",
                "id": "Read Designing Data-Intensive Applications",
            },
        ],
    });
    let Value::Object(mut file) = file else {
        return Map::new();
    };
    let mut quests = Quests {
        store,
        today,
        sections: Map::new(),
    };
    quests.fill();
    for support in file["habit_supports"].as_array_mut().into_iter().flatten() {
        let section = format!("{}s", support["kind"].as_str().unwrap_or_default());
        support["id"] = quests.id(&section, support["id"].as_str().unwrap_or_default());
    }
    for link in file["area_links"].as_array_mut().into_iter().flatten() {
        if let Some(title) = link.get("goal_id").and_then(Value::as_str) {
            link["goal_id"] = quests.id("goals", title);
        }
    }
    file.append(&mut quests.sections);
    file
}

/// What the demo person counts toward each area. "Plan the day" and "Furnish the new flat" are
/// left for the suggestions.
fn area_links() -> Vec<Value> {
    let habit = |area: &str, slug: &str, importance: i64| object!({"area": area, "habit": slug, "importance": importance});
    vec![
        object!({"area": "health", "reading": "asleep_minutes", "importance": 5}),
        object!({"area": "health", "reading": "bad_app_minutes", "importance": 2}),
        habit("health", "meditated-daily", 3),
        habit("health", "wake-early", 2),
        habit("health", "coffee-daily", 1),
        habit("fitness", "runs-weekly", 5),
        habit("fitness", "pushups-daily", 3),
        object!({"area": "business", "goal_id": "Land a data engineering job in Copenhagen",
            "importance": 5, "target": 300, "every_days": 7}),
        habit("business", "deep-work-weekdays", 4),
        habit("fun", "read-before-bed", 3),
        habit("fun", "runs-weekly", 1),
        habit("relationships", "family-monthly", 4),
    ]
}

struct Days {
    first: Day,
    today: Day,
}

impl Days {
    fn all(&self) -> impl Iterator<Item = Day> + use<> {
        self.first.to(self.today)
    }

    /// The first working day, on which nothing was logged yet.
    fn quiet(&self) -> Day {
        self.all().find(|day| works(*day)).unwrap_or(self.first)
    }
}

fn works(day: Day) -> bool {
    day.weekday() <= 5
}

/// A moment of a day, in UTC.
fn utc(day: Day, hour: i64, minute: i64) -> Instant {
    day.utc(hour * 60 + minute)
}

// --- Metrics, entries, habits ----------------------------------------------------------------

const SCREEN_APPS: [(&str, &str, &str, &str); 6] = [
    ("instagram", "Instagram", "social", "lower_is_better"),
    ("youtube", "YouTube", "entertainment", "lower_is_better"),
    ("whatsapp", "WhatsApp", "social", "neutral"),
    ("vscode", "VS Code", "productivity", "higher_is_better"),
    ("chatgpt", "ChatGPT", "learning", "higher_is_better"),
    ("netflix", "Netflix", "entertainment", "lower_is_better"),
];

fn metrics() -> Vec<Value> {
    let (more, less) = ("higher_is_better", "lower_is_better");
    let own = [
        ("pushups", "manual", "count", "sum", Some("reps"), more),
        ("weight", "manual", "quantity", "last", Some("kg"), less),
        ("meditated", "manual", "bool", "sum", None, more),
        ("coffee", "manual", "count", "sum", Some("cups"), less),
        ("runs", "manual", "count", "sum", None, more),
        (
            "no-doomscrolling",
            "habit",
            "count",
            "sum",
            Some("slips"),
            less,
        ),
        ("mood", "manual", "rating", "mean", None, more),
        ("deep-work", "manual", "duration", "sum", Some("min"), more),
        ("books", "manual", "count", "sum", None, more),
        ("journal", "journal", "text", "last", None, "neutral"),
        ("savings", "manual", "quantity", "last", Some("EUR"), more),
        ("called-family", "manual", "bool", "sum", None, more),
    ];
    let own = own.map(|(slug, origin, kind, aggregation, unit, direction)| {
        object!({
            "slug": slug, "origin": origin, "name": display_name(slug), "value_type": kind,
            "unit": unit, "aggregation": aggregation, "direction": direction,
        })
    });
    let screen = SCREEN_APPS.map(|(slug, name, _, direction)| {
        object!({
            "slug": slug, "origin": "screen", "name": name, "value_type": "duration",
            "unit": "min", "aggregation": "sum", "direction": direction,
        })
    });
    own.into_iter().chain(screen).collect()
}

fn entries(days: &Days) -> Vec<Value> {
    let today = days.today;
    let mut entries = Vec::new();
    let mut add = |metric: &str, day: Day, value: Value, note: Option<&str>| {
        let column = match value {
            Value::Bool(_) => "value_bool",
            Value::String(_) => "value_text",
            _ => "value_num",
        };
        entries.push(object!({
            "metric": metric, "occurred_on": day, column: value, "note": note,
            "created_at": utc(day, 12, 0),
        }));
    };
    for day in days.all() {
        let weekday = day.weekday();
        if works(day) && day != days.quiet() {
            add(
                "pushups",
                day,
                if weekday < 5 { 40 } else { 50 }.into(),
                None,
            );
            add("deep-work", day, (90 + 15 * (weekday - 1)).into(), None);
        }
        if (today - day) % 7 != 3 {
            add("meditated", day, true.into(), None);
        }
        if works(day) {
            add("coffee", day, if weekday < 5 { 1 } else { 2 }.into(), None);
        }
        if [1, 3, 6].contains(&weekday) {
            add("runs", day, 1.into(), None);
        }
        if weekday == 7 {
            add("called-family", day, true.into(), None);
        }
        if [1, 4].contains(&weekday) {
            add("mood", day, (3 + day.0 % 3).into(), None);
        }
    }
    for times in 0..6 {
        let weight = fixed(77.4 + 0.6 * f64::from(times), 1);
        add("weight", today - 14 * times, weight.into(), None);
    }
    for (index, ago) in [180, 140, 100, 55, 12].into_iter().enumerate() {
        let note = format!("book {}", index + 1);
        add("books", today - ago, 1.into(), Some(&note));
    }
    for (ago, saved) in [(150, 1000), (90, 1800), (40, 2600), (0, 3200)] {
        add("savings", today - ago, saved.into(), None);
    }
    for (ago, note) in SLIPS {
        add("no-doomscrolling", today - ago, 1.into(), Some(note));
    }
    add("journal", today - 7, "Week started slow.".into(), None);
    add(
        "journal",
        today - 1,
        "Wrapped the deep-work block.".into(),
        None,
    );
    entries
}

/// One habit per kind of rule: ticked every day, on some days, N times a week or a month, and
/// read from sleep, screen time, and planned sessions. The ticked ones carry a Done mark on the
/// days the demo person did them.
fn habits(days: &Days) -> Vec<Value> {
    let (first, today) = (days.first, days.today);
    let every_day = || object!({"frequency": "every_day"});
    let work_days = || object!({"frequency": "specific_days", "weekdays": WORK_DAYS});
    let times = |frequency: &str, times: i64| object!({"frequency": frequency, "times": times});
    let read = |source: &str, threshold: &str, value: i64| {
        object!({
            "frequency": "every_day", "check": "data", "source": source,
            "threshold": threshold, "value": value,
        })
    };
    let mut plan_the_day = read("sessions_planned", "before", 12 * 60);
    plan_the_day["frequency"] = "specific_days".into();
    plan_the_day["weekdays"] = WORK_DAYS.to_vec().into();
    let mut instagram = read("screen_app", "at_most", 30);
    instagram["source_ref"] = "instagram".into();
    let mut runs = times("times_a_week", 3);
    runs["starts_on"] = object!(today - 11);

    let on_holiday = |day: Day| (today - 18..=today - 16).contains(&day);
    let done = |did: &dyn Fn(Day) -> bool| -> Vec<Value> {
        days.all()
            .filter(|day| !on_holiday(*day) && did(*day))
            .map(|day| object!({"day": day, "result": "done"}))
            .collect()
    };
    let quiet = days
        .all()
        .find(|day| works(*day) && !on_holiday(*day))
        .unwrap_or(first);
    let ago = |day: Day| today - day;
    let slipped = |day: Day| SLIPS.iter().any(|(slip, _)| *slip == ago(day));

    let habits = [
        (
            "pushups-daily",
            "Morning pushups",
            "morning",
            vec![work_days()],
            done(&|day| works(day) && day != quiet),
        ),
        (
            "meditated-daily",
            "Meditate",
            "morning",
            vec![every_day()],
            done(&|day| ago(day) % 7 != 3 && ago(day) != 10),
        ),
        (
            "deep-work-weekdays",
            "Deep work",
            "morning",
            vec![work_days()],
            done(&|day| works(day) && day != quiet && day != today),
        ),
        (
            "wake-early",
            "Wake up early",
            "morning",
            vec![read("wake_time", "before", 7 * 60)],
            vec![],
        ),
        (
            "plan-the-day",
            "Plan the day",
            "morning",
            vec![plan_the_day],
            vec![],
        ),
        (
            "coffee-daily",
            "One coffee at most",
            "afternoon",
            vec![every_day()],
            done(&|day| day.weekday() != 5 && day != today),
        ),
        (
            "runs-weekly",
            "Run",
            "anytime",
            vec![times("times_a_week", 2), runs],
            done(&|day| [1, 3, 6].contains(&day.weekday())),
        ),
        (
            "family-monthly",
            "Call family",
            "evening",
            vec![times("times_a_month", 2)],
            done(&|day| day.weekday() == 7),
        ),
        (
            "no-doomscrolling",
            "No doomscrolling",
            "evening",
            vec![every_day()],
            done(&|day| !slipped(day) && day != today),
        ),
        (
            "bad-apps-cap",
            "Keep Bad apps short",
            "evening",
            vec![read("screen_bad_apps", "at_most", 90)],
            vec![],
        ),
        (
            "instagram-cap",
            "Instagram under half an hour",
            "evening",
            vec![instagram],
            vec![],
        ),
        (
            "read-before-bed",
            "Read before bed",
            "evening",
            vec![every_day()],
            done(&|day| ago(day) > 6 && day.0 % 3 != 0),
        ),
    ];
    let row = |(slug, name, time_of_day, mut rules, marks): (&str, _, &str, Vec<Value>, Vec<_>)| {
        for rule in rules.iter_mut().filter_map(Value::as_object_mut) {
            rule.entry("starts_on").or_insert(object!(first));
            rule.entry("check").or_insert("manual".into());
        }
        let ended = (slug == "read-before-bed").then(|| utc(today - 5, 20, 0));
        object!({
            "slug": slug, "name": name, "time_of_day": time_of_day, "first_day": first,
            "archived_at": ended, "rules": rules, "marks": marks,
        })
    };
    let name = |habit: (
        &'static str,
        &'static str,
        &'static str,
        Vec<Value>,
        Vec<Value>,
    )| row(habit);
    habits.into_iter().map(name).collect()
}

// --- Library ---------------------------------------------------------------------------------

fn library_titles(today: Day) -> Value {
    let mut titles = object!([
        {
            "slug": "atomic-habits", "name": "Atomic Habits", "kind": "book",
            "creator": "James Clear", "status": "done", "topics": ["finance"],
            "started_on": today - 24, "finished_on": today - 10, "rating": 4,
        },
        {
            "slug": "the-office", "name": "The Office", "kind": "series",
            "creator": "Greg Daniels", "status": "in_progress", "progress": "S3E4",
            "started_on": today - 20,
        },
        {
            "slug": "interstellar", "name": "Interstellar", "kind": "film",
            "creator": "Christopher Nolan", "recommended_by": "Alex", "status": "done",
            "topics": ["physics"], "started_on": today - 3, "finished_on": today - 3, "rating": 5,
        },
        {
            "slug": "lex-fridman-109", "name": "Lex Fridman #109", "kind": "podcast",
            "creator": "Lex Fridman", "status": "done", "topics": ["programming"],
            "finished_on": today - 1, "rating": 3, "link": "https://lexfridman.com/podcast/",
        },
        {
            "slug": "three-body", "name": "The Three-Body Problem", "kind": "book",
            "creator": "Liu Cixin", "recommended_by": "Sam", "topics": ["physics"],
        },
        {
            "slug": "neon-genesis", "name": "Neon Genesis Evangelion", "kind": "anime",
            "creator": "Hideaki Anno", "status": "dropped", "progress": "S1E6",
            "started_on": today - 15, "rating": 2,
        },
        {
            "slug": "kind-of-blue", "name": "Kind of Blue", "kind": "music",
            "creator": "Miles Davis", "recommended_by": "Alex", "status": "done",
            "finished_on": today - 2, "rating": 5,
        },
        {
            "slug": "3blue1brown-linear", "name": "Essence of Linear Algebra", "kind": "video",
            "creator": "3Blue1Brown", "status": "done", "topics": ["math"],
            "finished_on": today - 5, "rating": 5,
            "link": "https://www.3blue1brown.com/topics/linear-algebra",
        },
        {
            "slug": "rich-dad", "name": "Rich Dad Poor Dad", "kind": "book",
            "creator": "Robert Kiyosaki", "topics": ["finance"],
        },
    ]);
    for title in titles.as_array_mut().into_iter().flatten() {
        let day = ["finished_on", "started_on"]
            .iter()
            .find_map(|name| title.get(name).and_then(Value::as_str));
        let created = format!("{}T12:00:00Z", day.unwrap_or("2026-08-01"));
        title["created_at"] = created.into();
    }
    titles
}

// --- Screen time and sleep -------------------------------------------------------------------

fn screen_sessions(days: &Days) -> Vec<Value> {
    let mut sessions = Vec::new();
    for (index, day) in days.all().enumerate() {
        let weekday = day.weekday();
        // Hours past 24 are the next morning's.
        let mut used = |app: &str, device: &str, from: (i64, i64), to: (i64, i64)| {
            let (start, end) = (utc(day, from.0, from.1), utc(day, to.0, to.1));
            sessions.push(object!({
                "app": app, "device": device, "started_at": start, "ended_at": end,
                "minutes": minutes_between(start, end), "occurred_on": day, "created_at": end,
            }));
        };
        if works(day) {
            used("vscode", "macbook", (9, 0), (10, 30));
            if [2, 4].contains(&weekday) {
                used("chatgpt", "macbook", (12, 0), (12, 25));
            }
            used("youtube", "iphone", (20, 0), (20, 35));
            used("instagram", "iphone", (20, 40), (21, 0));
            if weekday == 5 {
                used("netflix", "iphone", (21, 30), (22, 45));
            }
        } else {
            used("youtube", "iphone", (14, 0), (16, 0));
            used("instagram", "iphone", (16, 5), (16, 40));
            used("youtube", "iphone", (21, 0), (22, 20));
            used("instagram", "iphone", (22, 25), (22, 50));
        }
        if weekday == 6 && index % 2 == 0 {
            used("youtube", "iphone", (23, 30), (24, 45));
        }
        // Minutes typed in by hand, with no start or end.
        let mut typed = |app: &str, device: Option<&str>, minutes: usize| {
            sessions.push(object!({
                "app": app, "device": device, "minutes": minutes, "occurred_on": day,
                "created_at": utc(day, 12, 0),
            }));
        };
        if [3, 11, 19, 26].contains(&index) {
            typed("whatsapp", Some("iphone"), 12 + index % 5);
        }
        if index == 8 {
            typed("instagram", None, 18);
        }
    }
    sessions
}

fn sleep_sessions(days: &Days) -> Vec<Value> {
    const BEDTIMES: [(i64, i64); 7] = [
        (23, 10),
        (23, 40),
        (22, 55),
        (0, 20),
        (23, 25),
        (0, 5),
        (23, 50),
    ];
    let mut nights = Vec::new();
    for (index, day) in days.all().skip(1).enumerate() {
        if index % 9 == 4 {
            continue;
        }
        let (hour, minute) = BEDTIMES[index % BEDTIMES.len()];
        let start = utc(if hour < 12 { day } else { day - 1 }, hour, minute);
        let wakes = if works(day) { (6, 50) } else { (8, 15) };
        let end = utc(day, wakes.0, wakes.1 + (index as i64 * 7) % 25);
        nights.push(object!({
            "started_at": start, "ended_at": end, "occurred_on": day, "created_at": end,
            "stages": stages(start, end, index),
        }));
    }
    nights
}

/// A night in cycles: deep sleep early, more REM towards the morning.
fn stages(start: Instant, end: Instant, index: usize) -> Vec<Value> {
    const DEEP: [i64; 6] = [45, 35, 20, 10, 0, 0];
    const REM: [i64; 6] = [10, 18, 24, 30, 32, 32];
    let (mut stages, mut at) = (Vec::new(), start);
    let mut add = |stage: &str, minutes: i64| {
        if minutes > 0 && at < end {
            let stop = at.plus_minutes(minutes).min(end);
            stages.push(object!({"stage": stage, "started_at": at, "ended_at": stop}));
            at = stop;
        }
        at < end
    };
    let mut asleep = add("awake", 8 + index as i64 % 4 * 3);
    for cycle in 0.. {
        if !asleep {
            break;
        }
        let depth = cycle.min(DEEP.len() - 1);
        add("light", 28 + (index + cycle) as i64 % 3 * 6);
        add("deep", DEEP[depth]);
        add("light", 14);
        asleep = add("rem", REM[depth]);
        if (index + cycle) % 4 == 1 {
            asleep = add("awake", 4);
        }
    }
    stages
}

// --- Quests ----------------------------------------------------------------------------------

/// Every structure quests have: an ambition with goals and tasks of its own and an empty one, a
/// goal with no ambition, chapters full and empty, side quests, tasks on their own and in the
/// Inbox, a goal completed by hand with open tasks, and sessions around today, one of them
/// unconfirmed and one cancelled.
struct Quests<'a> {
    store: &'a Store<'a>,
    today: Day,
    sections: Map<String, Value>,
}

impl Quests<'_> {
    fn at(&self, days: i32, hour: i64, minute: i64) -> Instant {
        self.store.at(self.today + days, hour * 60 + minute)
    }

    fn day(&self, days: i32) -> Day {
        self.today + days
    }

    /// The id of the item with this title.
    fn id(&self, section: &str, title: &str) -> Value {
        let rows = self.sections.get(section).and_then(Value::as_array);
        let found = rows.into_iter().flatten().find(|row| row["title"] == title);
        found.map(|row| row["id"].clone()).unwrap_or_default()
    }

    /// Adds an item last under its `parent`: the parent's section and title.
    fn add(&mut self, section: &str, title: &str, parent: Option<(&str, &str)>, more: Value) {
        const PARENTS: [&str; 6] = [
            "ambition_id",
            "goal_id",
            "milestone_id",
            "chapter_id",
            "side_quest_id",
            "organized_at",
        ];
        let mut row = object!({"title": title, "created_at": self.at(-14, 9, 0)});
        row["updated_at"] = row["created_at"].clone();
        if let Some((parent, title)) = parent {
            row[format!("{}_id", parent.trim_end_matches('s'))] = self.id(parent, title);
        }
        for (name, value) in more.as_object().into_iter().flatten() {
            row[name] = value.clone();
        }
        let rows = self
            .sections
            .entry(section)
            .or_insert_with(|| object!([]))
            .as_array_mut();
        let Some(rows) = rows else { return };
        let beside = |other: &&Value| PARENTS.iter().all(|name| other.get(name) == row.get(name));
        row["position"] = rows.iter().filter(beside).count().into();
        row["id"] = (rows.len() + 1).into();
        rows.push(row);
    }

    fn task(&mut self, title: &str, status: &str, parent: Option<(&str, &str)>, more: Value) {
        let mut task = object!({"status": status, "organized_at": self.at(-13, 9, 0)});
        if status != "todo" {
            task["started_at"] = object!(self.at(-7, 18, 0));
        }
        if status == "completed" {
            task["completed_at"] = object!(self.at(-3, 17, 0));
        }
        for (name, value) in more.as_object().into_iter().flatten() {
            task[name] = value.clone();
        }
        self.add("tasks", title, parent, task);
    }

    /// A session on a task; `planned` is when it was put in the calendar.
    fn session(
        &mut self,
        task: &str,
        (days, hour, minute): (i32, i64, i64),
        minutes: i64,
        status: &str,
        planned: Option<Instant>,
    ) {
        let start = self.at(days, hour, minute);
        let made = self.at(-14, 9, 0);
        let row = object!({
            "task_id": self.id("tasks", task), "start_at": start,
            "end_at": start.plus_minutes(minutes), "status": status,
            "created_at": planned.unwrap_or(made), "updated_at": made,
        });
        let rows = self
            .sections
            .entry("time_blocks")
            .or_insert_with(|| object!([]));
        if let Some(rows) = rows.as_array_mut() {
            rows.push(row);
            let id = rows.len();
            rows[id - 1]["id"] = id.into();
        }
    }

    fn fill(&mut self) {
        let none = || Value::Null;
        let due = |quests: &Self, days| object!({"due_on": quests.day(days)});
        let long = |minutes: i64| object!({"estimate_minutes": minutes});

        let engineer = Some(("ambitions", "Become a better software engineer"));
        self.add(
            "ambitions",
            "Become a better software engineer",
            None,
            none(),
        );
        self.add("ambitions", "Live a calmer life", None, none());

        let job = Some(("goals", "Land a data engineering job in Copenhagen"));
        let mut more = due(self, 200);
        more["success_description"] = "Signed an offer and moved by summer".into();
        self.add(
            "goals",
            "Land a data engineering job in Copenhagen",
            engineer,
            more,
        );
        let rust = Some(("milestones", "Get comfortable with Rust"));
        self.add(
            "milestones",
            "Get comfortable with Rust",
            job,
            due(self, 45),
        );
        let basics = Some(("chapters", "Rust fundamentals"));
        self.add("chapters", "Rust fundamentals", rust, none());
        self.add("chapters", "Async Rust", rust, none());
        self.task(
            "Understand ownership and borrowing",
            "completed",
            basics,
            none(),
        );
        let parser = "Write a CLI that parses CSV files";
        let mut more = long(180);
        more["priority"] = "high".into();
        self.task(parser, "in_progress", basics, more);
        self.task("Learn error handling with Result", "todo", basics, long(90));
        self.task("Pick a Rust book", "completed", rust, none());
        let apply = Some(("milestones", "Apply to five companies"));
        self.add("milestones", "Apply to five companies", job, due(self, 90));
        let cv = "Update my CV";
        let more = object!({"priority": "high", "due_on": self.day(3), "weight": 60});
        self.task(cv, "todo", apply, more);
        let more = object!({"estimate_minutes": 60, "weight": 40});
        self.task("Write a cover letter template", "todo", apply, more);
        self.task(
            "Ask Sam about the Copenhagen job market",
            "todo",
            job,
            none(),
        );

        let open_source = Some(("goals", "Contribute to an open-source project"));
        self.add(
            "goals",
            "Contribute to an open-source project",
            engineer,
            none(),
        );
        self.task(
            "Find a project with good first issues",
            "completed",
            open_source,
            none(),
        );
        self.task("Open a first pull request", "todo", open_source, none());

        let book = "Read Designing Data-Intensive Applications";
        self.task(book, "in_progress", engineer, none());
        self.task("Set up a weekly learning review", "todo", engineer, none());

        let marathon = Some(("goals", "Run a half marathon"));
        self.add("goals", "Run a half marathon", None, due(self, 90));
        let ten_k = Some(("milestones", "Run 10 km without stopping"));
        self.add("milestones", "Run 10 km without stopping", marathon, none());
        self.task("Buy running shoes", "completed", ten_k, none());
        let running = "Follow a six-week running plan";
        self.task(running, "in_progress", ten_k, none());
        self.task("Register for the race", "todo", marathon, due(self, 14));

        let flat = Some(("goals", "Furnish the new flat"));
        let more = object!({"status": "completed", "completed_at": self.at(-2, 19, 0)});
        self.add("goals", "Furnish the new flat", None, more);
        self.task("Buy a sofa", "completed", flat, none());
        self.task("Hang the pictures", "todo", flat, none());

        let taxes = Some(("side_quests", "Tax declaration"));
        self.add("side_quests", "Tax declaration", None, due(self, 30));
        let documents = Some(("chapters", "Collect documents"));
        self.add("chapters", "Collect documents", taxes, none());
        self.task("Download payslips", "completed", documents, none());
        self.task("Find donation receipts", "todo", documents, none());
        self.task("Submit the declaration", "todo", taxes, due(self, 30));
        let trip = Some(("side_quests", "Plan the summer trip"));
        self.add("side_quests", "Plan the summer trip", None, none());
        let dates = "Choose dates with friends";
        self.task(dates, "todo", trip, none());

        let more = object!({"due_on": self.day(0), "priority": "high"});
        self.task("Renew passport", "todo", None, more);
        self.task("Fix the bike light", "completed", None, none());
        for title in [
            "Look into climbing gyms",
            "Idea: write about learning Rust",
            "Call the dentist",
        ] {
            self.task(title, "todo", None, object!({"organized_at": null}));
        }

        // Most of these were planned that morning, every third only after noon, so the "Plan
        // the day" habit misses on those days.
        for days in -13..-1 {
            if works(self.day(days)) {
                let late = days % 3 == 0;
                let planned = if late {
                    self.at(days, 13, 30)
                } else {
                    self.at(days, 7, 45)
                };
                self.session(parser, (days, 16, 0), 60, "completed", Some(planned));
            }
        }
        for (task, start, minutes, status) in [
            (parser, (-1, 16, 0), 90, "completed"),
            (book, (-1, 20, 0), 60, "scheduled"),
            (dates, (-1, 12, 0), 30, "cancelled"),
            (parser, (0, 9, 0), 90, "completed"),
            (cv, (0, 14, 0), 60, "scheduled"),
            (running, (0, 18, 0), 45, "scheduled"),
            (parser, (1, 9, 30), 90, "scheduled"),
            (cv, (1, 11, 30), 30, "scheduled"),
        ] {
            self.session(task, start, minutes, status, None);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::base::Clock;

    #[test]
    fn loads_once_and_again_only_when_told_to() {
        let zone = jiff::tz::TimeZone::get("Europe/Rome").unwrap();
        let clock = Clock(Instant::parse("2026-12-24T10:00:00Z"));
        let db = crate::db::open_in_memory(&zone, clock).unwrap();
        let store = Store {
            db: &db,
            zone: &zone,
            clock,
        };
        let said = load(&store, store.today(), Demo::Weeks, false).unwrap();
        assert!(
            said.starts_with("seeded demo as of 2026-12-24: 18 metrics, 12 habits, "),
            "{said}"
        );
        assert!(load(&store, store.today(), Demo::Weeks, false).is_err());
        let first = port::export(&store).unwrap();
        assert_eq!(
            load(&store, store.today(), Demo::Weeks, true).unwrap(),
            said
        );
        assert_eq!(port::export(&store).unwrap(), first);
        let year = || {
            let said = load(&store, store.today(), Demo::Year, true).unwrap();
            (said, port::export(&store).unwrap())
        };
        assert_eq!(year(), year());
    }
}
