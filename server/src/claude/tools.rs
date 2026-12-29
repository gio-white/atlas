//! What Claude can do in Atlas, one tool each. None deletes, imports, or writes sleep or screen
//! time: a tool that is not in this list does not exist for Claude.

use serde_json::{Map, json as object};

use super::door::{Asked, Visit};
use crate::base::*;
use crate::db::{Metric, MetricOrigin};
use crate::trackers;

#[derive(Clone, Copy, PartialEq)]
pub enum Does {
    Reads,
    /// Makes something new, so doing it twice makes two.
    Adds,
    /// Changes what is there; doing it twice is doing it once.
    Changes,
}

pub struct Tool {
    pub name: &'static str,
    /// What a person sees when asked to allow it.
    pub title: &'static str,
    pub about: &'static str,
    pub does: Does,
    pub takes: &'static [Take],
    pub run: fn(&Visit<'_>, Asked) -> Result<Done>,
}

pub struct Take {
    pub name: &'static str,
    pub kind: Takes,
    pub needed: bool,
    about: &'static str,
}

#[derive(Clone, Copy)]
pub enum Takes {
    Text,
    Whole,
    Yes,
    Day,
    Time,
    /// A number, a yes or no, or text: the metric says which.
    Any,
    OneOf(&'static [&'static str]),
}
use Takes::{Any, OneOf, Text, Time, Whole, Yes};

/// What came back, and for a change, what it did in words.
pub struct Done {
    pub answer: Value,
    pub words: String,
}

impl Tool {
    /// The JSON Schema of what it takes.
    pub fn schema(&self) -> Map<String, Value> {
        let mut fields = Map::new();
        for take in self.takes {
            let kind = match take.kind {
                Text | Takes::Day | Time | OneOf(_) => object!("string"),
                Whole => object!("integer"),
                Yes => object!("boolean"),
                Any => object!(["number", "boolean", "string"]),
            };
            let mut field = object!({ "type": kind, "description": take.about });
            if let OneOf(words) = take.kind {
                field["enum"] = object!(words);
            }
            fields.insert(take.name.into(), field);
        }
        if self.does == Does::Adds {
            let about = "Only when the very same thing should be there a second time.";
            fields.insert(
                "again".into(),
                object!({ "type": "boolean", "description": about }),
            );
        }
        let needed = self.takes.iter().filter(|take| take.needed);
        let schema = object!({
            "type": "object",
            "properties": fields,
            "required": needed.map(|take| take.name).collect::<Vec<_>>(),
            "additionalProperties": false,
        });
        match schema {
            Value::Object(schema) => schema,
            _ => unreachable!("it is written as an object"),
        }
    }
}

const fn need(name: &'static str, kind: Takes, about: &'static str) -> Take {
    Take {
        name,
        kind,
        needed: true,
        about,
    }
}

const fn may(name: &'static str, kind: Takes, about: &'static str) -> Take {
    Take {
        name,
        kind,
        needed: false,
        about,
    }
}

const DAY: Take = may("day", Takes::Day, "The day; today when left out.");
const PLACES: &[&str] = &["ambition", "goal", "milestone", "chapter", "side_quest"];
const NOTED: &[&str] = &[
    "ambition",
    "goal",
    "milestone",
    "chapter",
    "side_quest",
    "task",
    "habit",
];
const PRIORITIES: &[&str] = &["low", "normal", "high"];
const TASK_STATUSES: &[&str] = &["todo", "in_progress", "completed"];

