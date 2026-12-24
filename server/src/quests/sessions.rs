//! Sessions: time set aside for a task. Finishing one never finishes its task.
//! docs/domain/time-blocks.md

use std::collections::HashSet;

use rusqlite::params;
use serde::Serialize;

use super::item::{Item, Key, Kind};
use super::{find_task, move_task};
use crate::app::{Route, delete, get, patch, post};
use crate::base::*;
use crate::db::*;

pub fn routes() -> Vec<Route> {
    vec![
        get("/time-blocks", |store, ask| {
            let (start, end): (Option<Instant>, Option<Instant>) =
                (ask.query("start")?, ask.query("end")?);
            let task: Option<i64> = ask.query("task_id")?;
            let rows: Vec<TimeBlock> = store.rows(
                "WHERE (?1 IS NULL OR end_at > ?1) AND (?2 IS NULL OR start_at < ?2)
                 AND (?3 IS NULL OR task_id = ?3) ORDER BY start_at, id",
                params![start, end, task],
            )?;
            let crossing = overlapping(&rows.iter().collect::<Vec<_>>());
            let shown = rows.into_iter().map(|row| {
                let overlaps = crossing.contains(&row.id);
                Session::new(row, store.now(), overlaps)
            });
            json(shown.collect::<Vec<_>>())
        }),
        post("/time-blocks", |store, ask| {
            let (task, start, end) = ask.body(|body| {
                Ok((
                    body.need("task_id")?,
                    body.need("start_at")?,
                    body.need("end_at")?,
                ))
            })?;
            created(schedule(store, task, start, end)?)
        }),
        patch("/time-blocks/{id}", |store, ask| {
            let (start, end) = ask.body(|body| Ok((body.get("start_at")?, body.get("end_at")?)))?;
            let mut row = find(store, ask.id()?)?;
            row.start_at = start.unwrap_or(row.start_at);
            row.end_at = end.unwrap_or(row.end_at);
            check_window(row.start_at, row.end_at)?;
            save(store, row)
        }),
        delete("/time-blocks/{id}", |store, ask| {
            store.delete::<TimeBlock>(find(store, ask.id()?)?.id)?;
            empty()
        }),
        // It happened. A task you had not started is now in progress; nothing else changes.
        post("/time-blocks/{id}/complete", |store, ask| {
            let mut row = find(store, ask.id()?)?;
            row.status = BlockStatus::Completed;
            let mut task = find_task(store, row.task_id)?;
            if task.task_status() == TaskStatus::Todo {
                move_task(&mut task, TaskStatus::InProgress, store.now());
                task.updated_at = store.now();
                task.save(store)?;
            }
            save(store, row)
        }),
        post("/time-blocks/{id}/cancel", |store, ask| {
            let mut row = find(store, ask.id()?)?;
            row.status = BlockStatus::Cancelled;
            save(store, row)
        }),
        // Its time came and it was not held. Unlike a cancelled one it still counts.
        post("/time-blocks/{id}/miss", |store, ask| {
            let mut row = find(store, ask.id()?)?;
            row.check_can_miss(store.now())?;
            row.status = BlockStatus::Missed;
            save(store, row)
        }),
        // Back to planned: takes an answer back while the task is still open.
        post("/time-blocks/{id}/reopen", |store, ask| {
            let mut row = find(store, ask.id()?)?;
            if row.status == BlockStatus::Scheduled {
                return Err(Error::invalid("this session is already planned"));
            }
            check_can_schedule(&find_task(store, row.task_id)?)?;
            row.status = BlockStatus::Scheduled;
            save(store, row)
        }),
        // Plans a past session again: the old one is recorded as missed, and a new one is made.
        post("/time-blocks/{id}/reschedule", |store, ask| {
            let (start, end) =
                ask.body(|body| Ok((body.need("start_at")?, body.need("end_at")?)))?;
            let mut row = find(store, ask.id()?)?;
            row.check_can_miss(store.now())?;
            row.status = BlockStatus::Missed;
            let task = row.task_id;
            save(store, row)?;
            created(schedule(store, task, start, end)?)
        }),
    ]
}

impl TimeBlock {
    pub fn minutes(&self) -> f64 {
        minutes_between(self.start_at, self.end_at)
    }

    /// Whether it takes up time in a plan: it was not called off and did not go missed.
    pub fn holds_time(&self) -> bool {
        !matches!(self.status, BlockStatus::Cancelled | BlockStatus::Missed)
    }

    /// Planned, and not over yet.
    pub fn is_ahead(&self, now: Instant) -> bool {
        self.status == BlockStatus::Scheduled && self.end_at > now
    }

    /// Still planned after its end: it waits for you to say whether it happened.
    pub fn is_unconfirmed(&self, now: Instant) -> bool {
        self.status == BlockStatus::Scheduled && self.end_at <= now
    }

