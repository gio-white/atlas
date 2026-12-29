//! Sleep: the nights a device or you logged, and what they add up to. docs/domain/sleep.md

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;

use crate::app::{Route, delete, get, post};
use crate::base::*;
use crate::db::*;
use crate::habits::sleep_goal;

pub fn routes() -> Vec<Route> {
    vec![
        get("/sleep/view", |store, ask| {
            let days = ask.count("days", 7, 1, 366)? as i32;
            let as_of = ask.query("as_of")?.unwrap_or_else(|| store.today());
            json(sleep_view(store, as_of, days)?)
        }),
        get("/sleep/sessions", |store, ask| {
            let day: Option<Day> = ask.query("occurred_on")?;
            let sessions: Vec<SleepSession> = store.rows(
                "WHERE ?1 IS NULL OR occurred_on = ?1 ORDER BY started_at, id",
                [day],
            )?;
            let out: Result<Vec<_>> = sessions.into_iter().map(|row| shown(store, row)).collect();
            json(out?)
        }),
        post("/sleep/sessions", |store, ask| {
            let new = ask.body(|body| {
                Ok(NewNight {
                    started_at: body.need("started_at")?,
                    ended_at: body.need("ended_at")?,
                    stages: body.or("stages", Vec::new())?,
                    note: body.get("note")?,
                    source: Source::Api,
                })
            })?;
            created(shown(store, log_night(store, new)?)?)
        }),
        get("/sleep/sessions/{id}", |store, ask| {
            json(shown(store, store.need(ask.id()?)?)?)
        }),
        delete("/sleep/sessions/{id}", |store, ask| {
            let row: SleepSession = store.need(ask.id()?)?;
            delete_night(store, row.id)?;
            empty()
        }),
    ]
}

// --- Nights as they are stored ---------------------------------------------------------------

/// A stretch of one stage.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Stage {
    pub stage: SleepStage,
    pub started_at: Instant,
    pub ended_at: Instant,
}

impl Field for Stage {
    fn read(value: &Value) -> Result<Self, Issue> {
        let mut fields = Fields::of(value)?;
        let stage = Self {
            stage: fields.need("stage")?,
            started_at: fields.need("started_at")?,
            ended_at: fields.need("ended_at")?,
        };
        fields.done()?;
        Ok(stage)
    }
}

pub struct NewNight {
    pub started_at: Instant,
    pub ended_at: Instant,
    pub stages: Vec<Stage>,
    pub note: Option<String>,
    pub source: Source,
}

#[derive(Serialize)]
struct NightOut {
    id: i64,
    started_at: Instant,
    ended_at: Instant,
    occurred_on: Day,
    note: Option<String>,
    source: Source,
    created_at: Instant,
    stages: Vec<Stage>,
}

fn shown(store: &Store<'_>, row: SleepSession) -> Result<NightOut> {
    let stages = store.query(
        "SELECT stage, started_at, ended_at FROM sleep_session_stage
         WHERE session_id = ? ORDER BY started_at",
        [row.id],
        read_stage,
    )?;
    Ok(NightOut {
        id: row.id,
        started_at: row.started_at,
        ended_at: row.ended_at,
        occurred_on: row.occurred_on,
        note: row.note,
        source: row.source,
        created_at: row.created_at,
        stages,
    })
}

pub fn delete_night(store: &Store<'_>, id: i64) -> Result<()> {
    delete_stages(store, id)?;
    store.delete::<SleepSession>(id)
}

pub fn delete_stages(store: &Store<'_>, night: i64) -> Result<()> {
    store.run(
        "DELETE FROM sleep_session_stage WHERE session_id = ?",
        [night],
    )?;
    Ok(())
}

pub fn read_stage(row: &Row<'_>) -> rusqlite::Result<Stage> {
    Ok(Stage {
        stage: row.get(0)?,
        started_at: row.get(1)?,
        ended_at: row.get(2)?,
    })
}