pub const TOOLS: &[Tool] = &[
    Tool {
        name: "find",
        title: "Find something by name",
        about: "Finds quest items, habits, metrics, and notes whose name or text holds every word \
                given. Use it to turn a name into the id or slug other tools need. Leaves out \
                what is archived.",
        does: Does::Reads,
        takes: &[need("text", Text, "Words from its name.")],
        run: find,
    },
    Tool {
        name: "get_day",
        title: "Read a day",
        about: "One day: its numbers, habits, sessions, what was finished, and what was due. From \
                today on it also has the plan: sessions with their tasks, tasks due, sessions \
                waiting for an answer, and what comes next.",
        does: Does::Reads,
        takes: &[DAY],
        run: |atlas, asked| {
            let day = day(atlas, &asked)?;
            let mut answer =
                atlas.ask("GET", "/views/days/{day}", &[("day", &day)], none(), None)?;
            if day >= atlas.store(|store| Ok(store.today()))? {
                answer["plan"] = atlas.get("/views/today", as_of(day))?;
            }
            read(answer)
        },
    },
    Tool {
        name: "get_week",
        title: "Read a week",
        about: "The Monday to Sunday week around a day: sessions, tasks, habits kept, sleep, and \
                screen time, day by day and beside the week before.",
        does: Does::Reads,
        takes: &[DAY],
        run: |atlas, asked| read(atlas.get("/views/this-week", as_of(day(atlas, &asked)?))?),
    },
    Tool {
        name: "get_habits",
        title: "Read habits",
        about: "Every habit on a day: its rule, whether it is done, and its streak. A habit whose \
                rule has check 'data' is judged from sleep, screen time, or planned sessions. \
                A 'before' or 'after' value is in minutes after midnight. A past day is shown as it \
                was then: a habit still 'open' on it was never answered and counts as not done.",
        does: Does::Reads,
        takes: &[DAY],
        run: |atlas, asked| read(atlas.get("/views/habits/day", as_of(day(atlas, &asked)?))?),
    },
    Tool {
        name: "get_quests",
        title: "Read quests",
        about: "Without kind and id: every ambition with its goals, and every side quest, with \
                progress and next step. With them: that one ambition, goal, or side quest with \
                everything under it.",
        does: Does::Reads,
        takes: &[
            may(
                "kind",
                OneOf(&["ambition", "goal", "side_quest"]),
                "Which kind.",
            ),
            may("id", Whole, "Its id."),
        ],
        run: |atlas, asked| {
            let one = |path: &str, id: &Value| atlas.ask("GET", path, &[("id", id)], none(), None);
            read(
                match (asked.get("kind").and_then(Value::as_str), asked.get("id")) {
                    (None, None) => object!({
                        "main_quests": atlas.get("/views/main-quests", none())?,
                        "side_quests": atlas.get("/views/side-quests", none())?,
                    }),
                    (Some("ambition"), Some(id)) => one("/views/ambitions/{id}", id)?,
                    (Some("goal"), Some(id)) => one("/views/goals/{id}", id)?,
                    (Some("side_quest"), Some(id)) => one("/views/side-quests/{id}", id)?,
                    _ => {
                        return Err(Error::invalid(
                            "kind (ambition, goal, or side_quest) and id go together",
                        ));
                    }
                },
            )
        },
    },
    Tool {
        name: "list_tasks",
        title: "List tasks",
        about: "Tasks, open ones only unless a status is given. inbox: true gives those not \
                sorted yet.",
        does: Does::Reads,
        takes: &[
            may("status", OneOf(TASK_STATUSES), "Only these."),
            may(
                "inbox",
                Yes,
                "Only tasks in the Inbox, or only those out of it.",
            ),
            may("due_on", Takes::Day, "Only tasks due this day."),
            may(
                "parent_kind",
                OneOf(PLACES),
                "Only tasks right under this kind of item.",
            ),
            may("parent_id", Whole, "The id of that item."),
        ],
        run: |atlas, asked| {
            let open = !asked.contains_key("status");
            let mut tasks = atlas.get("/tasks", asked)?;
            if let Value::Array(tasks) = &mut tasks {
                tasks.retain(|task| !open || task["status"] != "completed");
            }
            read(tasks)
        },
    },
    Tool {
        name: "get_sleep",
        title: "Read sleep",
        about: "The nights that ended on the days up to a day: bedtime, wake time, minutes \
                asleep, and stages, with averages.",
        does: Does::Reads,
        takes: &[
            DAY,
            may("days", Whole, "How many days, 1 to 60; 7 when left out."),
        ],
        run: |atlas, asked| {
            let days = asked.get("days").map_or(Ok(7), i64::read)?;
            if !(1..=60).contains(&days) {
                return Err(Error::invalid("days must be from 1 to 60"));
            }
            let mut query = as_of(day(atlas, &asked)?);
            query.insert("days".into(), days.into());
            read(atlas.get("/sleep/view", query)?)
        },
    },
    Tool {
        name: "get_screen_time",
        title: "Read screen time",
        about: "Screen time of the day, week, or month around a day, in minutes: by app, by good, \
                bad, or neutral use, and against the caps set.",
        does: Does::Reads,
        takes: &[
            DAY,
            may(
                "period",
                OneOf(&["day", "week", "month"]),
                "A week when left out.",
            ),
        ],
        run: |atlas, asked| {
            let mut query = as_of(day(atlas, &asked)?);
            if let Some(period) = asked.get("period") {
                query.insert("period".into(), period.clone());
            }
            let mut answer = atlas.get("/screen/dashboard", query)?;
            if let Value::Object(fields) = &mut answer {
                // Said by the apps already, or only for the charts.
                for name in ["categories", "comparison", "hours", "insights"] {
                    fields.shift_remove(name);
                }
            }
            read(answer)
        },
    },
    Tool {
        name: "get_values",
        title: "Read logged values",
        about: "The metrics that can be logged, and the newest values logged on them (100 at \
                most).",
        does: Does::Reads,
        takes: &[
            may("metric", Text, "Only this metric, by its slug."),
            may("start_on", Takes::Day, "From this day on."),
            may("end_on", Takes::Day, "Up to this day."),
        ],
        run: |atlas, mut asked| {
            asked.insert("include_automatic".into(), false.into());
            asked.insert("limit".into(), 100.into());
            let metrics = atlas.store(|store| {
                let metrics = trackers::metrics(store, false)?.into_iter();
                Ok(metrics.filter(is_yours).collect::<Vec<_>>())
            })?;
            read(object!({ "metrics": metrics, "values": atlas.get("/entries", asked)? }))
        },
    },
    Tool {
        name: "add_task",
        title: "Add a task",
        about: "Adds a task. Without a parent it goes to the Inbox, to be sorted later; when it is \
                not clear where it belongs, leave it there.",
        does: Does::Adds,
        takes: &[
            need("title", Text, "What to do, short."),
            may("description", Text, "Anything more to say about it."),
            may("due_on", Takes::Day, "The day it is due."),
            may("priority", OneOf(PRIORITIES), "Normal when left out."),
            may("estimate_minutes", Whole, "How long it should take."),
            may(
                "parent_kind",
                OneOf(PLACES),
                "The kind of item to put it under.",
            ),
            may("parent_id", Whole, "The id of that item."),
        ],
        run: |atlas, asked| {
            let task = atlas.ask("POST", "/tasks", &[], none(), Some(asked.into()))?;
            let place = match task["path"].as_array().and_then(|above| above.last()) {
                Some(above) => format!("under {}", named(&above["title"])),
                None => "to the Inbox".into(),
            };
            did(
                format!("Added the task {} {place}", named(&task["title"])),
                task,
            )
        },
    },
    Tool {
        name: "change_task",
        title: "Change or complete a task",
        about: "Changes a task: only what is sent changes. status 'completed' finishes it. Send \
                an empty due_on or description to clear it.",
        does: Does::Changes,
        takes: &[
            need("id", Whole, "The task's id."),
            may("title", Text, "Its new title."),
            may("description", Text, "Its new description."),
            may("status", OneOf(TASK_STATUSES), "Where it stands."),
            may("due_on", Text, "The day it is due, YYYY-MM-DD."),
            may("priority", OneOf(PRIORITIES), "Its priority."),
            may("estimate_minutes", Whole, "How long it should take."),
        ],
        run: |atlas, mut asked| {
            let id = take(&mut asked, "id");
            something(&asked)?;
            for name in ["due_on", "description"] {
                if asked.get(name).is_some_and(|value| value == "") {
                    asked.insert(name.into(), Value::Null);
                }
            }
            let status = asked.get("status").cloned();
            let changed: Vec<_> = asked.keys().map(|name| field_said(name)).collect();
            let changed = changed.join(", ");
            let task = atlas.ask(
                "PATCH",
                "/tasks/{id}",
                &[("id", &id)],
                none(),
                Some(asked.into()),
            )?;
            let title = named(&task["title"]);
            let words = match status.as_ref().and_then(Value::as_str) {
                Some("completed") => format!("Completed the task {title}"),
                Some("in_progress") => format!("Started the task {title}"),
                Some(_) => format!("Reopened the task {title}"),
                None => format!("Changed the {changed} of the task {title}"),
            };
            did(words, task)
        },
    },
    Tool {
        name: "place_task",
        title: "Move a task",
        about: "Puts a task under an ambition, goal, milestone, chapter, or side quest, or, with \
                standalone, on its own outside the Inbox.",
        does: Does::Changes,
        takes: &[
            need("id", Whole, "The task's id."),
            may(
                "parent_kind",
                OneOf(PLACES),
                "The kind of item to put it under.",
            ),
            may("parent_id", Whole, "The id of that item."),
            may("standalone", Yes, "On its own instead."),
        ],
        run: |atlas, mut asked| {
            let id = take(&mut asked, "id");
            let task = atlas.ask(
                "POST",
                "/tasks/{id}/organize",
                &[("id", &id)],
                none(),
                Some(asked.into()),
            )?;
            let title = named(&task["title"]);
            let words = match task["path"].as_array().and_then(|above| above.last()) {
                Some(above) => format!("Moved the task {title} under {}", named(&above["title"])),
                None => format!("Moved the task {title} out of the Inbox, on its own"),
            };
            did(words, task)
        },
    },
    Tool {
        name: "answer_habit",
        title: "Tick a habit",
        about: "Says whether a habit was done on a day. 'clear' takes the answer back; a habit \
                judged from data then follows its data again. On a habit you tick yourself, \
                'not_done' takes the tick away.",
        does: Does::Changes,
        takes: &[
            need("habit", Text, "The habit's slug."),
            DAY,
            need(
                "result",
                OneOf(&["done", "not_done", "clear"]),
                "The answer.",
            ),
        ],
        run: |atlas, asked| {
            let day = day(atlas, &asked)?;
            let slug = asked["habit"].as_str().unwrap_or_default().to_owned();
            let habit = atlas.ask("GET", "/habits/{slug}", &[("slug", &slug)], none(), None)?;
            let parts: [(&str, &dyn std::fmt::Display); 2] = [("slug", &slug), ("day", &day)];
            let path = "/habits/{slug}/days/{day}";
            let name = named(&habit["name"]);
            let on = said(day);
            let words = match asked["result"].as_str() {
                Some("clear") => {
                    atlas.ask("DELETE", path, &parts, none(), None)?;
                    format!("Cleared the answer to {name} for {on}")
                }
                result => {
                    let body = object!({ "result": result });
                    atlas.ask("PUT", path, &parts, none(), Some(body))?;
                    let word = if result == Some("done") {
                        "done"
                    } else {
                        "not done"
                    };
                    format!("Marked {name} as {word} for {on}")
                }
            };
            did(
                words,
                object!({ "habit": slug, "day": day, "result": asked["result"] }),
            )
        },
    },
    Tool {
        name: "log_value",
        title: "Log a value",
        about: "Logs a value on a metric, such as 40 on pushups. get_values lists the metrics. \
                Sleep and screen time come from devices and can't be logged.",
        does: Does::Adds,
        takes: &[
            need("metric", Text, "The metric's slug."),
            may(
                "value",
                Any,
                "The value. A yes-or-no metric needs none for yes.",
            ),
            DAY,
            may("note", Text, "A few words to keep with it."),
        ],
        run: |atlas, mut asked| {
            let slug = asked["metric"].as_str().unwrap_or_default().to_owned();
            let metric = yours(atlas, &slug)?;
            if let Some(day) = asked.shift_remove("day") {
                asked.insert("occurred_on".into(), day);
            }
            let entry = atlas.ask("POST", "/entries", &[], none(), Some(asked.into()))?;
            let words = format!("Logged {} for {}", valued(&metric, &entry), on(&entry));
            did(words, entry)
        },
    },
    Tool {
        name: "change_value",
        title: "Correct a logged value",
        about: "Corrects a value logged before: only what is sent changes.",
        does: Does::Changes,
        takes: &[
            need("id", Whole, "The value's id, from get_values."),
            may("value", Any, "The right value."),
            may("day", Takes::Day, "The right day."),
            may("note", Text, "The new note."),
        ],
        run: |atlas, mut asked| {
            let id = take(&mut asked, "id");
            something(&asked)?;
            let number = i64::read(&id)?;
            let slug = atlas.store(|store| {
                let entry: crate::db::Entry = store.need(number)?;
                Ok(store.need::<Metric>(entry.metric_id)?.slug)
            })?;
            let metric = yours(atlas, &slug)?;
            if let Some(day) = asked.shift_remove("day") {
                asked.insert("occurred_on".into(), day);
            }
            let parts: [(&str, &dyn std::fmt::Display); 1] = [("id", &number)];
            let entry = atlas.ask("PATCH", "/entries/{id}", &parts, none(), Some(asked.into()))?;
            let words = format!(
                "Corrected a value to {} for {}",
                valued(&metric, &entry),
                on(&entry)
            );
            did(words, entry)
        },
    },
    Tool {
        name: "add_note",
        title: "Add a note",
        about: "Keeps a thought, on a quest item or habit, or on nothing.",
        does: Does::Adds,
        takes: &[
            need("text", Text, "The note, in the person's own words."),
            DAY,
            may("link_kind", OneOf(NOTED), "The kind of thing it is about."),
            may(
                "link_id",
                Whole,
                "The id of that thing. A habit's id is in get_habits.",
            ),
        ],
        run: |atlas, mut asked| {
            if let Some(day) = asked.shift_remove("day") {
                asked.insert("occurred_on".into(), day);
            }
            let note = atlas.ask("POST", "/notes", &[], none(), Some(asked.into()))?;
            let words = match note["link"]["label"].as_str() {
                Some(label) => format!("Added a note to {}", quoted_name(label)),
                None => "Added a note".into(),
            };
            did(format!("{words}: {}", start_of(&note["text"])), note)
        },
    },
    Tool {
        name: "plan_session",
        title: "Plan a session",
        about: "Sets time aside for a task. get_day shows what is planned already.",
        does: Does::Adds,
        takes: &[
            need("task_id", Whole, "The task's id."),
            need("start_at", Time, "When it starts, in local time."),
            need("end_at", Time, "When it ends."),
        ],
        run: |atlas, asked| {
            let session = atlas.ask("POST", "/time-blocks", &[], none(), Some(asked.into()))?;
            did(
                format!("Planned {}", session_said(atlas, &session)?),
                session,
            )
        },
    },
    Tool {
        name: "change_session",
        title: "Move or answer a session",
        about: "Moves a planned session (start_at, end_at), or says what became of it (state): \
                'done' happened, 'missed' did not though its time came, 'cancelled' was called \
                off, 'planned' takes the answer back. One or the other in a call.",
        does: Does::Changes,
        takes: &[
            need("id", Whole, "The session's id."),
            may("start_at", Time, "Its new start, in local time."),
            may("end_at", Time, "Its new end."),
            may(
                "state",
                OneOf(&["done", "missed", "cancelled", "planned"]),
                "What became of it.",
            ),
        ],
        run: |atlas, mut asked| {
            let id = take(&mut asked, "id");
            something(&asked)?;
            let state = asked.shift_remove("state");
            if state.is_some() && !asked.is_empty() {
                return Err(Error::invalid("send either new times or a state"));
            }
            let (method, path, word) = match state.as_ref().and_then(Value::as_str) {
                None => ("PATCH", "/time-blocks/{id}", "Moved a session:"),
                Some("done") => ("POST", "/time-blocks/{id}/complete", "Marked as done:"),
                Some("missed") => ("POST", "/time-blocks/{id}/miss", "Marked as didn't happen:"),
                Some("cancelled") => ("POST", "/time-blocks/{id}/cancel", "Cancelled"),
                Some("planned") => (
                    "POST",
                    "/time-blocks/{id}/reopen",
                    "Took back the answer to",
                ),
                Some(_) => {
                    return Err(Error::invalid(
                        "state is done, missed, cancelled, or planned",
                    ));
                }
            };
            let body = state.is_none().then(|| asked.into());
            let session = atlas.ask(method, path, &[("id", &id)], none(), body)?;
            did(
                format!("{word} {}", session_said(atlas, &session)?),
                session,
            )
        },
    },
];

