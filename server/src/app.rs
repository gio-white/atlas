//! The running app: the database behind a lock, the settings, and the clock.

use std::sync::{Mutex, PoisonError};

use rusqlite::Connection;

use crate::base::{Clock, Error, Reply, Request, Result, Store};
use crate::calendars::Calendars;
use crate::captures::Queue;
use crate::settings::Settings;

pub struct App {
    db: Mutex<Connection>,
    pub settings: Settings,
    /// Captures being turned into items.
    pub captures: Queue,
    pub calendars: Calendars,
}

impl App {
    pub fn new(db: Connection, settings: Settings) -> Self {
        Self {
            db: Mutex::new(db),
            settings,
            captures: Queue::default(),
            calendars: Calendars::default(),
        }
    }

    /// Runs `work` in one transaction: all of its writes are kept, or, when it fails, none.
    /// Answers take milliseconds, so they take turns. Never call another service from inside.
    pub fn store<T>(&self, clock: Clock, work: impl FnOnce(&Store<'_>) -> Result<T>) -> Result<T> {
        // A panic mid-answer rolled its transaction back, so the connection is still good.
        let mut db = self.db.lock().unwrap_or_else(PoisonError::into_inner);
        let transaction = db.transaction().map_err(Error::from)?;
        let done = work(&Store {
            db: &transaction,
            zone: &self.settings.zone,
            clock,
        })?;
        transaction.commit()?;
        Ok(done)
    }
}

/// One request being answered: what a handler needs that talks to other services too.
pub struct Call<'a> {
    pub app: &'a App,
    pub request: &'a Request,
    pub clock: Clock,
}

impl Call<'_> {
    pub fn store<T>(&self, work: impl FnOnce(&Store<'_>) -> Result<T>) -> Result<T> {
        self.app.store(self.clock, work)
    }
}

type Answer = Box<dyn Fn(&Call<'_>) -> Result<Reply> + Send + Sync>;

pub struct Route {
    pub method: &'static str,
    pub path: String,
    pub answer: Answer,
    pub takes: Takes,
}

/// How large a body a route reads, and where it goes.
#[derive(Clone, Copy)]
pub struct Takes {
    pub most: usize,
    /// Said when it is larger.
    pub too_large: &'static str,
    /// Into a file (`Request::file_body`) instead of memory.
    pub to_disk: bool,
}

/// Enough for a voice recording or an import file.
const TAKES: Takes = Takes {
    most: 64 * 1024 * 1024,
    too_large: "the request is too large",
    to_disk: false,
};

impl Route {
    pub fn takes(mut self, takes: Takes) -> Self {
        self.takes = takes;
        self
    }
}

macro_rules! methods {
    ($($name:ident = $method:literal),+) => {$(
        /// A route answered from the database alone, in one transaction.
        pub fn $name(
            path: &str,
            answer: impl Fn(&Store<'_>, &Request) -> Result<Reply> + Send + Sync + 'static,
        ) -> Route {
            outside($method, path, move |call| call.store(|store| answer(store, call.request)))
        }
    )+};
}
methods!(
    get = "GET",
    post = "POST",
    put = "PUT",
    patch = "PATCH",
    delete = "DELETE"
);

/// A route that also talks to something outside the database, and opens it only around that.
pub fn outside(
    method: &'static str,
    path: &str,
    answer: impl Fn(&Call<'_>) -> Result<Reply> + Send + Sync + 'static,
) -> Route {
    Route {
        method,
        path: path.to_owned(),
        answer: Box::new(answer),
        takes: TAKES,
    }
}
