//! What habits and the calendar read from sleep, screen time, and sessions, one value per local
//! day. The Python twin is `atlas/services/habit_data.py`; both must give the same readings.

use std::collections::HashMap;

use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;
use pyo3::pybacked::PyBackedStr;

use crate::time::{minutes, parse_date, parse_instant, HOUR_US};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Source {
    WakeTime,
    Bedtime,
    TimeAsleep,
    ScreenBadApps,
    ScreenCategory,
    ScreenApp,
    ScreenTotal,
    SessionsPlanned,
}

impl Source {
    pub fn parse(text: &str) -> PyResult<Self> {
        Ok(match text {
            "wake_time" => Self::WakeTime,
            "bedtime" => Self::Bedtime,
            "time_asleep" => Self::TimeAsleep,
            "screen_bad_apps" => Self::ScreenBadApps,
            "screen_category" => Self::ScreenCategory,
            "screen_app" => Self::ScreenApp,
            "screen_total" => Self::ScreenTotal,
            "sessions_planned" => Self::SessionsPlanned,
            _ => return Err(PyValueError::new_err(format!("unknown source {text:?}"))),
        })
    }

    pub fn is_screen(self) -> bool {
        matches!(
            self,
            Self::ScreenBadApps | Self::ScreenCategory | Self::ScreenApp | Self::ScreenTotal
        )
    }
}

/// A source's value for one day (`domain.habits.Reading`).
#[derive(Clone, Copy, Default)]
pub struct Reading {
    pub value: Option<f64>,
    pub complete: bool,
    pub received: bool,
}

#[derive(Clone, Copy)]
struct Night {
    span: f64,
    bed: f64,
    wake: f64,
    asleep: Option<f64>,
}

/// A day's screen minutes by what a rule or the calendar can ask for.
#[derive(Clone, Default)]
struct ScreenDay {
    total: f64,
    useful: f64,
    waste: f64,
    neutral: f64,
    categories: Vec<f64>,
    apps: Vec<f64>,
}

type NightRow = (i64, PyBackedStr, PyBackedStr, PyBackedStr);
type StageRow = (i64, PyBackedStr, PyBackedStr, PyBackedStr);
type ScreenRow = (
    PyBackedStr,
    PyBackedStr,
    PyBackedStr,
    Option<PyBackedStr>,
    Option<PyBackedStr>,
    PyBackedStr,
    f64,
);

#[pyclass(frozen, module = "atlas_native")]
pub struct Feeds {
    first: i32,
    /// The instant each day from `first` starts at, and the one after the last day.
    midnights: Vec<i64>,
    nights: Vec<Option<Night>>,
    screen: Vec<Option<ScreenDay>>,
    categories: HashMap<String, usize>,
    apps: HashMap<String, usize>,
    complete_through: Vec<i64>,
    devices: usize,
    planned: Vec<Option<f64>>,
}

#[pymethods]
impl Feeds {
    /// `first` is the first day's ordinal and `midnights` the start of each day plus the end of
    /// the last. The rows are SQLite's own: `nights` (id, started, ended, day) in start order,
    /// `stages` (night id, stage, started, ended) in start order or None when no rule reads time
    /// asleep, `screen` (app, category, judgment, started, ended, day, minutes) in id order, and
    /// `planned` (start, created).
    #[new]
    #[allow(clippy::too_many_arguments)]
    fn new(
        first: i32,
        midnights: Vec<i64>,
        nights: Vec<NightRow>,
        stages: Option<Vec<StageRow>>,
        screen: Vec<ScreenRow>,
        complete_through: Vec<PyBackedStr>,
        devices: usize,
        planned: Vec<(PyBackedStr, PyBackedStr)>,
    ) -> PyResult<Self> {
        if midnights.is_empty() || !midnights.is_sorted() {
            return Err(PyValueError::new_err("midnights must be in order"));
        }
        let days = midnights.len() - 1;
        let mut feeds = Self {
            first,
            midnights,
            nights: vec![None; days],
            screen: vec![None; days],
            categories: HashMap::new(),
            apps: HashMap::new(),
            complete_through: complete_through
                .iter()
                .map(|text| parse_instant(text))
                .collect::<PyResult<_>>()?,
            devices,
            planned: vec![None; days],
        };
        feeds.read_nights(&nights, stages.as_deref())?;
        feeds.read_screen(&screen)?;
        for (start, created) in &planned {
            if let Some(day) = feeds.day_at(parse_instant(start)?) {
                let minute = minutes(feeds.midnights[day], parse_instant(created)?);
                let best = feeds.planned[day].map_or(minute, |known: f64| known.min(minute));
                feeds.planned[day] = Some(best);
            }
        }
        Ok(feeds)
    }

