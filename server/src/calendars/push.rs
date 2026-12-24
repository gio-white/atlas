//! Sending sessions to Google, one way: Atlas makes its own "Atlas" calendar in the connected
//! account and keeps it matching the Plan. Each push compares what that calendar should hold with
//! what Google was last sent (`calendar_push_event`) and sends only the differences, so it does
//! not matter where a session changed, or whether Google could be reached at the time.

use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Arc, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant as Moment};

use rusqlite::params;
use serde::Serialize;
use serde_json::json;

use super::google::{Google, RECONNECT, Refusal};
use super::random;
use crate::app::App;
use crate::base::*;
use crate::db::{BlockStatus, CalendarPush};

/// Sessions that ended more days ago are left in Google as they are.
const KEEP_DAYS: i64 = 30;
const LOOK: Duration = Duration::from_secs(10);
const CHECK: Duration = Duration::from_secs(15 * 60);
const LONGEST_WAIT: Duration = Duration::from_secs(15 * 60);
const NOTE: &str = "Planned in Atlas. Change it there: edits made here are put back.";
const DELETED: &str = "The Atlas calendar was deleted in Google, so Atlas stopped sending \
                       sessions. Turn it on again to make a new one.";
const NOT_ALLOWED: &str = "The box for the Atlas calendar was left unticked at Google, so your \
                           sessions are not sent.";

// --- The switch --------------------------------------------------------------------------------

#[derive(Default, Serialize)]
pub struct Sending {
    enabled: bool,
    allowed: bool,
    pending: usize,
    sent_at: Option<Instant>,
    error: Option<String>,
    needs_sign_in: bool,
}

impl Sending {
    pub fn now(store: &Store<'_>) -> Result<Self> {
        let Some(push) = known(store)? else {
            return Ok(Self::default());
        };
        Ok(Self {
            pending: changes(store, &push)?.len(),
            needs_sign_in: push.error.as_deref() == Some(RECONNECT),
            enabled: push.enabled,
            allowed: push.allowed,
            sent_at: push.sent_at,
            error: push.error,
        })
    }
}

pub fn known(store: &Store<'_>) -> Result<Option<CalendarPush>> {
    store.first("ORDER BY id LIMIT 1", [])
}

/// Turns sending on or off. Off takes the sessions still ahead out of Google at the next push,
/// and leaves the past ones there.
pub fn switch(store: &Store<'_>, enabled: bool) -> Result<()> {
    if super::account(store)?.is_none() {
        return Err(Error::conflict("connect Google Calendar first"));
    }
    let mut push = match known(store)? {
        Some(push) if push.allowed || !enabled => push,
        _ if !enabled => return Ok(()),
        _ => {
            return Err(Error::conflict(
                "Google has to allow the Atlas calendar first; sign in again",
            ));
        }
    };
    push.enabled = enabled;
    push.error = None;
    push.updated_at = store.now();
    store.save(&push)
}

/// After a sign-in: goes on with this account's calendar, or starts afresh for another account,
/// whose calendar can no longer be reached. `asked` is whether you asked to send sessions.
pub fn adopt(store: &Store<'_>, email: &str, allowed: bool, asked: bool) -> Result<()> {
    let mut before = known(store)?;
    if let Some(other) = before.take_if(|push| push.email != email) {
        store.run("DELETE FROM calendar_push_event", [])?;
        store.delete::<CalendarPush>(other.id)?;
    }
    let mut push = match before {
        Some(push) => push,
        None => store.add(CalendarPush {
            id: 0,
            email: email.to_owned(),
            allowed,
            enabled: false,
            calendar_id: None,
            sent_at: None,
            error: None,
            created_at: store.now(),
            updated_at: store.now(),
        })?,
    };
    push.allowed = allowed;
    push.enabled = allowed && (asked || push.enabled);
    push.error = (asked && !allowed).then(|| NOT_ALLOWED.to_owned());
    push.updated_at = store.now();
    store.save(&push)
}

// --- What Google still has to be told ----------------------------------------------------------

/// What Google should show for one session.
struct Wanted {
    title: String,
    start: Instant,
    end: Instant,
}

impl Wanted {
    /// Stored for each session sent: one that has not changed needs no request.
    fn mark(&self) -> String {
        mark(self.start, self.end, &self.title)
    }

    /// The whole event, so sending it again also undoes anything changed in Google.
    fn event(&self) -> Value {
        json!({
            "summary": self.title,
            "description": NOTE,
            "status": "confirmed",
            "start": {"dateTime": self.start.to_string()},
            "end": {"dateTime": self.end.to_string()},
            "extendedProperties": {"private": {"atlas": "session"}},
        })
    }
}