    fn check_can_miss(&self, now: Instant) -> Result<()> {
        if self.status != BlockStatus::Scheduled {
            return Err(Error::invalid(
                "only a planned session can be marked as didn't happen",
            ));
        }
        if self.start_at > now {
            return Err(Error::invalid(
                "a session that has not started yet can be cancelled, not missed",
            ));
        }
        Ok(())
    }
}

/// A session as the API sends it.
#[derive(Debug, Serialize)]
pub struct Session {
    #[serde(flatten)]
    pub row: TimeBlock,
    minutes: f64,
    unconfirmed: bool,
    /// Another session in the same answer holds some of the same time.
    overlaps: bool,
}

impl Session {
    pub fn new(row: TimeBlock, now: Instant, overlaps: bool) -> Self {
        Self {
            minutes: row.minutes(),
            unconfirmed: row.is_unconfirmed(now),
            overlaps,
            row,
        }
    }
}

/// The sessions that hold time at the same moment as another. `rows` go from the oldest on.
pub fn overlapping(rows: &[&TimeBlock]) -> HashSet<i64> {
    let held: Vec<_> = rows.iter().filter(|row| row.holds_time()).collect();
    let mut found = HashSet::new();
    for (at, row) in held.iter().enumerate() {
        let later = held[at + 1..].iter();
        for other in later.take_while(|other| other.start_at < row.end_at) {
            found.extend([row.id, other.id]);
        }
    }
    found
}

/// How many of the sessions due an answer were done.
#[derive(Clone, Copy, Debug, Default)]
pub struct Kept {
    pub kept: usize,
    pub total: usize,
}

impl Kept {
    /// Done sessions are kept; missed ones, and those still planned after their end, only count
    /// in the total. Cancelled ones, and planned ones that are not over, are left out.
    pub fn of<'s>(sessions: impl IntoIterator<Item = &'s TimeBlock>, now: Instant) -> Self {
        let mut found = Self::default();
        for session in sessions {
            let kept = session.status == BlockStatus::Completed;
            let due = session.status == BlockStatus::Missed || session.is_unconfirmed(now);
            found.kept += usize::from(kept);
            found.total += usize::from(kept || due);
        }
        found
    }
}

/// The sessions that start on one of these days, oldest first.
pub fn sessions_on(store: &Store<'_>, first: Day, last: Day) -> Result<Vec<TimeBlock>> {
    let (start, end) = store.span(first, last);
    store.rows(
        "WHERE start_at >= ? AND start_at < ? ORDER BY start_at, id",
        [start, end],
    )
}

fn find(store: &Store<'_>, id: i64) -> Result<TimeBlock> {
    store
        .find(id)?
        .ok_or_else(|| Error::no_id("time_block", id))
}

fn save(store: &Store<'_>, mut row: TimeBlock) -> Result<Reply> {
    row.updated_at = store.now();
    store.save(&row)?;
    json(Session::new(row, store.now(), false))
}

fn check_window(start: Instant, end: Instant) -> Result<()> {
    if end <= start {
        return Err(Error::invalid("a time block must end after it starts"));
    }
    Ok(())
}

fn check_can_schedule(task: &Item) -> Result<()> {
    if task.completed() {
        return Err(Error::invalid(
            "a completed task takes no new time blocks; reopen it first",
        ));
    }
    if task.archived() {
        return Err(Error::invalid("an archived task takes no new time blocks"));
    }
    Ok(())
}

/// Sets time aside for a task.
pub fn schedule(store: &Store<'_>, task: i64, start: Instant, end: Instant) -> Result<Session> {
    let task = Item::find(store, Key(Kind::Task, task))?
        .ok_or_else(|| Error::Invalid(format!("task {task} does not exist")))?;
    check_can_schedule(&task)?;
    check_window(start, end)?;
    let row = store.add(TimeBlock {
        id: 0,
        task_id: task.key.1,
        start_at: start,
        end_at: end,
        status: BlockStatus::Scheduled,
        provider: BlockProvider::Internal,
        external_event_id: None,
        created_at: store.now(),
        updated_at: store.now(),
    })?;
    Ok(Session::new(row, store.now(), false))
}

/// A finished or archived task needs no more time: its sessions that have not started are
/// called off. One that has started is left for you to answer.
pub fn call_off_ahead(store: &Store<'_>, task: i64) -> Result<()> {
    store.run(
        "UPDATE time_block SET status = ?, updated_at = ?2
         WHERE task_id = ?3 AND status = ?4 AND start_at > ?2",
        params![
            BlockStatus::Cancelled,
            store.now(),
            task,
            BlockStatus::Scheduled
        ],
    )?;
    Ok(())
}
