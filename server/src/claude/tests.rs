use std::sync::Arc;

use axum::body::{Body, to_bytes};
use axum::http::{Request as HttpRequest, StatusCode};
use serde_json::json as object;
use tower::ServiceExt;

use super::door::{Asked, Door};
use super::tools::{Does, TOOLS};
use super::{PATH, described};
use crate::app::App;
use crate::base::*;
use crate::settings::Settings;
use crate::{db, demo, routes, web};

const NOW: &str = "2026-12-24T09:00:00Z";

fn at(time: &str) -> Clock {
    Clock(Instant::parse(time))
}

/// The demo data of 24 December 2026, in Rome.
fn atlas() -> (Arc<App>, Door) {
    let zone = |name: &str| (name == "ATLAS_TZ").then(|| "Europe/Rome".to_owned());
    let settings = Settings::from(zone).unwrap();
    let db = db::open_in_memory(&settings.zone, at(NOW)).unwrap();
    let app = Arc::new(App::new(db, settings));
    let day = Day::parse("2026-12-24").unwrap();
    app.store(at(NOW), |store| {
        demo::load(store, day, demo::Demo::Weeks, false)
    })
    .unwrap();
    (app.clone(), Door::new(app))
}

fn asked(value: Value) -> Asked {
    match value {
        Value::Object(fields) => fields,
        _ => panic!("arguments are an object"),
    }
}

fn call_at(door: &Door, time: &str, tool: &str, value: Value) -> Result<Value> {
    door.call(tool, asked(value), at(time))
}

fn call(door: &Door, tool: &str, value: Value) -> Value {
    call_at(door, NOW, tool, value).unwrap_or_else(|error| panic!("{tool}: {error}"))
}

fn refused(door: &Door, tool: &str, value: Value) -> String {
    match call_at(door, NOW, tool, value) {
        Err(error) => error.to_string(),
        Ok(answer) => panic!("{tool} should be refused, gave {answer}"),
    }
}

/// What Settings lists, newest first.
fn changes(app: &App) -> Vec<String> {
    app.store(at(NOW), |store| {
        store.query(
            "SELECT words FROM claude_change ORDER BY id DESC",
            [],
            |row| row.get(0),
        )
    })
    .unwrap()
}

#[test]
fn no_tool_deletes_and_each_is_described() {
    for tool in TOOLS {
        for word in ["delete", "remove", "import", "archive"] {
            assert!(!tool.name.contains(word), "{}", tool.name);
        }
        assert!(!tool.about.is_empty() && !tool.title.is_empty());
        let described = described(tool);
        let hints = described.annotations.unwrap();
        assert_eq!(hints.read_only_hint, Some(tool.does == Does::Reads));
        let fields = &described.input_schema["properties"];
        assert_eq!(fields.get("again").is_some(), tool.does == Does::Adds);
    }
}

#[test]
fn every_read_answers_briefly_and_leaves_no_trace() {
    let (app, door) = atlas();
    let mut seen = Vec::new();
    for (tool, value) in [
        ("find", object!({ "text": "RUN" })),
        ("get_day", object!({})),
        ("get_day", object!({ "day": "yesterday" })),
        ("get_week", object!({})),
        ("get_habits", object!({ "day": "2026-12-20" })),
        ("get_quests", object!({})),
        ("get_quests", object!({ "kind": "ambition", "id": 1 })),
        ("get_quests", object!({ "kind": "goal", "id": 1 })),
        ("get_quests", object!({ "kind": "side_quest", "id": 1 })),
        ("list_tasks", object!({})),
        ("get_sleep", object!({ "days": 30 })),
        ("get_screen_time", object!({ "period": "month" })),
        ("get_values", object!({ "metric": "pushups" })),
    ] {
        let answer = call(&door, tool, value).to_string();
        assert!(answer.len() < 25_000, "{tool} gives {} bytes", answer.len());
        assert!(!answer.contains(":null") && !answer.contains("created_at"));
        seen.push(tool);
    }
    for tool in TOOLS.iter().filter(|tool| tool.does == Does::Reads) {
        assert!(seen.contains(&tool.name), "{} is not tried", tool.name);
    }
    assert!(changes(&app).is_empty());
}

#[test]
fn finds_by_every_word() {
    let (_, door) = atlas();
    let found = call(&door, "find", object!({ "text": "marathon HALF" }));
    assert_eq!(found["found"][0]["kind"], "goal");
    assert_eq!(found["found"][0]["name"], "Run a half marathon");
    let none = call(&door, "find", object!({ "text": "half zebra" }));
    assert_eq!(none["found"], object!([]));
    // Screen apps have metrics too, but not for logging on.
    let apps = call(&door, "find", object!({ "text": "youtube" }));
    assert_eq!(apps["found"], object!([]));
}

