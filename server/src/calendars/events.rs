//! The events of your Google calendars, asked for when the Plan shows them and remembered for a
//! few minutes, never stored.

use std::sync::Arc;
use std::thread;

use serde::Serialize;

use super::google::{Google, RECONNECT, Refusal};
use crate::app::Call;
use crate::base::*;
use crate::db::CalendarSource;

#[derive(Serialize)]
pub struct Events {
    start: Instant,
    end: Instant,
    events: Vec<Arc<Event>>,
    errors: Vec<Trouble>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Event {
    calendar_id: i64,
    uid: String,
    title: String,
    start_at: Instant,
    end_at: Instant,
    all_day: bool,
    location: Option<String>,
}

/// A calendar that could not be read, or all of them when none is named.
#[derive(Serialize)]
struct Trouble {
    calendar_id: Option<i64>,
    message: String,
}

/// The events of every calendar, also of hidden ones, so that showing one asks nothing. One that
/// Google will not read is reported and the others still show.
pub fn events(call: &Call<'_>, start: Instant, end: Instant, refresh: bool) -> Result<Events> {
    if end <= start {
        return Err(Error::invalid("end must be after start"));
    }
    if end > start.plus_minutes(62 * 24 * 60) {
        return Err(Error::invalid(
            "ask for at most 62 days of events at a time",
        ));
    }
    let mut shown = Events {
        start,
        end,
        events: Vec::new(),
        errors: Vec::new(),
    };
    let Some(google) = Google::connected(call.app, call.clock)? else {
        return Ok(shown);
    };
    let calendars: Vec<CalendarSource> = call.store(|store| store.rows("ORDER BY id", []))?;
    let known = &call.app.calendars.events;
    let read = |calendar: &CalendarSource| -> Result<Arc<Vec<Arc<Event>>>, Refusal> {
        let key = (calendar.id, start, end);
        if let Some(events) = known.get(&key).filter(|_| !refresh) {
            return Ok(events);
        }
        let (from, to) = (start.to_string(), end.to_string());
        let query = [
            ("timeMin", from.as_str()),
            ("timeMax", &to),
            ("singleEvents", "true"),
            ("orderBy", "startTime"),
            ("maxResults", "2500"),
        ];
        let items = google.items(&["calendars", &calendar.external_id, "events"], &query)?;
        let events = call.store(|store| {
            let read = |item| read_event(store, calendar.id, item).map(Arc::new);
            Ok(Arc::new(items.iter().filter_map(read).collect::<Vec<_>>()))
        })?;
        known.put(key, events.clone());
        Ok(events)
    };
    // Google takes a moment for each calendar, so they are all asked at once.
    let answers: Vec<_> = thread::scope(|scope| {
        let asked: Vec<_> = calendars
            .iter()
            .map(|calendar| scope.spawn(|| read(calendar)))
            .collect();
        asked.into_iter().map(|one| one.join()).collect()
    });
    for (calendar, answer) in calendars.iter().zip(answers) {
        let trouble = |calendar_id, message| Trouble {
            calendar_id,
            message,
        };
        match answer {
            Ok(Ok(events)) => shown.events.extend(events.iter().cloned()),
            Ok(Err(Refusal::SignIn)) => {
                shown.events.clear();
                shown.errors = vec![trouble(None, RECONNECT.into())];
                return Ok(shown);
            }
            Ok(Err(refusal)) => match Error::from(refusal) {
                Error::Upstream(why) => shown.errors.push(trouble(Some(calendar.id), why)),
                error => return Err(error),
            },
            Err(_) => return Err(Error::Status(500, "reading a calendar failed".into())),
        }
    }
    let order = |event: &Arc<Event>| (!event.all_day, event.start_at, event.calendar_id);
    shown.events.sort_by_key(order);
    Ok(shown)
}

/// An event as Google sends it, or None for one that should not be drawn: cancelled, declined by
/// you, or without times. An all-day event covers its local days; its end day is not one of them.
fn read_event(store: &Store<'_>, calendar_id: i64, item: &Value) -> Option<Event> {
    let declined = |guest: &Value| guest["self"] == true && guest["responseStatus"] == "declined";
    let guests = item["attendees"].as_array();
    if item["status"] == "cancelled" || guests.is_some_and(|all| all.iter().any(declined)) {
        return None;
    }
    let text = |name: &str| clean(item[name].as_str());
    let (from, to) = (&item["start"], &item["end"]);
    let all_day = from["dateTime"].is_null();
    let (start_at, end_at) = if all_day {
        let first = Day::parse(from["date"].as_str()?)?;
        let end = to["date"].as_str().map_or(Some(first), Day::parse)?;
        (store.midnight(first), store.midnight(end.max(first + 1)))
    } else {
        let start = from["dateTime"].as_str()?;
        let end = to["dateTime"].as_str().unwrap_or(start);
        (instant(store, start)?, instant(store, end)?)
    };
    Some(Event {
        calendar_id,
        uid: text("id")
            .or(text("iCalUID"))
            .unwrap_or_else(|| start_at.to_string()),
        title: text("summary").unwrap_or_else(|| "Busy".into()),
        start_at,
        end_at: end_at.max(start_at),
        all_day,
        location: text("location"),
    })
}

/// A time with its offset, or without one a time on the clock here.
fn instant(store: &Store<'_>, text: &str) -> Option<Instant> {
    let read = Instant::parse(text)?;
    if text.get(10..)?.contains(['Z', 'z', '+', '-']) {
        return Some(read);
    }
    let (day, hour, minute, second, micros) = read.fields();
    let past = second * 1_000_000 + micros;
    Some(Instant(store.at(day, hour * 60 + minute).0 + past))
}

#[cfg(test)]
mod tests {
    use jiff::tz::TimeZone;
    use rusqlite::Connection;
    use serde_json::json;