fn mark(start: Instant, end: Instant, title: &str) -> String {
    let plain = |at: Instant| at.to_string().replace('Z', "+00:00");
    format!("{}|{}|{title}", plain(start), plain(end))
}

/// `mark` of an event as Google has it, empty when it was made all-day or recurring.
fn mark_of(event: &Value) -> String {
    let at = |side: &str| event[side]["dateTime"].as_str().and_then(Instant::parse);
    match (at("start"), at("end"), event["recurrence"].is_null()) {
        (Some(start), Some(end), true) => {
            mark(start, end, event["summary"].as_str().unwrap_or_default())
        }
        _ => String::new(),
    }
}

/// When a sent event ends; far ahead when it was never confirmed as sent.
fn end_of(mark: &str) -> Instant {
    let end = mark.split('|').nth(1).and_then(Instant::parse);
    end.unwrap_or(Instant(i64::MAX))
}

/// A session Google was told about.
struct Sent {
    block: i64,
    event: String,
    mark: String,
}

fn sent(store: &Store<'_>) -> Result<Vec<Sent>> {
    let sql = "SELECT block_id, event_id, fingerprint FROM calendar_push_event ORDER BY block_id";
    store.query(sql, [], |row| {
        Ok(Sent {
            block: row.get(0)?,
            event: row.get(1)?,
            mark: row.get(2)?,
        })
    })
}

fn note(store: &Store<'_>, block: i64, event: &str, mark: &str) -> Result<()> {
    store.run(
        "INSERT OR REPLACE INTO calendar_push_event (block_id, event_id, fingerprint)
         VALUES (?, ?, ?)",
        params![block, event, mark],
    )?;
    Ok(())
}

fn forget(store: &Store<'_>, block: i64) -> Result<()> {
    store.run(
        "DELETE FROM calendar_push_event WHERE block_id = ?",
        [block],
    )?;
    Ok(())
}

fn days_ago(store: &Store<'_>, days: i64) -> Instant {
    store.now().plus_minutes(-days * 24 * 60)
}

/// A session to show, or None to take one away.
type Changed = (i64, Option<Wanted>);

fn changes(store: &Store<'_>, push: &CalendarPush) -> Result<Vec<Changed>> {
    let sent = sent(store)?;
    if !push.enabled && sent.is_empty() {
        return Ok(Vec::new());
    }
    let marks: HashMap<i64, &str> = sent
        .iter()
        .map(|one| (one.block, one.mark.as_str()))
        .collect();
    let sessions = store.query(
        "SELECT time_block.id, start_at, end_at, time_block.status, title
         FROM time_block JOIN task ON task.id = task_id
         WHERE time_block.status IN ('SCHEDULED', 'COMPLETED')
           AND (end_at > ? OR time_block.id IN (SELECT block_id FROM calendar_push_event))
         ORDER BY start_at, time_block.id",
        [days_ago(store, KEEP_DAYS)],
        |row| {
            let title: String = row.get(4)?;
            let wanted = Wanted {
                start: row.get(1)?,
                end: row.get(2)?,
                title: match row.get(3)? {
                    BlockStatus::Completed => format!("✓ {title}"),
                    _ => title,
                },
            };
            Ok((row.get::<_, i64>(0)?, wanted))
        },
    )?;
    let mut stays = HashSet::new();
    let mut to_send = Vec::new();
    for (block, wanted) in sessions {
        // Turned off, what is over stays there as it is and the rest goes.
        if !push.enabled {
            if wanted.end <= store.now() {
                stays.insert(block);
            }
            continue;
        }
        stays.insert(block);
        if marks.get(&block) != Some(&wanted.mark().as_str()) {
            to_send.push((block, Some(wanted)));
        }
    }
    // Removals first: a session planned again never shows twice.
    let gone = sent.iter().filter(|one| !stays.contains(&one.block));
    Ok(gone.map(|one| (one.block, None)).chain(to_send).collect())
}

// --- Telling it --------------------------------------------------------------------------------

/// Why a push stopped.
enum Stop {
    /// The Atlas calendar no longer exists in Google.
    Deleted,
    Refused(Refusal),
}

impl<E: Into<Refusal>> From<E> for Stop {
    fn from(error: E) -> Self {
        Self::Refused(error.into())
    }
}

/// One push at a time, and never while the account is being connected or disconnected.
pub fn turn(app: &App) -> MutexGuard<'_, ()> {
    let turn = app.calendars.pushing.lock();
    turn.unwrap_or_else(PoisonError::into_inner)
}