#[test]
fn lists_open_tasks_unless_asked_otherwise() {
    let (_, door) = atlas();
    let of = |value| match call(&door, "list_tasks", value) {
        Value::Array(tasks) => tasks,
        other => panic!("{other}"),
    };
    let open = of(object!({}));
    assert!(!open.is_empty() && open.iter().all(|task| task["status"] != "completed"));
    let done = of(object!({ "status": "completed" }));
    assert!(!done.is_empty() && done.iter().all(|task| task["status"] == "completed"));
    let inbox = of(object!({ "inbox": true }));
    assert!(!inbox.is_empty() && inbox.iter().all(|task| task["inbox"] == true));
}

#[test]
fn every_change_is_made_and_said() {
    let (app, door) = atlas();
    let said = |words: &str| assert_eq!(changes(&app)[0], words);

    let task = call(
        &door,
        "add_task",
        object!({ "title": "Renew library card", "due_on": "tomorrow" }),
    );
    let id = &task["id"];
    assert_eq!(
        (&task["due_on"], &task["inbox"]),
        (&"2026-12-25".into(), &true.into())
    );
    said("Added the task “Renew library card” to the Inbox");

    let task = call(
        &door,
        "place_task",
        object!({ "id": id, "parent_kind": "goal", "parent_id": 3 }),
    );
    assert_eq!(task["path"], "Run a half marathon");
    said("Moved the task “Renew library card” under “Run a half marathon”");
    call(
        &door,
        "place_task",
        object!({ "id": id, "standalone": true }),
    );
    said("Moved the task “Renew library card” out of the Inbox, on its own");

    let task = call(
        &door,
        "change_task",
        object!({ "id": id, "title": "Library card", "due_on": "" }),
    );
    assert_eq!(task.get("due_on"), None);
    said("Changed the title, due date of the task “Library card”");

    let session = call(
        &door,
        "plan_session",
        object!({
            "task_id": id, "start_at": "2026-12-26T09:00", "end_at": "2026-12-26T10:00",
        }),
    );
    // Said and answered as the clock on the wall shows it, not in UTC.
    assert_eq!(session["start_at"], "2026-12-26T09:00");
    said("Planned “Library card” on 26 Dec 2026, 09:00 to 10:00");
    let session = &session["id"];
    let moved = object!({
        "id": session, "start_at": "2026-12-26T11:00", "end_at": "2026-12-26T12:00",
    });
    call(&door, "change_session", moved);
    said("Moved a session: “Library card” on 26 Dec 2026, 11:00 to 12:00");
    for (state, status) in [
        ("cancelled", "cancelled"),
        ("planned", "scheduled"),
        ("done", "completed"),
        ("planned", "scheduled"),
    ] {
        let answer = call(
            &door,
            "change_session",
            object!({ "id": session, "state": state }),
        );
        assert_eq!(answer["status"], status);
    }
    said("Took back the answer to “Library card” on 26 Dec 2026, 11:00 to 12:00");

    call(
        &door,
        "change_task",
        object!({ "id": id, "status": "completed" }),
    );
    said("Completed the task “Library card”");

    let mark = |result: &str| {
        let value = object!({ "habit": "wake-early", "day": "yesterday", "result": result });
        call(&door, "answer_habit", value);
        let habits = call(&door, "get_day", object!({ "day": "yesterday" }))["habits"].clone();
        let mut habits = habits.as_array().unwrap().iter();
        habits.find(|habit| habit["slug"] == "wake-early").unwrap()["status"].clone()
    };
    assert_eq!(mark("done"), "done");
    said("Marked “Wake up early” as done for 23 Dec 2026");
    assert_eq!(mark("not_done"), "not_done");
    said("Marked “Wake up early” as not done for 23 Dec 2026");
    mark("clear");
    said("Cleared the answer to “Wake up early” for 23 Dec 2026");

    let entry = call(
        &door,
        "log_value",
        object!({ "metric": "pushups", "value": 40, "day": "yesterday" }),
    );
    said("Logged 40 reps on “Pushups” for 23 Dec 2026");
    let entry = call(
        &door,
        "change_value",
        object!({ "id": entry["id"], "value": 45 }),
    );
    assert_eq!(
        (&entry["value_num"], &entry["occurred_on"]),
        (&45.0.into(), &"2026-12-23".into())
    );
    said("Corrected a value to 45 reps on “Pushups” for 23 Dec 2026");

    let note = object!({ "text": "Knee felt fine", "link_kind": "goal", "link_id": 3 });
    call(&door, "add_note", note);
    said("Added a note to “Run a half marathon”: “Knee felt fine”");

    // Every tool that changes something was tried above.
    let tried: Vec<String> = app
        .store(at(NOW), |store| {
            store.query("SELECT DISTINCT tool FROM claude_change", [], |row| {
                row.get(0)
            })
        })
        .unwrap();
    for tool in TOOLS.iter().filter(|tool| tool.does != Does::Reads) {
        assert!(tried.iter().any(|name| name == tool.name), "{}", tool.name);
    }
}

