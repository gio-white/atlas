//! Google Calendar beside your sessions on the Plan. Your calendars are only ever read
//! (`events.rs`); sessions go to a calendar of Atlas's own (`push.rs`). Sign-in is OAuth with
//! your own Google Cloud client. docs/domain/calendar.md

mod events;
mod google;
mod push;

use std::collections::HashMap;
use std::hash::Hash;
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::{Duration, Instant as Moment};

use serde::Serialize;
use url::Url;
use url::form_urlencoded::Serializer;

use crate::app::{App, Call, Route, outside, patch};
use crate::base::*;
use crate::db::{CalendarPush, CalendarSource, GoogleAccount};
use events::{Event, events};
use google::Google;
use push::Sending;

const CONSENT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const CALLBACK: &str = "/calendars/google/callback";
const READ: &str = "https://www.googleapis.com/auth/calendar.readonly";
/// Reaches only calendars this app made itself, never your own.
const SEND: &str = "https://www.googleapis.com/auth/calendar.app.created";
const PLAN: &str = "/quests/plan";

/// A calendar between two instants.
type Window = (i64, Instant, Instant);

/// What is kept while the server runs.
pub struct Calendars {
    events: Remembered<Window, Arc<Vec<Arc<Event>>>>,
    /// Sign-ins on their way through Google, by the secret that comes back with them.
    sign_ins: Remembered<String, SignIn>,
    pushing: Mutex<()>,
    wake: OnceLock<Sender<Clock>>,
}

impl Default for Calendars {
    fn default() -> Self {
        Self {
            events: Remembered::new(Duration::from_secs(5 * 60)),
            sign_ins: Remembered::new(Duration::from_secs(15 * 60)),
            pushing: Mutex::default(),
            wake: OnceLock::new(),
        }
    }
}

impl Calendars {
    /// Has sessions sent now rather than at the next look.
    fn push_now(&self, clock: Clock) {
        if let Some(wake) = self.wake.get() {
            // It only fails while Atlas is stopping.
            let _ = wake.send(clock);
        }
    }
}

/// Starts sending sessions to Google in the background.
pub fn start(app: &Arc<App>) {
    let _ = app.calendars.wake.set(push::start(app));
}

#[derive(Clone)]
struct SignIn {
    redirect_uri: String,
    return_to: String,
    /// Whether it also asked to keep a calendar of Atlas's own.
    send: bool,
}

pub fn routes() -> Vec<Route> {
    vec![
        outside("GET", "/calendars", |call| {
            json(call.store(|store| shown(store, call))?)
        }),
        patch("/calendars/{id}", |store, ask| {
            let visible = ask.body(|body| body.need("visible"))?;
            let id = ask.id()?;
            let mut calendar: CalendarSource = store
                .find(id)?
                .ok_or_else(|| Error::no_id("calendar", id))?;
            calendar.visible = visible;
            calendar.updated_at = store.now();
            store.save(&calendar)?;
            json(CalendarOut::from(calendar))
        }),
        outside("POST", "/calendars/sync", |call| {
            let google = Google::connected(call.app, call.clock)?;
            sync(&google.ok_or_else(|| Error::conflict("connect Google Calendar first"))?)?;
            json(call.store(|store| shown(store, call))?)
        }),
        outside("GET", "/calendars/events", |call| {
            let ask = call.request;
            let (start, end) = (ask.query_need("start")?, ask.query_need("end")?);
            json(events(call, start, end, ask.flag("refresh")?)?)
        }),
        outside("POST", "/calendars/google/connect", |call| {
            let (return_to, send) = call.request.body(|body| {
                let return_to = body.or("return_to", PLAN.to_owned())?;
                Ok((return_to, body.or("send_sessions", false)?))
            })?;
            let sending = call.store(push::known)?.is_some_and(|push| push.enabled);
            let url = consent(call, inside(&return_to), send || sending)?;
            json(serde_json::json!({ "url": url }))
        }),
        // Where Google sends the browser back. It always lands in the app, which says how it went.
        outside("GET", CALLBACK, |call| {
            let ask = call.request;
            let code: Option<String> = ask.query("code")?;
            let error: Option<String> = ask.query("error")?;
            let state: String = ask.query("state")?.unwrap_or_default();
            let failed = |why: &str| back(PLAN, &[("calendar", "error"), ("reason", why)]);
            match (error.filter(|why| !why.is_empty()), clean(code.as_deref())) {
                (Some(why), _) => failed(&why),
                (None, None) => failed("no code from Google"),
                (None, Some(code)) => match finish(call, &code, &state) {
                    Ok(return_to) => {
                        call.app.calendars.push_now(call.clock);
                        back(&return_to, &[("calendar", "connected")])
                    }
                    Err(error) => failed(&error.to_string()),
                },
            }
        }),
        outside("PUT", "/calendars/google/sessions", |call| {
            let enabled = call.request.body(|body| body.need("enabled"))?;
            let view = call.store(|store| {
                push::switch(store, enabled)?;
                shown(store, call)
            })?;
            // Google is told right after the answer.
            call.app.calendars.push_now(call.clock);
            json(view)
        }),
        outside("DELETE", "/calendars/google", |call| {
            let _turn = push::turn(call.app);
            if let Some(google) = Google::connected(call.app, call.clock)? {
                push::withdraw(&google)?;
                let forgotten = call.store(forget_accounts)?;
                for account in forgotten {
                    google::revoke(call.app, &account.refresh_token);
                }
                call.app.calendars.events.clear();
            }
            empty()
        }),
    ]
}

