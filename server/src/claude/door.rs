//! From a tool's call to the routes of Atlas and back, in a form that is short to read.

use std::fmt::Display;
use std::sync::{Arc, Mutex, PoisonError};

use rusqlite::params;
use serde_json::{Map, json as object};

use super::tools::{Does, Done, TOOLS, Take, Takes};
use crate::app::{App, Call, Route};
use crate::base::*;
use crate::db::ClaudeChange;

const CHANGES_KEPT: i64 = 200;
/// The same thing added again within this time is taken for a repeat.
const REPEAT_US: i64 = 2 * 60 * 1_000_000;

pub type Asked = Map<String, Value>;

pub struct Door {
    app: Arc<App>,
    routes: Vec<Route>,
    /// Held by a change from start to end, so a repeat waits for the first and then finds it.
    changing: Mutex<()>,
}

/// One call being answered.
pub struct Visit<'a> {
    door: &'a Door,
    pub clock: Clock,
}

impl Door {
    pub fn new(app: Arc<App>) -> Self {
        Self {
            app,
            routes: crate::routes(),
            changing: Mutex::default(),
        }
    }

    pub fn call(&self, name: &str, mut asked: Asked, clock: Clock) -> Result<Value> {
        let tool = TOOLS.iter().find(|tool| tool.name == name);
        let tool = tool.ok_or_else(|| Error::Invalid(format!("no tool {}", quoted(name))))?;
        let again = match tool.does {
            Does::Adds => asked.shift_remove("again") == Some(true.into()),
            _ => false,
        };
        let visit = Visit { door: self, clock };
        visit.store(|store| read(store, tool.takes, &mut asked))?;
        if tool.does == Does::Reads {
            let done = (tool.run)(&visit, asked)?;
            return visit.store(|store| Ok(short(store, done.answer)));
        }
        let _turn = self.changing.lock().unwrap_or_else(PoisonError::into_inner);
        if tool.does == Does::Adds
            && !again
            && let Some(first) = visit.store(|store| repeated(store, name, &asked))?
        {
            return Ok(object!({
                "already_done": "The same thing was added moments ago, so nothing was added now. \
                                 This is what it gave. If it should be there twice, send again: true.",
                "result": first,
            }));
        }
        let Done { answer, words } = (tool.run)(&visit, asked.clone())?;
        visit.store(|store| {
            let answer = short(store, answer);
            store.add(ClaudeChange {
                id: 0,
                made_at: store.now(),
                tool: name.to_owned(),
                words,
                asked: Json(asked.into()),
                answer: Json(answer.clone()),
            })?;
            store.run(
                "DELETE FROM claude_change WHERE id NOT IN
                     (SELECT id FROM claude_change ORDER BY id DESC LIMIT ?)",
                [CHANGES_KEPT],
            )?;
            Ok(answer)
        })
    }
}

/// The answer the same call got moments ago.
fn repeated(store: &Store<'_>, tool: &str, asked: &Asked) -> Result<Option<Value>> {
    let since = Instant(store.now().0 - REPEAT_US);
    let recent: Vec<ClaudeChange> = store.rows(
        "WHERE tool = ? AND made_at >= ? ORDER BY id DESC",
        params![tool, since],
    )?;
    let asked = Value::from(asked.clone());
    let mut recent = recent.into_iter();
    Ok(recent
        .find(|row| row.asked.0 == asked)
        .map(|row| row.answer.0))
}

impl Visit<'_> {
    pub fn store<T>(&self, work: impl FnOnce(&Store<'_>) -> Result<T>) -> Result<T> {
        self.door.app.store(self.clock, work)
    }

    /// Asks a route as the web app would. `parts` fill the `{…}` of its path.
    pub fn ask(
        &self,
        method: &str,
        path: &str,
        parts: &[(&str, &dyn Display)],
        query: Asked,
        body: Option<Value>,
    ) -> Result<Value> {
        let mut routes = self.door.routes.iter();
        let route = routes.find(|route| route.method == method && route.path == path);
        let route = route.unwrap_or_else(|| panic!("a tool asks {method} {path}: no such route"));
        let text = |value: Value| match value {
            Value::String(text) => text,
            other => other.to_string(),
        };
        let request = Request {
            path: parts
                .iter()
                .map(|(name, part)| ((*name).to_owned(), part.to_string()))
                .collect(),
            query: query.into_iter().map(|(k, v)| (k, text(v))).collect(),
            body: body
                .map(|body| body.to_string().into_bytes())
                .unwrap_or_default(),
            ..Request::default()
        };
        let reply = (route.answer)(&Call {
            app: &self.door.app,
            request: &request,
            clock: self.clock,
        })?;
        Ok(serde_json::from_slice(&reply.body).unwrap_or(Value::Null))
    }

    pub fn get(&self, path: &str, query: Asked) -> Result<Value> {
        self.ask("GET", path, &[], query, None)
    }
}

