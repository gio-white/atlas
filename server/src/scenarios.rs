//! Whole conversations with the server, kept in `tests/scenarios/`: each request, when it was
//! sent, and what was answered. They were written while the server was rewritten from Python,
//! with the Python server's own answers, so they hold what Atlas has always said.
//!
//! After a change that is meant to change an answer, `UPDATE_SCENARIOS=1 cargo test scenarios`
//! writes the new ones, and the diff shows what changed.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::Request;
use serde::{Deserialize, Serialize};
use tower::ServiceExt;

use crate::app::App;
use crate::base::{Clock, Day, Instant, Value};
use crate::settings::Settings;
use crate::{captures, db, demo, routes, web};

/// A line of a file: the start of a conversation, or one request of it.
#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum Line {
    /// On an empty database, or on the demo data of 24 December 2026.
    Start {
        scenario: String,
        demo: bool,
    },
    Ask(Ask),
}

#[derive(Deserialize, Serialize)]
struct Ask {
    at: String,
    ask: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    body: Option<Value>,
    status: u16,
    /// Left out when it is long, or says why a request could not be read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    answer: Option<Value>,
}

fn begin(demo: bool) -> (Arc<App>, Router) {
    let zone = |name: &str| (name == "ATLAS_TZ").then(|| "Europe/Rome".to_owned());
    let settings = Settings::from(zone).unwrap();
    let clock = Clock(Instant::parse("2026-12-24T09:00:00Z"));
    let db = db::open_in_memory(&settings.zone, clock).unwrap();
    let app = Arc::new(App::new(db, settings));
    if demo {
        let day = Day::parse("2026-12-24").unwrap();
        app.store(clock, |store| {
            demo::load(store, day, demo::Demo::Weeks, false)
        })
        .unwrap();
    }
    let router = web::router(app.clone(), routes(), None);
    (app, router)
}

async fn answer(app: &App, router: &Router, ask: &Ask) -> (u16, Option<Value>) {
    let (method, address) = ask.ask.split_once(' ').unwrap();
    let request = Request::builder()
        .method(method)
        .uri(address)
        .header("host", "localhost")
        .header("x-atlas-now", &ask.at)
        .body(match &ask.body {
            Some(body) => Body::from(body.to_string()),
            None => Body::empty(),
        })
        .unwrap();
    let response = router.clone().oneshot(request).await.unwrap();
    let status = response.status().as_u16();
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    if address.starts_with("/captures") && method == "POST" {
        // The server does this in the background.
        captures::work(app, Clock(Instant::parse(&ask.at)));
    }
    (status, serde_json::from_slice(&bytes).ok())
}

/// Where two answers first differ.
fn difference(was: &Value, is: &Value, at: &str) -> Option<String> {
    match (was, is) {
        (Value::Object(was), Value::Object(is)) => {
            let names = was.keys().chain(is.keys());
            names.into_iter().find_map(|name| {
                let one = |side: &serde_json::Map<String, Value>| {
                    side.get(name).cloned().unwrap_or("(not there)".into())
                };
                difference(&one(was), &one(is), &format!("{at}.{name}"))
            })
        }
        (Value::Array(was), Value::Array(is)) if was.len() == is.len() => {
            let mut pairs = was.iter().zip(is).enumerate();
            pairs.find_map(|(index, (was, is))| difference(was, is, &format!("{at}[{index}]")))
        }
        _ => (was != is).then(|| format!("{at}: was {was}, is {is}")),
    }
}

async fn play(file: &Path, update: bool) -> Vec<String> {
    let mut problems = Vec::new();
    let mut lines = Vec::new();
    let mut now = begin(false);
    let mut name = String::new();
    for line in std::fs::read_to_string(file).unwrap().lines() {
        let mut line = serde_json::from_str(line).unwrap();
        match &mut line {
            Line::Start { scenario, demo } => {
                now = begin(*demo);
                name.clone_from(scenario);
            }
            Line::Ask(ask) => {
                let (status, answer) = answer(&now.0, &now.1, ask).await;
                let found = if status == ask.status {
                    let nothing = Value::Null;
                    let is = answer.as_ref().unwrap_or(&nothing);
                    ask.answer.as_ref().and_then(|was| difference(was, is, "$"))
                } else {
                    Some(format!("status was {}, is {status}", ask.status))
                };
                if let Some(found) = found {
                    problems.push(format!("{name}: {} at {}\n    {found}", ask.ask, ask.at));
                }
                ask.status = status;
                if ask.answer.is_some() {
                    ask.answer = answer;
                }
            }
        }
        lines.push(serde_json::to_string(&line).unwrap());
    }
    if update && !problems.is_empty() {
        std::fs::write(file, lines.join("\n") + "\n").unwrap();
        return Vec::new();
    }
    problems
}

fn check(name: &str) {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/scenarios");
    let file: PathBuf = folder.join(format!("{name}.jsonl"));
    let update = std::env::var_os("UPDATE_SCENARIOS").is_some();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let problems = runtime.block_on(play(&file, update));
    assert!(
        problems.is_empty(),
        "{} answers changed; the first:\n{}",
        problems.len(),
        problems[..problems.len().min(5)].join("\n")
    );
}

macro_rules! scenarios {
    ($($name:ident = $file:literal),+ $(,)?) => {$(
        #[test]
        fn $name() {
            check($file);
        }
    )+};
}
scenarios! {
    api = "api",
    captures_and_notes = "captures",
    challenges = "challenges",
    demo_data = "demo",
    habits = "habits",
    health = "health",
    library = "library",
    prism = "prism",
    quests = "quests",
    screen_and_sleep = "screen-and-sleep",
    sessions = "sessions",
    trackers = "trackers",
}
