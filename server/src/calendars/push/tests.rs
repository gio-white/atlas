//! Sending sessions, against a small stand-in for Google that can lose answers and be edited.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, mpsc};

use axum::Router;
use axum::body::Bytes;
use axum::http::{Method, StatusCode, Uri};

use super::*;
use crate::settings::Settings;

#[derive(Default)]
struct Account {
    /// The Atlas calendar, once it was asked for, and its events by id.
    calendar: Option<BTreeMap<String, Value>>,
    /// Requests that changed something, such as "POST events".
    changes: Vec<String>,
    /// Does the next change but answers with an error.
    loses_an_answer: bool,
    /// Answers nothing but errors.
    down: bool,
}

impl Account {
    fn answer(&mut self, method: &Method, path: &str, body: &[u8]) -> (u16, Value) {
        if self.down {
            return (500, json!({"error": {"message": "backend"}}));
        }
        let body: Value = serde_json::from_slice(body).unwrap_or_default();
        let parts: Vec<&str> = path["/calendar/v3/".len()..].split('/').collect();
        if method != Method::GET {
            self.changes
                .push(format!("{method} {}", parts[parts.len().min(3) - 1]));
        }
        if parts.len() == 1 {
            self.calendar = Some(BTreeMap::new());
            return (200, json!({"id": "atlas"}));
        }
        let Some(events) = &mut self.calendar else {
            return (404, json!({"error": {"message": "Not Found"}}));
        };
        let answer = match (method.as_str(), parts.get(3)) {
            ("GET", _) if parts.len() == 2 => (200, json!({"id": "atlas"})),
            ("GET", _) => (200, json!({"items": events.values().collect::<Vec<_>>()})),
            ("POST", _) => {
                let id = body["id"].as_str().unwrap().to_owned();
                if events.contains_key(&id) {
                    return (409, json!({}));
                }
                events.insert(id, body);
                (200, json!({}))
            }
            (_, Some(id)) if !events.contains_key(*id) => return (404, json!({})),
            ("PUT", Some(id)) => {
                let mut event = body;
                event["id"] = (*id).into();
                events.insert((*id).to_owned(), event);
                (200, json!({}))
            }
            (_, id) => {
                events.remove(*id.unwrap());
                (200, json!({}))
            }
        };
        if method != Method::GET && std::mem::take(&mut self.loses_an_answer) {
            return (503, json!({}));
        }
        answer
    }
}

/// Atlas with a connected account that sends its sessions.
struct Plan {
    app: App,
    google: Arc<Mutex<Account>>,
}

impl Plan {
    fn new() -> Self {
        let google = Arc::new(Mutex::new(Account::default()));
        let settings = Settings::from(|name| {
            let value = match name {
                "ATLAS_TZ" => "Europe/Rome".to_owned(),
                "ATLAS_GOOGLE_CLIENT_ID" | "ATLAS_GOOGLE_CLIENT_SECRET" => "test".to_owned(),
                "ATLAS_GOOGLE_STANDIN" => serve(google.clone()),
                _ => return None,
            };
            Some(value)
        });
        let settings = settings.unwrap();
        let db = crate::db::open_in_memory(&settings.zone, noon()).unwrap();
        let plan = Self {
            app: App::new(db, settings),
            google,
        };
        plan.run(
            "INSERT INTO google_account VALUES (1, 'me@example.com', 'r', 't',
                 '2027-01-01 00:00:00', '2026-12-24 00:00:00', '2026-12-24 00:00:00');
             INSERT INTO task (id, title, status, priority, position, created_at, updated_at)
                 VALUES (1, 'Write', 'TODO', 'NORMAL', 0, '2026-12-24', '2026-12-24');",
        );
        let store = |store: &Store<'_>| adopt(store, "me@example.com", true, true);
        plan.app.store(noon(), store).unwrap();
        plan
    }

    fn run(&self, sql: &str) {
        let done = |store: &Store<'_>| Ok(store.db.execute_batch(sql)?);
        self.app.store(noon(), done).unwrap();
    }

    /// Plans a session on 24 December, in UTC.
    fn session(&self, id: i64, start: &str, end: &str) {
        self.run(&format!(
            "INSERT INTO time_block VALUES ({id}, 1, '2026-12-24 {start}:00.000000',
                 '2026-12-24 {end}:00.000000', 'SCHEDULED', 'INTERNAL', NULL,
                 '2026-12-24 00:00:00', '2026-12-24 00:00:00')"
        ));
    }

    fn push(&self, check: bool) -> bool {
        push(&self.app, noon(), check).unwrap()
    }

    fn google(&self) -> MutexGuard<'_, Account> {
        self.google.lock().unwrap()
    }

    /// Each event as "title start", oldest first.
    fn shown(&self) -> Vec<String> {
        let google = self.google();
        let events = google.calendar.iter().flat_map(BTreeMap::values);
        let told = |event: &Value| {
            let start = event["start"]["dateTime"].as_str().unwrap();
            format!("{} {}", event["summary"].as_str().unwrap(), &start[11..16])
        };
        let mut shown: Vec<String> = events.map(told).collect();
        shown.sort();
        shown
    }

    fn state(&self) -> Sending {
        self.app.store(noon(), Sending::now).unwrap()
    }
}