/// Checks what was sent against what the tool takes, and turns days and times into the form the
/// routes read.
fn read(store: &Store<'_>, takes: &[Take], asked: &mut Asked) -> Result<()> {
    if let Some(name) = asked
        .keys()
        .find(|name| !takes.iter().any(|take| take.name == **name))
    {
        let known: Vec<_> = takes.iter().map(|take| take.name).collect();
        return Err(Error::Invalid(format!(
            "{} is not something this tool takes; it takes {}",
            quoted(name),
            known.join(", ")
        )));
    }
    for take in takes {
        let Some(value) = asked.get_mut(take.name) else {
            if take.needed {
                return Err(Error::Invalid(format!("{} is needed", take.name)));
            }
            continue;
        };
        let Some(text) = value.as_str() else {
            continue;
        };
        *value = match take.kind {
            Takes::Day => {
                let day = match text {
                    "today" => Some(store.today()),
                    "yesterday" => Some(store.today() - 1),
                    "tomorrow" => Some(store.today() + 1),
                    text => Day::parse(text),
                };
                let day = day.ok_or_else(|| {
                    Error::Invalid(format!("{}: {} is not a day", take.name, quoted(text)))
                })?;
                day.to_string().into()
            }
            Takes::Time => {
                let time = local_instant(store.zone, text).ok_or_else(|| {
                    Error::Invalid(format!("{}: {} is not a time", take.name, quoted(text)))
                })?;
                time.to_string().into()
            }
            _ => continue,
        };
    }
    Ok(())
}

/// Bookkeeping, and what is only for drawing.
const LEFT_OUT: [&str; 13] = [
    "created_at",
    "updated_at",
    "organized_at",
    "position",
    "provider",
    "external_event_id",
    "weight",
    "weight_share",
    "capture_item_id",
    "open_children",
    "segments",
    "pin_rank",
    "trend",
];

/// An answer without what says nothing (empty fields, bookkeeping), with times as the clock on
/// the wall shows them.
fn short(store: &Store<'_>, value: Value) -> Value {
    match value {
        Value::Array(items) => items.into_iter().map(|item| short(store, item)).collect(),
        Value::Object(fields) => fields
            .into_iter()
            .filter(|(name, value)| !value.is_null() && !LEFT_OUT.contains(&name.as_str()))
            .map(|(name, value)| {
                let value = field(store, &name, value);
                (name, value)
            })
            .collect(),
        Value::Number(number) if number.is_f64() => {
            let number = number.as_f64().unwrap_or_default();
            fixed(number, 2).into()
        }
        other => other,
    }
}

fn field(store: &Store<'_>, name: &str, value: Value) -> Value {
    if name == "path"
        && let Value::Array(above) = &value
    {
        let titles = above.iter().filter_map(|item| item["title"].as_str());
        return titles.collect::<Vec<_>>().join(" > ").into();
    }
    if name.ends_with("_at")
        && let Some(at) = value.as_str().and_then(Instant::parse)
    {
        let (day, minutes) = store.local(at);
        return format!("{day}T{}", clock(minutes)).into();
    }
    let minutes_of_day = name.ends_with("_offset") || CLOCKS.contains(&name);
    match value.as_f64() {
        Some(minutes) if minutes_of_day => clock(minutes).into(),
        _ => short(store, value),
    }
}

/// Minutes from midnight that are not called an offset.
const CLOCKS: [&str; 2] = ["sleep_average_bedtime", "sleep_average_wake"];

/// Minutes from midnight as "07:05"; before midnight they are negative.
pub fn clock(minutes: f64) -> String {
    let minutes = (minutes.floor() as i64).rem_euclid(MINUTES_A_DAY as i64);
    format!("{:02}:{:02}", minutes / 60, minutes % 60)
}