/// Brings the Atlas calendar up to date. `check` also reads it back, to undo what was changed in
/// Google. False when Google could not be told everything: the reason shows in the Calendars
/// dialog, and the next push goes on from there.
fn push(app: &App, clock: Clock, check: bool) -> Result<bool> {
    let _turn = turn(app);
    let Some(google) = Google::connected(app, clock)? else {
        return Ok(true);
    };
    let known = app.store(clock, |store| match known(store)? {
        Some(push) if push.allowed => {
            let work = (check && push.enabled) || !changes(store, &push)?.is_empty();
            Ok(work.then_some(push))
        }
        _ => Ok(None),
    })?;
    let Some(mut push) = known else {
        return Ok(true);
    };
    let done = bring_up_to_date(&google, &mut push, check);
    app.store(clock, |store| {
        let told = match done {
            Ok(()) => {
                push.error = None;
                push.sent_at = Some(store.now());
                true
            }
            Err(Stop::Deleted) => {
                store.run("DELETE FROM calendar_push_event", [])?;
                push.error = Some(DELETED.into());
                push.enabled = false;
                push.calendar_id = None;
                true
            }
            Err(Stop::Refused(refusal)) => {
                push.error = Some(Error::from(refusal).to_string());
                false
            }
        };
        store.save(&push)?;
        Ok(told)
    })
}

/// Before disconnecting: takes the sessions still ahead out of Google while that is still
/// possible, and stops sending. Atlas forgets the account whether or not it works.
pub fn withdraw(google: &Google<'_>) -> Result<()> {
    let store = |push: &CalendarPush| google.app().store(google.clock(), |store| store.save(push));
    let Some(mut push) = google.app().store(google.clock(), known)? else {
        return Ok(());
    };
    push.enabled = false;
    push.error = None;
    store(&push)?;
    if push.allowed {
        let _ = bring_up_to_date(google, &mut push, false);
    }
    push.allowed = false;
    store(&push)
}

fn bring_up_to_date(
    google: &Google<'_>,
    push: &mut CalendarPush,
    mut check: bool,
) -> Result<(), Stop> {
    let (app, clock) = (google.app(), google.clock());
    let id = match &push.calendar_id {
        Some(id) => id.clone(),
        None if !push.enabled => return Ok(()),
        None => {
            let mut wanted = json!({"summary": "Atlas"});
            if let Some(zone) = app.settings.zone.iana_name() {
                wanted["timeZone"] = zone.into();
            }
            let made = google.ask("POST", &["calendars"], &[], Some(&wanted))?;
            let id = made["id"]
                .as_str()
                .ok_or_else(|| Error::Upstream("Google did not make the Atlas calendar".into()))?;
            push.calendar_id = Some(id.to_owned());
            app.store(clock, |store| store.save(push))?;
            check = false;
            id.to_owned()
        }
    };
    let calendar = Calendar { google, id: &id };
    if check && push.enabled {
        read_back(&calendar)?;
    }
    let (changes, sent) = app.store(clock, |store| Ok((changes(store, push)?, sent(store)?)))?;
    let events: HashMap<i64, String> = sent.into_iter().map(|one| (one.block, one.event)).collect();
    for (block, wanted) in changes {
        let known = events.get(&block);
        let Some(wanted) = wanted else {
            if let Some(event) = known {
                calendar.remove(event)?;
            }
            app.store(clock, |store| forget(store, block))?;
            continue;
        };
        let event = match known {
            Some(event) if calendar.replace(event, &wanted)? => event.clone(),
            _ => {
                // The id is chosen and stored before Google is asked, so an answer that gets
                // lost never leaves a second copy behind.
                let event = format!("atlas{}", random(12)?);
                app.store(clock, |store| note(store, block, &event, ""))?;
                calendar.insert(&event, &wanted)?;
                event
            }
        };
        app.store(clock, |store| note(store, block, &event, &wanted.mark()))?;
    }
    app.store(clock, |store| {
        let since = days_ago(store, KEEP_DAYS);
        for old in sent_before(store, since)? {
            forget(store, old)?;
        }
        Ok(())
    })?;
    Ok(())
}

fn sent_before(store: &Store<'_>, since: Instant) -> Result<Vec<i64>> {
    let old = sent(store)?
        .into_iter()
        .filter(|one| end_of(&one.mark) <= since);
    Ok(old.map(|one| one.block).collect())
}

/// Finds what was changed in Google: an event moved or renamed is sent again, a deleted one is
/// made again, and one of ours that no session has is removed. Events you added yourself to the
/// Atlas calendar are left alone.
fn read_back(calendar: &Calendar<'_>) -> Result<(), Stop> {
    let (app, clock) = (calendar.google.app(), calendar.google.clock());
    // A day less than is kept, so an event is never missed only because it is about to age out.
    let since = app.store(clock, |store| Ok(days_ago(store, KEEP_DAYS - 1)))?;
    let items = calendar.events(since)?;
    let mut found: HashMap<&str, &Value> = items
        .iter()
        .filter_map(|item| Some((item["id"].as_str()?, item)))
        .collect();
    app.store(clock, |store| {
        for one in sent(store)? {
            match found.remove(one.event.as_str()) {
                Some(item) if mark_of(item) != one.mark => note(store, one.block, &one.event, "")?,
                None if end_of(&one.mark) > since => forget(store, one.block)?,
                _ => {}
            }
        }
        Ok(())
    })?;
    for item in &items {
        let id = item["id"].as_str().unwrap_or_default();
        let ours = item["extendedProperties"]["private"]["atlas"] == "session";
        if ours && found.contains_key(id) {
            calendar.remove(id)?;
        }
    }
    Ok(())
}