/// Stores a night. It belongs to the local day you woke up on.
pub fn log_night(store: &Store<'_>, new: NewNight) -> Result<SleepSession> {
    let mut stages = new.stages;
    stages.sort_by_key(|stage| stage.started_at);
    if new.ended_at <= new.started_at {
        return Err(Error::invalid("ended_at must be after started_at"));
    }
    let mut last = new.started_at;
    for stage in &stages {
        if stage.ended_at <= stage.started_at {
            return Err(Error::invalid("each stage must end after it starts"));
        }
        if stage.started_at < new.started_at || stage.ended_at > new.ended_at {
            return Err(Error::invalid("stages must fall inside the session"));
        }
        if stage.started_at < last {
            return Err(Error::invalid("stages must not overlap"));
        }
        last = stage.ended_at;
    }
    let night = store.add(SleepSession {
        id: 0,
        started_at: new.started_at,
        ended_at: new.ended_at,
        occurred_on: store.day_of(new.ended_at),
        note: new.note,
        source: new.source,
        created_at: store.now(),
        device: None,
    })?;
    for stage in stages {
        store.add(SleepSessionStage {
            id: 0,
            session_id: night.id,
            stage: stage.stage,
            started_at: stage.started_at,
            ended_at: stage.ended_at,
        })?;
    }
    Ok(night)
}

// --- Nights as they are read -----------------------------------------------------------------

#[derive(Clone, Copy, Debug, Default, Serialize)]
pub struct StageMinutes {
    awake: f64,
    rem: f64,
    light: f64,
    deep: f64,
}

#[derive(Clone, Copy, Debug, Serialize)]
struct Segment {
    stage: SleepStage,
    start_offset: f64,
    end_offset: f64,
}

/// One day's night. Offsets are minutes from the midnight it woke up after: a bedtime of −30 is
/// 23:30.
#[derive(Clone, Debug, Serialize)]
pub struct Night {
    date: Day,
    session_id: i64,
    started_at: Instant,
    ended_at: Instant,
    pub bed_offset: f64,
    pub wake_offset: f64,
    in_bed_minutes: f64,
    /// REM, light, and deep; the whole night when it came without stages.
    pub asleep_minutes: f64,
    stages: StageMinutes,
    segments: Vec<Segment>,
}

/// Each day's night from `start` to `end`: the longest one that ended on it, the earliest on a
/// tie. Habits judge the same figures the sleep page shows.
pub fn nights(store: &Store<'_>, start: Day, end: Day) -> Result<BTreeMap<Day, Night>> {
    let mut longest: BTreeMap<Day, SleepSession> = BTreeMap::new();
    let sessions: Vec<SleepSession> = store.rows(
        "WHERE occurred_on BETWEEN ? AND ? ORDER BY started_at, id",
        [start, end],
    )?;
    for session in sessions {
        let span = |night: &SleepSession| night.ended_at.0 - night.started_at.0;
        match longest.get(&session.occurred_on) {
            Some(known) if span(&session) <= span(known) => {}
            _ => {
                longest.insert(session.occurred_on, session);
            }
        }
    }
    let mut stages: HashMap<i64, Vec<Stage>> = HashMap::new();
    if !longest.is_empty() {
        let rows = store.query(
            "SELECT stage, s.started_at, s.ended_at, session_id
             FROM sleep_session_stage s JOIN sleep_session n ON n.id = s.session_id
             WHERE n.occurred_on BETWEEN ? AND ? ORDER BY s.started_at",
            [start, end],
            |row| Ok((row.get::<_, i64>(3)?, read_stage(row)?)),
        )?;
        for (night, stage) in rows {
            stages.entry(night).or_default().push(stage);
        }
    }
    Ok(longest
        .into_iter()
        .map(|(day, session)| {
            let stages = stages.remove(&session.id).unwrap_or_default();
            (day, measure(store.midnight(day), &session, &stages))
        })
        .collect())
}