    /// Each day with a night: (ordinal, bedtime, wake time, minutes asleep).
    fn night_rows(&self) -> Vec<(i32, f64, f64, Option<f64>)> {
        self.nights
            .iter()
            .enumerate()
            .filter_map(|(day, night)| {
                night.map(|n| (self.first + day as i32, n.bed, n.wake, n.asleep))
            })
            .collect()
    }

    /// Every day's screen minutes: (useful, waste, neutral), 0 on a day without any.
    fn screen_rows(&self) -> Vec<(f64, f64, f64)> {
        self.screen
            .iter()
            .map(|day| {
                day.as_ref()
                    .map_or((0.0, 0.0, 0.0), |d| (d.useful, d.waste, d.neutral))
            })
            .collect()
    }
}

impl Feeds {
    pub fn category(&self, slug: &str) -> Option<usize> {
        self.categories.get(slug).copied()
    }

    pub fn app(&self, slug: &str) -> Option<usize> {
        self.apps.get(slug).copied()
    }

    /// `reference` is the category's or app's index, None when no session names it.
    pub fn reading(&self, source: Source, reference: Option<usize>, day: i32) -> Reading {
        let Some(index) = usize::try_from(day - self.first)
            .ok()
            .filter(|index| *index < self.nights.len())
        else {
            return Reading::default();
        };
        match source {
            Source::WakeTime | Source::Bedtime | Source::TimeAsleep => {
                let Some(night) = self.nights[index] else {
                    return Reading::default();
                };
                let value = match source {
                    Source::WakeTime => Some(night.wake.rem_euclid(1440.0)),
                    Source::Bedtime => Some(night.bed.rem_euclid(1440.0)),
                    _ => night.asleep,
                };
                Reading {
                    value,
                    complete: true,
                    received: true,
                }
            }
            Source::SessionsPlanned => Reading {
                value: self.planned[index],
                complete: true,
                received: true,
            },
            _ => self.screen_reading(source, reference, index),
        }
    }

    /// All devices together: complete only when every active device covers the whole day.
    fn screen_reading(&self, source: Source, reference: Option<usize>, index: usize) -> Reading {
        let totals = self.screen[index].as_ref();
        let (start, end) = (self.midnights[index], self.midnights[index + 1]);
        let reported = &self.complete_through;
        let complete = self.devices > 0
            && self.devices == reported.len()
            && reported.iter().all(|through| *through >= end);
        if totals.is_none() && !reported.iter().any(|through| *through > start) {
            return Reading::default();
        }
        let part = |values: &Vec<f64>| {
            reference
                .and_then(|at| values.get(at).copied())
                .unwrap_or(0.0)
        };
        let value = totals.map_or(0.0, |day| match source {
            Source::ScreenBadApps => day.waste,
            Source::ScreenCategory => part(&day.categories),
            Source::ScreenApp => part(&day.apps),
            _ => day.total,
        });
        Reading {
            value: Some(value),
            complete,
            received: true,
        }
    }