// --- What is shown -----------------------------------------------------------------------------

#[derive(Serialize)]
struct Shown {
    configured: bool,
    account: Option<String>,
    redirect_uri: String,
    calendars: Vec<CalendarOut>,
    sessions: Sending,
}

#[derive(Serialize)]
struct CalendarOut {
    id: i64,
    name: String,
    color: String,
    primary: bool,
    visible: bool,
    position: i64,
}

impl From<CalendarSource> for CalendarOut {
    fn from(row: CalendarSource) -> Self {
        Self {
            id: row.id,
            name: row.name,
            color: row.color,
            primary: row.primary,
            visible: row.visible,
            position: row.position,
        }
    }
}

/// The one connected account.
fn account(store: &Store<'_>) -> Result<Option<GoogleAccount>> {
    store.first("ORDER BY id LIMIT 1", [])
}

// --- Calendars ---------------------------------------------------------------------------------

/// Reads the account's list again: new calendars are added (shown if Google shows them), renamed
/// and recoloured ones updated, removed ones dropped. Your switches stay. The calendar Atlas sends
/// sessions to is left out: they are on the Plan already.
fn sync(google: &Google<'_>) -> Result<()> {
    let list = google.items(&["users", "me", "calendarList"], &[("maxResults", "250")]);
    let mut list = list.map_err(Error::from)?;
    // Google's order, with your main calendar first.
    list.sort_by_key(|item| item["primary"] != true);
    google.app().store(google.clock(), |store| {
        let Some(account) = account(store)? else {
            return Ok(());
        };
        let own = push::known(store)?.and_then(|push: CalendarPush| push.calendar_id);
        let mut before: Vec<CalendarSource> = store.rows("ORDER BY id", [])?;
        let mut position = 0;
        for item in list {
            let on = |name: &str| item[name] == true;
            let Some(id) = item["id"].as_str() else {
                continue;
            };
            if on("deleted") || on("hidden") || own.as_deref() == Some(id) {
                continue;
            }
            let word = |name: &str| item[name].as_str().filter(|word| !word.is_empty());
            let name = word("summaryOverride").or(word("summary")).unwrap_or(id);
            let known = before.iter().position(|row| row.external_id == id);
            let mut row = match known {
                Some(place) => before.remove(place),
                None => CalendarSource {
                    id: 0,
                    account_id: account.id,
                    external_id: id.to_owned(),
                    name: String::new(),
                    color: String::new(),
                    primary: false,
                    visible: on("selected") || on("primary"),
                    position: 0,
                    created_at: store.now(),
                    updated_at: store.now(),
                },
            };
            row.name = name.to_owned();
            row.color = word("backgroundColor").unwrap_or("#7c8db5").to_owned();
            row.primary = on("primary");
            row.position = position;
            row.updated_at = store.now();
            position += 1;
            match row.id {
                0 => store.insert(&mut row)?,
                _ => store.save(&row)?,
            }
        }
        for removed in before {
            store.delete::<CalendarSource>(removed.id)?;
        }
        Ok(())
    })?;
    google.app().calendars.events.clear();
    Ok(())
}