fn measure(midnight: Instant, session: &SleepSession, stages: &[Stage]) -> Night {
    let mut totals = StageMinutes::default();
    let mut segments = Vec::with_capacity(stages.len());
    for span in stages {
        let total = match span.stage {
            SleepStage::Awake => &mut totals.awake,
            SleepStage::Rem => &mut totals.rem,
            SleepStage::Light => &mut totals.light,
            SleepStage::Deep => &mut totals.deep,
        };
        *total += minutes_between(span.started_at, span.ended_at);
        segments.push(Segment {
            stage: span.stage,
            start_offset: minutes_between(midnight, span.started_at),
            end_offset: minutes_between(midnight, span.ended_at),
        });
    }
    let in_bed = minutes_between(session.started_at, session.ended_at);
    Night {
        date: session.occurred_on,
        session_id: session.id,
        started_at: session.started_at,
        ended_at: session.ended_at,
        bed_offset: minutes_between(midnight, session.started_at),
        wake_offset: minutes_between(midnight, session.ended_at),
        in_bed_minutes: in_bed,
        asleep_minutes: if stages.is_empty() {
            in_bed
        } else {
            totals.rem + totals.light + totals.deep
        },
        stages: totals,
        segments,
    }
}

#[derive(Serialize)]
struct SleepDay {
    date: Day,
    night: Option<Night>,
}

/// The `days` ending on `as_of`.
#[derive(Serialize)]
pub struct SleepView {
    as_of: Day,
    range_start: Day,
    range_end: Day,
    /// Minutes asleep to reach on `as_of`.
    goal: f64,
    night: Option<Night>,
    days: Vec<SleepDay>,
    pub nights_logged: usize,
    pub average_asleep: Option<f64>,
    pub average_bed_offset: Option<f64>,
    pub average_wake_offset: Option<f64>,
    average_stages: Option<StageMinutes>,
    /// How much bed and wake times vary: the standard deviation, in minutes, of two nights on.
    bed_spread: Option<f64>,
    wake_spread: Option<f64>,
    /// When the newest night, in the window or not, reached Atlas.
    last_recorded_at: Option<Instant>,
}

pub fn sleep_view(store: &Store<'_>, as_of: Day, days: i32) -> Result<SleepView> {
    let start = as_of - (days - 1);
    let mut nights = nights(store, start, as_of)?;
    let all = |of: fn(&Night) -> f64| nights.values().map(of).collect::<Vec<f64>>();
    let (asleep, bed, wake) = (
        all(|night| night.asleep_minutes),
        all(|night| night.bed_offset),
        all(|night| night.wake_offset),
    );
    let staged: Vec<StageMinutes> = nights
        .values()
        .filter(|night| !night.segments.is_empty())
        .map(|night| night.stages)
        .collect();
    let stage = |of: fn(&StageMinutes) -> f64| {
        mean(&staged.iter().map(of).collect::<Vec<_>>()).unwrap_or(0.0)
    };
    Ok(SleepView {
        as_of,
        range_start: start,
        range_end: as_of,
        goal: sleep_goal(store)?.on(as_of),
        night: nights.get(&as_of).cloned(),
        average_stages: (!staged.is_empty()).then(|| StageMinutes {
            awake: stage(|minutes| minutes.awake),
            rem: stage(|minutes| minutes.rem),
            light: stage(|minutes| minutes.light),
            deep: stage(|minutes| minutes.deep),
        }),
        nights_logged: nights.len(),
        days: start
            .to(as_of)
            .map(|date| SleepDay {
                date,
                night: nights.remove(&date),
            })
            .collect(),
        average_asleep: mean(&asleep),
        average_bed_offset: mean(&bed),
        average_wake_offset: mean(&wake),
        bed_spread: spread(&bed),
        wake_spread: spread(&wake),
        last_recorded_at: store.db.query_row(
            "SELECT max(created_at) FROM sleep_session",
            [],
            |row| row.get(0),
        )?,
    })
}

fn spread(values: &[f64]) -> Option<f64> {
    if values.len() < 2 {
        return None;
    }
    let middle = mean(values)?;
    let squares: Vec<f64> = values
        .iter()
        .map(|value| (value - middle).powi(2))
        .collect();
    mean(&squares).map(f64::sqrt)
}