    /// Each day's longest night, the earliest on a tie.
    fn read_nights(&mut self, rows: &[NightRow], stages: Option<&[StageRow]>) -> PyResult<()> {
        // REM, light, and deep minutes by night; a night with stages counts only those.
        let mut asleep: HashMap<i64, [f64; 3]> = HashMap::new();
        for (night, stage, started, ended) in stages.unwrap_or_default() {
            let totals = asleep.entry(*night).or_default();
            let slot = match &**stage {
                "REM" => 0,
                "LIGHT" => 1,
                "DEEP" => 2,
                _ => continue,
            };
            totals[slot] += minutes(parse_instant(started)?, parse_instant(ended)?);
        }
        for (id, started, ended, day) in rows {
            let Some(index) = self.index_of(parse_date(day)?) else {
                continue;
            };
            let (start, end) = (parse_instant(started)?, parse_instant(ended)?);
            let span = minutes(start, end);
            if self.nights[index].is_some_and(|known| span <= known.span) {
                continue;
            }
            let midnight = self.midnights[index];
            self.nights[index] = Some(Night {
                span,
                bed: minutes(midnight, start),
                wake: minutes(midnight, end),
                asleep: stages
                    .is_some()
                    .then(|| asleep.get(id).map_or(span, |t| t[0] + t[1] + t[2])),
            });
        }
        Ok(())
    }

    fn read_screen(&mut self, rows: &[ScreenRow]) -> PyResult<()> {
        let mut parts: Vec<(usize, f64)> = Vec::new();
        for (app, category, judgment, started, ended, day, stored) in rows {
            parts.clear();
            match (started, ended) {
                (Some(start), Some(end)) => {
                    self.clip(parse_instant(start)?, parse_instant(end)?, &mut parts);
                }
                _ => parts.extend(
                    self.index_of(parse_date(day)?)
                        .map(|index| (index, *stored)),
                ),
            }
            let app = slot(&mut self.apps, app);
            let category = slot(&mut self.categories, category);
            for (index, value) in &parts {
                let totals = self.screen[*index].get_or_insert_default();
                totals.total += value;
                match &**judgment {
                    "USEFUL" => totals.useful += value,
                    "WASTE" => totals.waste += value,
                    _ => totals.neutral += value,
                }
                add(&mut totals.categories, category, *value);
                add(&mut totals.apps, app, *value);
            }
        }
        Ok(())
    }

    /// An interval's minutes by local day. Summed hour by hour, as Python does
    /// (`clip_interval_hours`), so both sides round the same way.
    fn clip(&self, start: i64, end: i64, parts: &mut Vec<(usize, f64)>) {
        let mut cursor = start.max(self.midnights[0]);
        let end = end.min(self.midnights[self.midnights.len() - 1]);
        while cursor < end {
            let Some(day) = self.day_at(cursor) else {
                return;
            };
            let (midnight, next) = (self.midnights[day], self.midnights[day + 1]);
            let stop = end.min(next);
            let mut total = 0.0;
            while cursor < stop {
                let hour_end = cursor - (cursor - midnight).rem_euclid(HOUR_US) + HOUR_US;
                let cut = hour_end.min(stop);
                total += minutes(cursor, cut);
                cursor = cut;
            }
            parts.push((day, total));
        }
    }

    fn index_of(&self, day: i32) -> Option<usize> {
        usize::try_from(day - self.first)
            .ok()
            .filter(|index| *index < self.nights.len())
    }

    /// The day an instant falls on, None outside the range read.
    fn day_at(&self, instant: i64) -> Option<usize> {
        let after = self.midnights.partition_point(|start| *start <= instant);
        (after > 0 && after < self.midnights.len()).then(|| after - 1)
    }
}

fn slot(known: &mut HashMap<String, usize>, slug: &str) -> usize {
    if let Some(index) = known.get(slug) {
        return *index;
    }
    let index = known.len();
    known.insert(slug.to_owned(), index);
    index
}

fn add(values: &mut Vec<f64>, index: usize, value: f64) {
    if values.len() <= index {
        values.resize(index + 1, 0.0);
    }
    values[index] += value;
}
