//! Talking to Google: the calls, what can go wrong with them, and a valid access token for the
//! connected account. What is asked, and why, is in the files beside this one.

use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use serde_json::{Value, json};
use ureq::Agent;
use ureq::http::Request;
use url::Url;
use url::form_urlencoded::Serializer;

use crate::app::App;
use crate::base::*;
use crate::db::GoogleAccount;
use crate::settings::GoogleClient;

const PATIENCE: Duration = Duration::from_secs(10);
const API: &str = "https://www.googleapis.com/calendar/v3";
const TOKENS: &str = "https://oauth2.googleapis.com/token";
const REVOKE: &str = "https://oauth2.googleapis.com/revoke";
const NOT_SET_UP: &str = "Google Calendar is not set up: set ATLAS_GOOGLE_CLIENT_ID and \
                          ATLAS_GOOGLE_CLIENT_SECRET and restart Atlas";
pub const RECONNECT: &str = "Google sign-in has expired or was revoked. Reconnect Google Calendar.";

/// Why a call to Google failed.
#[derive(Debug)]
pub enum Refusal {
    /// It no longer accepts the sign-in.
    SignIn,
    /// It answered with an error, kept so that "gone" can be told from "busy".
    Status(u16, String),
    /// It could not be reached, or something went wrong here.
    Other(Error),
}

impl Refusal {
    /// Whether what was asked for no longer exists.
    pub fn is_gone(&self) -> bool {
        matches!(self, Self::Status(404 | 410, _))
    }
}

impl From<Error> for Refusal {
    fn from(error: Error) -> Self {
        Self::Other(error)
    }
}

impl From<Refusal> for Error {
    fn from(refusal: Refusal) -> Self {
        match refusal {
            Refusal::SignIn => Self::Upstream(RECONNECT.into()),
            Refusal::Status(status, why) if why.is_empty() => {
                Self::Upstream(format!("Google answered {status}"))
            }
            Refusal::Status(status, why) => {
                Self::Upstream(format!("Google answered {status}: {why}"))
            }
            Refusal::Other(error) => error,
        }
    }
}

pub fn client(app: &App) -> Result<&GoogleClient> {
    let client = app.settings.google.as_ref();
    client.ok_or_else(|| Error::conflict(NOT_SET_UP))
}

/// Google's address, or the same path at the stand-in the tests use.
fn address(app: &App, url: &str) -> String {
    let stand_in = app
        .settings
        .google
        .as_ref()
        .and_then(|client| client.stand_in.as_ref());
    match (stand_in, Url::parse(url)) {
        (Some(place), Ok(url)) => format!("{place}{}", url.path()),
        _ => url.to_owned(),
    }
}

fn agent() -> Agent {
    let config = Agent::config_builder()
        .timeout_global(Some(PATIENCE))
        .http_status_as_error(false);
    config.build().new_agent()
}

fn send(agent: &Agent, request: Request<String>) -> Result<Value, Refusal> {
    let lost = |error: ureq::Error| {
        Refusal::Other(Error::Upstream(format!("could not reach Google: {error}")))
    };
    let mut answer = agent.run(request).map_err(lost)?;
    let status = answer.status().as_u16();
    let text = answer.body_mut().read_to_string().map_err(lost)?;
    let read = serde_json::from_str::<Value>(&text);
    if status >= 400 {
        let error = read
            .map(|mut body| body["error"].take())
            .unwrap_or_default();
        let why = error.as_str().or(error["message"].as_str());
        let why = why.unwrap_or_default().to_owned();
        return Err(match status {
            401 => Refusal::SignIn,
            _ if why == "invalid_grant" => Refusal::SignIn,
            _ => Refusal::Status(status, why),
        });
    }
    match read {
        Ok(body) if body.is_object() => Ok(body),
        Err(_) if !text.is_empty() => Err(Refusal::Other(Error::Upstream(
            "Google sent an answer Atlas could not read".into(),
        ))),
        _ => Ok(json!({})),
    }
}

fn send_form(app: &App, url: &str, fields: &[(&str, &str)]) -> Result<Value, Refusal> {
    let body = Serializer::new(String::new()).extend_pairs(fields).finish();
    let request = Request::post(address(app, url))
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body);
    send(&agent(), request.map_err(broken)?)
}

fn broken(error: impl std::fmt::Display) -> Refusal {
    Refusal::Other(Error::Upstream(format!("could not ask Google: {error}")))
}