// --- What the tools share --------------------------------------------------------------------

fn read(answer: Value) -> Result<Done> {
    did(String::new(), answer)
}

fn did(words: String, answer: Value) -> Result<Done> {
    Ok(Done { answer, words })
}

fn none() -> Asked {
    Asked::new()
}

fn as_of(day: Day) -> Asked {
    Asked::from_iter([("as_of".to_owned(), day.to_string().into())])
}

fn day(atlas: &Visit<'_>, asked: &Asked) -> Result<Day> {
    match asked.get("day") {
        Some(day) => Ok(Day::read(day)?),
        None => atlas.store(|store| Ok(store.today())),
    }
}

fn take(asked: &mut Asked, name: &str) -> Value {
    asked.shift_remove(name).unwrap_or_default()
}

fn something(asked: &Asked) -> Result<()> {
    match asked.is_empty() {
        true => Err(Error::invalid("say what to change")),
        false => Ok(()),
    }
}

/// A metric people log by hand. The rest are filled by devices, or have a tool of their own.
fn is_yours(metric: &Metric) -> bool {
    matches!(metric.origin, MetricOrigin::Manual | MetricOrigin::Habit)
}

fn yours(atlas: &Visit<'_>, slug: &str) -> Result<Metric> {
    let metric = atlas.store(|store| trackers::metric(store, slug))?;
    match is_yours(&metric) {
        true => Ok(metric),
        false => Err(Error::Invalid(format!(
            "{} is not logged by hand, so it can't be changed from here",
            quoted_name(&metric.name)
        ))),
    }
}

