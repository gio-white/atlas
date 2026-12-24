//! What data habits read: sleep, screen time, and when sessions were planned, a reading a day.

use std::cell::OnceCell;
use std::collections::{BTreeMap, HashMap};
use std::rc::Rc;

use super::judge::{Reading, Readings};
use crate::base::*;
use crate::db::*;
use crate::screen::{Spell, spells};
use crate::sleep::{Night, nights};

pub fn is_screen(source: HabitSource) -> bool {
    use HabitSource::*;
    matches!(
        source,
        ScreenBadApps | ScreenCategory | ScreenApp | ScreenTotal
    )
}

/// The data of a range of days. Each kind is read when a rule first asks for it, and once.
pub struct Feeds<'a> {
    store: &'a Store<'a>,
    first: Day,
    last: Day,
    nights: OnceCell<BTreeMap<Day, Night>>,
    spells: OnceCell<Vec<Spell>>,
    reported: OnceCell<Vec<Option<Instant>>>,
}

fn once<T>(cell: &OnceCell<T>, read: impl FnOnce() -> Result<T>) -> Result<&T> {
    if let Some(known) = cell.get() {
        return Ok(known);
    }
    let found = read()?;
    Ok(cell.get_or_init(|| found))
}

impl<'a> Feeds<'a> {
    pub fn new(store: &'a Store<'a>, first: Day, last: Day) -> Self {
        Self {
            store,
            first,
            last,
            nights: OnceCell::new(),
            spells: OnceCell::new(),
            reported: OnceCell::new(),
        }
    }

    /// What `source` says about each day. `reference` is the category or app it needs.
    pub fn read(&self, source: HabitSource, reference: &str) -> Result<Rc<Readings>> {
        let days = match source {
            HabitSource::WakeTime => {
                self.sleep(|night| night.wake_offset.rem_euclid(MINUTES_A_DAY))?
            }
            HabitSource::Bedtime => {
                self.sleep(|night| night.bed_offset.rem_euclid(MINUTES_A_DAY))?
            }
            HabitSource::TimeAsleep => self.sleep(|night| night.asleep_minutes)?,
            HabitSource::SessionsPlanned => self.planned()?,
            HabitSource::ScreenTotal => self.screen(|_| true)?,
            HabitSource::ScreenBadApps => {
                self.screen(|spell| spell.app.judgment == ScreenJudgment::Waste)?
            }
            HabitSource::ScreenCategory => self.screen(|spell| spell.app.category == reference)?,
            HabitSource::ScreenApp => self.screen(|spell| spell.app.slug == reference)?,
        };
        Ok(Rc::new(Readings {
            first: self.first,
            days,
        }))
    }

    /// A night belongs to the day you wake up; once it arrives it is final.
    fn sleep(&self, value: impl Fn(&Night) -> f64) -> Result<Vec<Reading>> {
        let nights = once(&self.nights, || nights(self.store, self.first, self.last))?;
        let read = |day| match nights.get(&day) {
            Some(night) => Reading {
                value: Some(value(night)),
                complete: true,
                received: true,
            },
            None => Reading::default(),
        };
        Ok(self.first.to(self.last).map(read).collect())
    }

    /// All devices together. A day is complete only when every active device has sent data
    /// covering the whole day; with no active device it never is.
    fn screen(&self, wanted: impl Fn(&Spell) -> bool) -> Result<Vec<Reading>> {
        let spells = once(&self.spells, || spells(self.store, self.first, self.last))?;
        let reported = once(&self.reported, || {
            self.store.query(
                "SELECT complete_through FROM screen_device WHERE archived_at IS NULL",
                [],
                |row| row.get(0),
            )
        })?;
        // None comes before any time: a device that never reported leaves every day open.
        let all_until = reported.iter().min().copied().flatten();
        let any_until = reported.iter().max().copied().flatten();
        let mut minutes: Vec<Option<f64>> = vec![None; self.first.to(self.last).len()];
        for spell in spells {
            let wanted = wanted(spell);
            for (day, part) in &spell.days {
                if (self.first..=self.last).contains(day) {
                    // Another app's minutes still say that the day's data arrived.
                    let total = minutes[(*day - self.first) as usize].get_or_insert(0.0);
                    *total += if wanted { *part } else { 0.0 };
                }
            }
        }
        let mut start = self.store.midnight(self.first);
        Ok(self
            .first
            .to(self.last)
            .zip(minutes)
            .map(|(day, minutes)| {
                let end = self.store.midnight(day + 1);
                let received = minutes.is_some() || any_until.is_some_and(|until| until > start);
                start = end;
                Reading {
                    value: received.then(|| minutes.unwrap_or(0.0)),
                    complete: received && all_until.is_some_and(|until| until >= end),
                    received,
                }
            })
            .collect())
    }

    /// When a day's first session was planned, in minutes after its midnight (negative on an
    /// earlier day). Cancelled sessions do not count; done and missed ones do.
    fn planned(&self) -> Result<Vec<Reading>> {
        let (from, until) = self.store.span(self.first, self.last);
        let sessions = self.store.query(
            "SELECT start_at, created_at FROM time_block
             WHERE start_at >= ? AND start_at < ? AND status <> 'CANCELLED'",
            [from, until],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        let mut earliest: HashMap<Day, f64> = HashMap::new();
        for (start, created) in sessions {
            let day = self.store.day_of(start);
            let minute = minutes_between(self.store.midnight(day), created);
            let known = earliest.entry(day).or_insert(minute);
            *known = known.min(minute);
        }
        let read = |day| Reading {
            value: earliest.get(&day).copied(),
            complete: true,
            received: true,
        };
        Ok(self.first.to(self.last).map(read).collect())
    }
}