/// Trades what a sign-in or an earlier one left (`proof`) for tokens.
pub fn tokens(app: &App, proof: &[(&str, &str)]) -> Result<Value, Refusal> {
    let client = client(app)?;
    let mut fields = vec![
        ("client_id", client.id.as_str()),
        ("client_secret", client.secret.as_str()),
    ];
    fields.extend(proof);
    send_form(app, TOKENS, &fields)
}

/// Asks Google to forget the permission it gave. Atlas forgets it either way.
pub fn revoke(app: &App, refresh_token: &str) {
    let _ = send_form(app, REVOKE, &[("token", refresh_token)]);
}

/// When an access token stops working.
pub fn expiry(tokens: &Value, now: Instant) -> Option<Instant> {
    let seconds = tokens["expires_in"].as_f64()?;
    Some(Instant(now.0 + (seconds * 1e6) as i64))
}

/// The connected account, ready to be asked things.
pub struct Google<'a> {
    app: &'a App,
    clock: Clock,
    agent: Agent,
    account: Mutex<GoogleAccount>,
}

impl<'a> Google<'a> {
    /// None when no account is connected.
    pub fn connected(app: &'a App, clock: Clock) -> Result<Option<Self>> {
        let account = app.store(clock, super::account)?;
        Ok(account.map(|account| Self::with(app, clock, account)))
    }

    pub fn with(app: &'a App, clock: Clock, account: GoogleAccount) -> Self {
        Self {
            app,
            clock,
            agent: agent(),
            account: Mutex::new(account),
        }
    }

    pub fn app(&self) -> &'a App {
        self.app
    }

    pub fn clock(&self) -> Clock {
        self.clock
    }

    /// Asks the Calendar API. `path` is its parts, such as `["calendars", id, "events"]`.
    pub fn ask(
        &self,
        method: &str,
        path: &[&str],
        query: &[(&str, &str)],
        body: Option<&Value>,
    ) -> Result<Value, Refusal> {
        let mut url = Url::parse(&address(self.app, API)).map_err(broken)?;
        if let Ok(mut parts) = url.path_segments_mut() {
            parts.extend(path);
        }
        if !query.is_empty() {
            url.query_pairs_mut().extend_pairs(query);
        }
        let ask = |token: &str| {
            let request = Request::builder()
                .method(method)
                .uri(url.as_str())
                .header("Authorization", format!("Bearer {token}"));
            let request = match body {
                None => request.body(String::new()),
                Some(body) => request
                    .header("Content-Type", "application/json")
                    .body(body.to_string()),
            };
            send(&self.agent, request.map_err(broken)?)
        };
        let token = self.token(None)?;
        match ask(&token) {
            Err(Refusal::SignIn) => ask(&self.token(Some(&token))?),
            answer => answer,
        }
    }

    pub fn get(&self, path: &[&str], query: &[(&str, &str)]) -> Result<Value, Refusal> {
        self.ask("GET", path, query, None)
    }

    /// Every item of a list Google sends page by page.
    pub fn items(&self, path: &[&str], query: &[(&str, &str)]) -> Result<Vec<Value>, Refusal> {
        const PAGES_MOST: usize = 20;
        let mut found = Vec::new();
        let mut page = String::new();
        for _ in 0..PAGES_MOST {
            let mut query = query.to_vec();
            if !page.is_empty() {
                query.push(("pageToken", &page));
            }
            let mut answer = self.get(path, &query)?;
            if let Value::Array(items) = answer["items"].take() {
                found.extend(items);
            }
            match answer["nextPageToken"].as_str() {
                Some(next) if !next.is_empty() => page = next.to_owned(),
                _ => break,
            }
        }
        Ok(found)
    }

    /// An access token that works: the stored one, or a new one when it is about to expire or is
    /// the one Google just `refused`.
    fn token(&self, refused: Option<&str>) -> Result<String, Refusal> {
        let mut account = self.account.lock().unwrap_or_else(PoisonError::into_inner);
        let now = self.clock.now();
        let fresh = account
            .access_expires_at
            .is_some_and(|at| at > now.plus_minutes(1));
        if let Some(token) = &account.access_token
            && fresh
            && refused != Some(token)
        {
            return Ok(token.clone());
        }
        let proof = [
            ("refresh_token", account.refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ];
        let tokens = tokens(self.app, &proof)?;
        let token = tokens["access_token"].as_str().ok_or(Refusal::SignIn)?;
        account.access_token = Some(token.to_owned());
        account.access_expires_at = expiry(&tokens, now);
        account.updated_at = now;
        self.app.store(self.clock, |store| store.save(&*account))?;
        Ok(token.to_owned())
    }
}