/// A task's field as the web app calls it.
fn field_said(name: &str) -> &str {
    match name {
        "due_on" => "due date",
        "estimate_minutes" => "estimate",
        name => name,
    }
}

fn quoted_name(name: &str) -> String {
    format!("“{name}”")
}

fn named(name: &Value) -> String {
    quoted_name(name.as_str().unwrap_or_default())
}

fn start_of(text: &Value) -> String {
    const MOST: usize = 80;
    let text = text.as_str().unwrap_or_default();
    match text.chars().count() > MOST {
        true => format!(
            "“{}…”",
            text.chars().take(MOST).collect::<String>().trim_end()
        ),
        false => quoted_name(text),
    }
}

/// A day as Atlas writes it: "29 Dec 2026".
fn said(day: Day) -> String {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let (year, month, date) = day.parts();
    format!("{date} {} {year}", MONTHS[month as usize - 1])
}

fn on(entry: &Value) -> String {
    Day::read(&entry["occurred_on"]).map_or_else(|_| String::new(), said)
}

/// "40 reps on “Pushups”".
fn valued(metric: &Metric, entry: &Value) -> String {
    let unit = metric.unit.as_deref().map(|unit| format!(" {unit}"));
    let value = match (&entry["value_num"], &entry["value_bool"]) {
        (Value::Number(number), _) => {
            format!(
                "{}{}",
                number.as_f64().unwrap_or(0.0),
                unit.unwrap_or_default()
            )
        }
        (_, Value::Bool(yes)) => if *yes { "yes" } else { "no" }.into(),
        _ => start_of(&entry["value_text"]),
    };
    format!("{value} on {}", quoted_name(&metric.name))
}