// --- Sign-in -----------------------------------------------------------------------------------

/// Google's consent page. Asking for `offline` and `consent` makes Google hand out a refresh
/// token every time, so connecting again always repairs a sign-in that expired.
fn consent(call: &Call<'_>, return_to: String, send: bool) -> Result<String> {
    let client = google::client(call.app)?;
    let redirect_uri = client
        .redirect_uri
        .clone()
        .unwrap_or_else(|| callback(call.request));
    let state = random(24)?;
    let scope = if send {
        format!("{READ} {SEND}")
    } else {
        READ.to_owned()
    };
    let query = Serializer::new(String::new())
        .extend_pairs([
            ("client_id", client.id.as_str()),
            ("redirect_uri", &redirect_uri),
            ("response_type", "code"),
            ("scope", &scope),
            ("access_type", "offline"),
            ("prompt", "consent"),
            ("include_granted_scopes", "true"),
            ("state", &state),
        ])
        .finish();
    let sign_in = SignIn {
        redirect_uri,
        return_to,
        send,
    };
    call.app.calendars.sign_ins.put(state, sign_in);
    Ok(format!("{CONSENT}?{query}"))
}

/// Trades the code for tokens, stores the account, and reads its calendars. Gives where to go
/// back to. A second account replaces the first: Atlas reads one.
fn finish(call: &Call<'_>, code: &str, state: &str) -> Result<String> {
    google::client(call.app)?;
    let sign_in = call.app.calendars.sign_ins.take(state).ok_or_else(|| {
        Error::invalid("this sign-in link has expired; start again from the Plan")
    })?;
    let proof = [
        ("code", code),
        ("redirect_uri", sign_in.redirect_uri.as_str()),
        ("grant_type", "authorization_code"),
    ];
    let tokens = google::tokens(call.app, &proof)?;
    let (Some(refresh), Some(access)) = (
        clean(tokens["refresh_token"].as_str()),
        clean(tokens["access_token"].as_str()),
    ) else {
        return Err(Error::Upstream(
            "Google did not return a refresh token; try connecting again".into(),
        ));
    };
    // Google lets you untick a permission. No `scope` in the answer means all of them.
    let granted: Vec<&str> = tokens["scope"]
        .as_str()
        .unwrap_or("")
        .split_whitespace()
        .collect();
    if !granted.is_empty() && !granted.contains(&READ) {
        return Err(Error::invalid(
            "Atlas needs to see your calendars; connect again and tick every box Google shows",
        ));
    }
    let allowed = if granted.is_empty() {
        sign_in.send
    } else {
        granted.contains(&SEND)
    };
    let now = call.clock.now();
    let mut account = GoogleAccount {
        id: 0,
        email: String::new(),
        refresh_token: refresh,
        access_token: Some(access),
        access_expires_at: google::expiry(&tokens, now).or(Some(now.plus_minutes(5))),
        created_at: now,
        updated_at: now,
    };
    let google = Google::with(call.app, call.clock, account.clone());
    let primary = google.get(&["calendars", "primary"], &[])?;
    account.email = primary["id"]
        .as_str()
        .unwrap_or("Google account")
        .to_owned();
    let account = {
        let _turn = push::turn(call.app);
        call.store(|store| {
            forget_accounts(store)?;
            let account = store.add(account)?;
            push::adopt(store, &account.email, allowed, sign_in.send)?;
            Ok(account)
        })?
    };
    sync(&Google::with(call.app, call.clock, account))?;
    Ok(sign_in.return_to)
}

/// Drops the account with its calendars, and gives what was dropped.
fn forget_accounts(store: &Store<'_>) -> Result<Vec<GoogleAccount>> {
    let accounts = store.rows("ORDER BY id", [])?;
    store.run("DELETE FROM calendar_source", [])?;
    store.run("DELETE FROM google_account", [])?;
    Ok(accounts)
}

fn shown(store: &Store<'_>, call: &Call<'_>) -> Result<Shown> {
    let calendars: Vec<CalendarSource> = store.rows("ORDER BY position, id", [])?;
    Ok(Shown {
        configured: call.app.settings.google.is_some(),
        account: account(store)?.map(|account| account.email),
        redirect_uri: callback(call.request),
        calendars: calendars.into_iter().map(CalendarOut::from).collect(),
        sessions: Sending::now(store)?,
    })
}