fn noon() -> Clock {
    Clock(Instant::parse("2026-12-24T12:00:00Z"))
}

/// Starts the stand-in on a free port and gives its address.
fn serve(google: Arc<Mutex<Account>>) -> String {
    let (told, address) = mpsc::channel();
    thread::spawn(move || {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async {
            let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            told.send(door.local_addr().unwrap()).unwrap();
            let answer = async move |method: Method, uri: Uri, body: Bytes| {
                let mut google = google.lock().unwrap();
                let (status, answer) = google.answer(&method, uri.path(), &body);
                (StatusCode::from_u16(status).unwrap(), answer.to_string())
            };
            axum::serve(door, Router::new().fallback(answer))
                .await
                .unwrap();
        });
    });
    format!("http://{}", address.recv().unwrap())
}

#[test]
fn only_what_changed_is_sent() {
    let plan = Plan::new();
    plan.session(1, "14:00", "15:00");
    plan.session(2, "16:00", "17:00");
    assert_eq!(plan.state().pending, 2);
    assert!(plan.push(false));
    assert_eq!(plan.shown(), ["Write 14:00", "Write 16:00"]);
    let changes = plan.google().changes.split_off(0);
    assert_eq!(changes, ["POST calendars", "POST events", "POST events"]);

    assert!(plan.push(true));
    assert!(plan.google().changes.is_empty());

    plan.run("UPDATE time_block SET start_at = '2026-12-24 14:30:00.000000' WHERE id = 1");
    plan.run("DELETE FROM time_block WHERE id = 2");
    assert!(plan.push(false));
    assert_eq!(plan.shown(), ["Write 14:30"]);
    assert_eq!(plan.google().changes, ["DELETE events", "PUT events"]);
    assert_eq!(plan.state().pending, 0);
}

#[test]
fn a_lost_answer_never_leaves_a_second_copy() {
    let plan = Plan::new();
    assert!(plan.push(true));
    plan.session(1, "14:00", "15:00");
    plan.google().loses_an_answer = true;
    assert!(!plan.push(false));
    assert!(plan.state().error.is_some());
    assert!(plan.push(false));
    assert_eq!(plan.shown(), ["Write 14:00"]);
    assert!(plan.state().error.is_none());
}

#[test]
fn while_google_is_down_changes_wait() {
    let plan = Plan::new();
    plan.session(1, "14:00", "15:00");
    plan.google().down = true;
    assert!(!plan.push(false));
    let state = plan.state();
    assert_eq!(state.error.as_deref(), Some("Google answered 500: backend"));
    assert_eq!(state.pending, 1);
    plan.google().down = false;
    assert!(plan.push(false));
    assert_eq!(plan.shown(), ["Write 14:00"]);
}

#[test]
fn edits_made_in_google_are_put_back_and_your_own_events_stay() {
    let plan = Plan::new();
    plan.session(1, "14:00", "15:00");
    plan.session(2, "16:00", "17:00");
    plan.push(false);
    {
        let mut google = plan.google();
        let events = google.calendar.as_mut().unwrap();
        let ids: Vec<String> = events.keys().cloned().collect();
        events.get_mut(&ids[0]).unwrap()["summary"] = "Changed".into();
        events.remove(&ids[1]);
        let at = json!({"dateTime": "2026-12-24T20:00:00Z"});
        let mut yours = json!({"id": "yours", "summary": "Dinner", "start": at, "end": at});
        events.insert("yours".into(), yours.clone());
        yours["id"] = "left".into();
        yours["extendedProperties"] = json!({"private": {"atlas": "session"}});
        events.insert("left".into(), yours);
    }
    assert!(plan.push(true));
    assert_eq!(plan.shown(), ["Dinner 20:00", "Write 14:00", "Write 16:00"]);
}

#[test]
fn a_deleted_calendar_stops_sending() {
    let plan = Plan::new();
    plan.session(1, "14:00", "15:00");
    plan.push(false);
    plan.google().calendar = None;
    plan.push(true);
    let state = plan.state();
    assert!(!state.enabled);
    assert_eq!(state.error.as_deref(), Some(DELETED));
}

#[test]
fn turned_off_what_is_ahead_goes_and_the_past_stays() {
    let plan = Plan::new();
    plan.session(1, "09:00", "10:00");
    plan.session(2, "16:00", "17:00");
    plan.push(false);
    let off = |store: &Store<'_>| switch(store, false);
    plan.app.store(noon(), off).unwrap();
    assert!(plan.push(false));
    assert_eq!(plan.shown(), ["Write 09:00"]);
}