/// "“Update my CV” on 29 Dec 2026, 14:00 to 15:00".
fn session_said(atlas: &Visit<'_>, session: &Value) -> Result<String> {
    let task = &session["task_id"];
    let task = atlas.ask("GET", "/tasks/{id}", &[("id", task)], none(), None)?;
    atlas.store(|store| {
        let at = |name: &str| {
            let at = session[name].as_str().and_then(Instant::parse);
            let (day, minutes) = store.local(at.unwrap_or_else(|| store.now()));
            (day, super::door::clock(minutes))
        };
        let ((day, start), (_, end)) = (at("start_at"), at("end_at"));
        let title = named(&task["title"]);
        Ok(format!("{title} on {}, {start} to {end}", said(day)))
    })
}

fn find(atlas: &Visit<'_>, asked: Asked) -> Result<Done> {
    const MOST: usize = 40;
    let text = asked["text"].as_str().unwrap_or_default().to_lowercase();
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() {
        return Err(Error::invalid("text needs at least one word"));
    }
    let found = atlas.store(|store| {
        let mut found = Vec::new();
        for kind in NOTED {
            // A kind is called like its table.
            let (name, slug, open) = match *kind {
                "habit" => ("name", "slug", "1"),
                "chapter" => ("title", "NULL", "1"),
                _ => ("title", "NULL", "completed_at IS NULL"),
            };
            let sql = format!(
                "SELECT id, {name}, {slug}, {open} FROM {kind} WHERE archived_at IS NULL ORDER BY id"
            );
            found.extend(store.query(&sql, [], |row| {
                let (id, name): (i64, String) = (row.get(0)?, row.get(1)?);
                let (slug, open): (Option<String>, bool) = (row.get(2)?, row.get(3)?);
                Ok((
                    name.clone(),
                    object!({
                        "kind": kind, "id": id, "slug": slug, "name": name,
                        "completed": (!open).then_some(true),
                    }),
                ))
            })?);
        }
        for metric in trackers::metrics(store, false)?.iter().filter(|metric| is_yours(metric)) {
            let thing = object!({ "kind": "metric", "slug": metric.slug, "name": metric.name });
            found.push((metric.name.clone(), thing));
        }
        for note in store.rows::<crate::db::Note>("ORDER BY id DESC", [])? {
            let thing = object!({
                "kind": "note", "id": note.id, "text": note.text, "day": note.occurred_on,
            });
            found.push((note.text, thing));
        }
        Ok(found)
    })?;
    let mut found: Vec<Value> = found
        .into_iter()
        .filter(|(name, _)| {
            let name = name.to_lowercase();
            words.iter().all(|word| name.contains(word))
        })
        .map(|(_, thing)| thing)
        .collect();
    let more = found.len().saturating_sub(MOST);
    found.truncate(MOST);
    read(object!({ "found": found, "left_out": (more > 0).then_some(more) }))
}