/// The callback at the address the browser used. Google accepts `http://` only for `localhost`,
/// so 127.0.0.1 is spelled that way (register this exact address on the client).
fn callback(ask: &Request) -> String {
    let scheme = match ask.header("x-forwarded-proto") {
        "https" => "https",
        _ => "http",
    };
    let base = Url::parse(&format!("{scheme}://{}", ask.header("host")));
    let host = base
        .as_ref()
        .ok()
        .and_then(Url::host_str)
        .unwrap_or("localhost");
    let host = if matches!(host, "127.0.0.1" | "[::1]") {
        "localhost"
    } else {
        host
    };
    let port = base.as_ref().ok().and_then(Url::port);
    let port = port.map(|port| format!(":{port}")).unwrap_or_default();
    format!("{scheme}://{host}{port}{CALLBACK}")
}

/// Only a page of this app: never another site.
fn inside(raw: &str) -> String {
    let home = || PLAN.to_owned();
    if !raw.starts_with('/') || raw.starts_with("//") || raw.contains('\\') {
        return home();
    }
    match Url::parse("http://atlas").and_then(|atlas| atlas.join(raw)) {
        Ok(url) if !url.path().starts_with("//") => url.path().to_owned(),
        _ => home(),
    }
}

fn back(page: &str, about: &[(&str, &str)]) -> Result<Reply> {
    let query = Serializer::new(String::new()).extend_pairs(about).finish();
    Ok(empty()?
        .status(303)
        .header("location", format!("{page}?{query}")))
}

/// Letters and digits nobody can guess, two for each byte.
fn random(bytes: usize) -> Result<String> {
    let mut drawn = vec![0; bytes];
    getrandom::fill(&mut drawn)
        .map_err(|error| Error::Status(500, format!("no randomness: {error}")))?;
    Ok(drawn.iter().map(|byte| format!("{byte:02x}")).collect())
}

/// Values that are forgotten after a while.
struct Remembered<K, V> {
    kept_for: Duration,
    items: Mutex<HashMap<K, (Moment, V)>>,
}

impl<K: Eq + Hash, V: Clone> Remembered<K, V> {
    fn new(kept_for: Duration) -> Self {
        Self {
            kept_for,
            items: Mutex::default(),
        }
    }

    /// The items that are still remembered.
    fn items<T>(&self, work: impl FnOnce(&mut HashMap<K, (Moment, V)>) -> T) -> T {
        let mut items = self.items.lock().unwrap_or_else(PoisonError::into_inner);
        items.retain(|_, (since, _)| since.elapsed() < self.kept_for);
        work(&mut items)
    }

    fn get(&self, key: &K) -> Option<V> {
        self.items(|items| items.get(key).map(|(_, value)| value.clone()))
    }

    fn take<Q: Eq + Hash + ?Sized>(&self, key: &Q) -> Option<V>
    where
        K: std::borrow::Borrow<Q>,
    {
        self.items(|items| items.remove(key).map(|(_, value)| value))
    }

    fn put(&self, key: K, value: V) {
        self.items(|items| items.insert(key, (Moment::now(), value)));
    }

    fn clear(&self) {
        self.items(HashMap::clear);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sign_in_only_comes_back_to_the_app() {
        for (raw, page) in [
            ("/habits?x=1#top", "/habits"),
            ("//evil.example/x", PLAN),
            ("https://evil.example", PLAN),
            ("/\\evil.example", PLAN),
            ("/..//evil.example", PLAN),
        ] {
            assert_eq!(inside(raw), page, "{raw}");
        }
    }

    #[test]
    fn the_callback_is_where_the_browser_is() {
        let from = |host: &str, scheme: &str| {
            let mut ask = Request::default();
            ask.headers.insert("host".into(), host.into());
            ask.headers
                .insert("x-forwarded-proto".into(), scheme.into());
            callback(&ask)
        };
        let at = |place: &str| format!("{place}{CALLBACK}");
        assert_eq!(from("127.0.0.1:8000", ""), at("http://localhost:8000"));
        assert_eq!(from("me.ts.net", "https"), at("https://me.ts.net"));
    }
}