/// The Atlas calendar in Google. "Not found" may mean the event or the whole calendar is gone, so
/// the calendar is asked for by itself before believing the second.
struct Calendar<'a> {
    google: &'a Google<'a>,
    id: &'a str,
}

impl Calendar<'_> {
    fn checked<T>(&self, answer: Result<T, Refusal>) -> Result<T, Stop> {
        let refusal = match answer {
            Ok(found) => return Ok(found),
            Err(refusal) if refusal.is_gone() => refusal,
            Err(refusal) => return Err(refusal.into()),
        };
        match self.google.get(&["calendars", self.id], &[]) {
            Ok(_) => Err(refusal.into()),
            Err(answer) if answer.is_gone() => Err(Stop::Deleted),
            Err(answer) => Err(answer.into()),
        }
    }

    fn insert(&self, event: &str, wanted: &Wanted) -> Result<(), Stop> {
        let mut body = wanted.event();
        body["id"] = event.into();
        let path = ["calendars", self.id, "events"];
        match self.google.ask("POST", &path, &[], Some(&body)) {
            // An earlier try had arrived after all.
            Err(Refusal::Status(409, _)) if self.replace(event, wanted)? => Ok(()),
            answer => self.checked(answer).map(|_| ()),
        }
    }

    /// False when the event no longer exists.
    fn replace(&self, event: &str, wanted: &Wanted) -> Result<bool, Stop> {
        let path = ["calendars", self.id, "events", event];
        let answer = self.google.ask("PUT", &path, &[], Some(&wanted.event()));
        match self.checked(answer) {
            Err(Stop::Refused(refusal)) if refusal.is_gone() => Ok(false),
            answer => answer.map(|_| true),
        }
    }

    fn remove(&self, event: &str) -> Result<(), Stop> {
        let path = ["calendars", self.id, "events", event];
        match self.checked(self.google.ask("DELETE", &path, &[], None)) {
            Err(Stop::Refused(refusal)) if refusal.is_gone() => Ok(()),
            answer => answer.map(|_| ()),
        }
    }

    fn events(&self, since: Instant) -> Result<Vec<Value>, Stop> {
        let since = since.to_string();
        let query = [("timeMin", since.as_str()), ("maxResults", "2500")];
        self.checked(self.google.items(&["calendars", self.id, "events"], &query))
    }
}

// --- In the background -------------------------------------------------------------------------

/// Starts the thread that sends sessions, and gives what wakes it. It looks for changes every few
/// seconds (a local query: Google is only asked when there are some), reads the calendar back
/// every 15 minutes, and waits longer after each failure, unless a push asked for since got
/// through. Woken, it pushes at once.
pub fn start(app: &Arc<App>) -> Sender<Clock> {
    let (wake, woken) = channel();
    let app = app.clone();
    let thread = thread::Builder::new().name("atlas-calendar".into());
    let started = thread.spawn(move || {
        let mut failures = 0;
        let mut quiet_until = Moment::now();
        let mut checked: Option<Moment> = None;
        loop {
            let asked = match woken.recv_timeout(LOOK) {
                Ok(clock) => Some(clock),
                Err(RecvTimeoutError::Timeout) => None,
                Err(RecvTimeoutError::Disconnected) => return,
            };
            let now = Moment::now();
            if app.settings.google.is_none() || (asked.is_none() && now < quiet_until) {
                continue;
            }
            let due = checked.is_none_or(|at| now.duration_since(at) >= CHECK);
            let check = asked.is_some() || due;
            let done = push(&app, asked.unwrap_or_default(), check);
            if let Err(error) = &done {
                eprintln!("sending sessions to Google Calendar failed: {error}");
            }
            if let Ok(true) = done {
                failures = 0;
                quiet_until = now;
                checked = if check { Some(now) } else { checked };
            } else {
                failures += 1;
                quiet_until = now + (LOOK * (1 << failures.min(10))).min(LONGEST_WAIT);
            }
        }
    });
    if let Err(error) = started {
        eprintln!("sessions will not be sent to Google: {error}");
    }
    wake
}

#[cfg(test)]
mod tests;