    use super::*;

    fn read(item: Value) -> Option<Event> {
        let db = Connection::open_in_memory().unwrap();
        let zone = TimeZone::get("Europe/Rome").unwrap();
        let store = Store {
            db: &db,
            zone: &zone,
            clock: Clock::default(),
        };
        read_event(&store, 7, &item)
    }

    fn at(text: &str) -> Instant {
        Instant::parse(text).unwrap()
    }

    #[test]
    fn a_timed_event() {
        let event = read(json!({
            "id": "e1", "summary": " Standup ", "location": "Room 2",
            "start": {"dateTime": "2026-11-09T09:30:00+01:00"},
            "end": {"dateTime": "2026-11-09T10:00:00"},
        }))
        .unwrap();
        assert_eq!(
            (event.title.as_str(), event.uid.as_str()),
            ("Standup", "e1")
        );
        assert_eq!(event.start_at, at("2026-11-09T08:30:00Z"));
        assert_eq!(event.end_at, at("2026-11-09T09:00:00Z"));
        assert!(!event.all_day);
    }

    #[test]
    fn an_all_day_event_covers_its_local_days() {
        let day = |end| json!({"start": {"date": "2026-10-24"}, "end": {"date": end}});
        let event = read(day("2026-10-26")).unwrap();
        assert!(event.all_day);
        assert_eq!(event.title, "Busy");
        assert_eq!(event.start_at, at("2026-10-23T22:00:00Z"));
        assert_eq!(event.end_at, at("2026-10-25T23:00:00Z"));
        // An end on the same day still covers that day.
        let event = read(day("2026-10-24")).unwrap();
        assert_eq!(event.end_at, at("2026-10-24T22:00:00Z"));
    }

    #[test]
    fn events_that_are_not_drawn() {
        let start = json!({"dateTime": "2026-11-09T09:30:00Z"});
        for item in [
            json!({"status": "cancelled", "start": start}),
            json!({"attendees": [{"self": true, "responseStatus": "declined"}], "start": start}),
            json!({"summary": "no times"}),
            json!({"start": {"date": "soon"}}),
        ] {
            assert_eq!(read(item), None);
        }
    }
}