#[test]
fn a_repeat_is_added_once() {
    let (app, door) = atlas();
    let value = || object!({ "metric": "pushups", "value": 40 });
    let first = call(&door, "log_value", value());
    let repeat = call_at(&door, "2026-12-24T09:01:59Z", "log_value", value()).unwrap();
    assert_eq!(repeat["result"], first);
    assert!(repeat["already_done"].is_string());
    assert_eq!(changes(&app).len(), 1);

    // Another value, a later time, or saying so makes a second one.
    call(
        &door,
        "log_value",
        object!({ "metric": "pushups", "value": 41 }),
    );
    let mut meant = value();
    meant["again"] = true.into();
    assert_ne!(call(&door, "log_value", meant)["id"], first["id"]);
    let later = call_at(&door, "2026-12-24T09:10:00Z", "log_value", value()).unwrap();
    assert!(later["id"].is_number());
    assert_eq!(changes(&app).len(), 4);
}

#[test]
fn what_it_may_not_do_is_refused_and_changes_nothing() {
    let (app, door) = atlas();
    let screen = refused(
        &door,
        "log_value",
        object!({ "metric": "youtube", "value": 10 }),
    );
    assert_eq!(
        screen,
        "“YouTube” is not logged by hand, so it can't be changed from here"
    );
    let entries: Vec<i64> = app
        .store(at(NOW), |store| {
            store.query(
                "SELECT entry.id FROM entry JOIN metric ON metric.id = metric_id
                 WHERE origin = 'SCREEN' LIMIT 1",
                [],
                |row| row.get(0),
            )
        })
        .unwrap();
    refused(
        &door,
        "change_value",
        object!({ "id": entries[0], "value": 1 }),
    );

    for (tool, value, why) in [
        ("delete_task", object!({ "id": 1 }), "no tool 'delete_task'"),
        ("add_task", object!({}), "title is needed"),
        (
            "add_task",
            object!({ "title": "x", "weight": 3 }),
            "'weight' is not something",
        ),
        (
            "add_task",
            object!({ "title": "x", "due_on": "soon" }),
            "due_on: 'soon' is not a day",
        ),
        ("change_task", object!({ "id": 1 }), "say what to change"),
        (
            "change_task",
            object!({ "id": 9999, "title": "x" }),
            "not found",
        ),
        ("get_sleep", object!({ "days": 400 }), "from 1 to 60"),
        ("get_quests", object!({ "id": 1 }), "go together"),
        (
            "change_session",
            object!({ "id": 1, "state": "done", "start_at": "2026-12-26T11:00" }),
            "either new times or a state",
        ),
    ] {
        let said = refused(&door, tool, value);
        assert!(said.contains(why), "{tool}: {said}");
    }
    assert!(changes(&app).is_empty());
}

#[test]
fn only_the_newest_changes_are_kept() {
    let (app, door) = atlas();
    for number in 0..203 {
        call(
            &door,
            "add_note",
            object!({ "text": format!("Note {number}") }),
        );
    }
    let kept = changes(&app);
    assert_eq!(kept.len(), 200);
    assert_eq!(kept[0], "Added a note: “Note 202”");
}

/// The protocol itself, through the same checks as every other request.
#[tokio::test]
async fn speaks_mcp_to_this_computer_only() {
    let (app, _) = atlas();
    let router = web::router(app, routes(), None);
    let send = async |host: &str, origin: Option<&str>, message: Value| {
        let mut request = HttpRequest::post(PATH)
            .header("host", host)
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream");
        if let Some(origin) = origin {
            request = request.header("origin", origin);
        }
        let request = request.body(Body::from(message.to_string())).unwrap();
        let response = router.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    };
    let list = object!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });
    let (status, answer) = send("127.0.0.1:8000", None, list.clone()).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        answer["result"]["tools"].as_array().unwrap().len(),
        TOOLS.len()
    );
    let asks = |tool: &str| {
        object!({
            "jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": { "name": tool, "arguments": {} },
        })
    };
    let (_, answer) = send("localhost:8000", None, asks("get_week")).await;
    let text = answer["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("week_start"));
    let (_, answer) = send("localhost:8000", None, asks("drop_everything")).await;
    assert_eq!(answer["result"]["isError"], true);

    // Your other devices reach the web app under this name, but not Claude's door.
    for host in ["evil.example", "laptop.tail1234.ts.net"] {
        let (status, _) = send(host, None, list.clone()).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{host}");
    }
    let elsewhere = Some("https://evil.example");
    let (status, _) = send("127.0.0.1:8000", elsewhere, list).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}
