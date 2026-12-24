//! Every quest item in memory, and what is worked out from the tree: progress, what is left to
//! do, the next action, pace, and how recently something was worked on. Atlas has one user and
//! at most a few thousand items, so reading them all takes a couple of milliseconds.

use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap};
use std::rc::Rc;

use serde::Serialize;

use super::item::{Item, ItemRef, Key, Kind, Status};
use super::outline::TaskView;
use crate::base::*;
use crate::db::*;

pub type Shares = HashMap<Key, f64>;

pub struct Quests<'a> {
    pub store: &'a Store<'a>,
    pub now: Instant,
    pub items: BTreeMap<Key, Item>,
    /// In tree order: containers first, then direct tasks, each by position.
    children: HashMap<Key, Vec<Key>>,
    /// Each task's sessions, oldest first.
    sessions: HashMap<i64, Vec<TimeBlock>>,
    shares: RefCell<HashMap<Key, Rc<Shares>>>,
    pub(super) shown: RefCell<HashMap<i64, Rc<TaskView>>>,
}

names! {
    ChapterState {
        Empty = "empty", NotStarted = "not_started",
        InProgress = "in_progress", Completed = "completed",
    }
    PaceState { Ahead = "ahead", OnPace = "on_pace", Behind = "behind", Overdue = "overdue" }
    Warmth { Warm = "warm", Cold = "cold" }
}

/// How a dated item keeps up with a straight line from its first day to its date.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Pace {
    pub state: PaceState,
    /// Days ahead or behind the line (overdue: days past the date); 0 when on pace.
    pub days: i64,
    /// Days from today to the date, negative once it has passed.
    pub days_left: i64,
    /// The progress the line asks for today, 0 to 1.
    pub expected: f64,
}

/// How far progress may run from the line and still count as on pace.
const PACE_SLACK_DAYS: i64 = 7;
/// Worked on within this many days: warm. Nothing for more than `COLD_DAYS`: cold.
const WARM_DAYS: i64 = 7;
const COLD_DAYS: i64 = 21;

#[derive(Clone, Copy, Debug, Serialize)]
pub struct Activity {
    /// The last day a task was started or finished, or a session was kept.
    last_worked_on: Option<Day>,
    /// Days since then, or since the item was made when nothing has happened yet.
    quiet_days: i64,
    warmth: Option<Warmth>,
}

/// How an item counts toward one item above it.
#[derive(Clone, Debug, Serialize)]
pub struct Above {
    pub item: ItemRef,
    /// How much of it this item is, 0 to 1.
    share: f64,
    /// What finishing this item adds to its progress, 0 to 1.
    pub adds: f64,
}

/// Each task's share (0 to 1) of its milestone or side quest, from percentage weights.
///
/// Tasks with no weight split what is left of 100 evenly. The result is scaled to add up to 1,
/// so weights that drift from 100 (a task moved in or out) still give sensible shares; all zero,
/// or none set, gives every task the same.
pub fn task_shares(weights: &[Option<f64>]) -> Vec<f64> {
    let given = sum(weights.iter().flatten().map(|weight| weight.max(0.0)));
    let unset = weights.iter().filter(|weight| weight.is_none()).count();
    let rest = (100.0 - given).max(0.0) / unset.max(1) as f64;
    let weight = |weight: &Option<f64>| weight.map_or(rest, |weight| weight.max(0.0));
    let total = sum(weights.iter().map(weight));
    weights
        .iter()
        .map(|one| match total > 0.0 {
            true => weight(one) / total,
            false => 1.0 / weights.len() as f64,
        })
        .collect()
}

fn pace(progress: f64, start: Day, due: Day, today: Day) -> Pace {
    let days = |from: Day, to: Day| i64::from(to.0 - from.0);
    let span = days(start, due).max(1);
    let elapsed = days(start, today).clamp(0, span);
    let expected = elapsed as f64 / span as f64;
    let days_left = days(today, due);
    let (state, days, expected) = if today > due && progress < 1.0 {
        (PaceState::Overdue, -days_left, 1.0)
    } else {
        match rounded((expected - progress) * span as f64) {
            lag if lag > PACE_SLACK_DAYS => (PaceState::Behind, lag, expected),
            lag if lag < -PACE_SLACK_DAYS => (PaceState::Ahead, -lag, expected),
            _ => (PaceState::OnPace, 0, expected),
        }
    };
    Pace {
        state,
        days,
        days_left,
        expected,
    }
}

impl<'a> Quests<'a> {
    pub fn load(store: &'a Store<'a>) -> Result<Self> {
        let mut items = BTreeMap::new();
        for kind in Kind::ALL {
            items.extend(
                Item::all(store, *kind)?
                    .into_iter()
                    .map(|item| (item.key, item)),
            );
        }
        let mut children: HashMap<Key, Vec<Key>> = HashMap::new();
        for item in items.values() {
            if let Some(parent) = item.parent {
                children.entry(parent).or_default().push(item.key);
            }
        }
        for keys in children.values_mut() {
            keys.sort_by_key(|key| (key.0 == Kind::Task, items[key].position, key.1));
        }
        let mut sessions: HashMap<i64, Vec<TimeBlock>> = HashMap::new();
        for session in store.rows::<TimeBlock>("ORDER BY start_at, id", [])? {
            sessions.entry(session.task_id).or_default().push(session);
        }
        Ok(Self {
            store,
            now: store.now(),
            items,
            children,
            sessions,
            shares: RefCell::default(),
            shown: RefCell::default(),
        })
    }

    pub fn need(&self, key: Key) -> Result<&Item> {
        self.items.get(&key).ok_or_else(|| key.missing())
    }

    pub fn of_kind(&self, kind: Kind) -> impl Iterator<Item = &Item> {
        self.items
            .range(Key(kind, i64::MIN)..=Key(kind, i64::MAX))
            .map(|(_, item)| item)
    }

    pub fn children(&self, key: Key) -> &[Key] {
        self.children.get(&key).map_or(&[], Vec::as_slice)
    }

    /// The children that are not archived.
    pub fn live(&self, key: Key) -> impl Iterator<Item = &Item> {
        let items = self.children(key).iter().map(|key| &self.items[key]);
        items.filter(|item| !item.archived())
    }

    pub fn sessions(&self, task: i64) -> &[TimeBlock] {
        self.sessions.get(&task).map_or(&[], Vec::as_slice)
    }

    pub fn all_sessions(&self) -> impl Iterator<Item = &TimeBlock> {
        self.sessions.values().flatten()
    }

    /// The items above this one, nearest first.
    pub fn ancestors(&self, item: &Item) -> impl Iterator<Item = &Item> {
        let above = |item: &Item| item.parent.and_then(|key| self.items.get(&key));
        std::iter::successors(above(item), move |item| above(item))
    }

    /// The items above this one, from the root down.
    pub fn path(&self, item: &Item) -> Vec<ItemRef> {
        let mut path: Vec<ItemRef> = self.ancestors(item).map(ItemRef::from).collect();
        path.reverse();
        path
    }

    /// The item and everything under it, archived or not.
    pub fn at_or_under(&self, key: Key) -> Vec<Key> {
        let mut found = vec![key];
        let mut next = 0;
        while let Some(key) = found.get(next).copied() {
            found.extend_from_slice(self.children(key));
            next += 1;
        }
        found
    }

    /// The tasks under an item in tree order, leaving out archived ones and what is under an
    /// archived item. Of a task: itself, unless archived.
    pub fn tasks_under<'q>(&'q self, item: &'q Item) -> Vec<&'q Item> {
        if item.is_task() {
            return if item.archived() { vec![] } else { vec![item] };
        }
        let children = self.live(item.key);
        children.flat_map(|child| self.tasks_under(child)).collect()
    }

    /// How far a chapter is, from its tasks. An empty one is never completed.
    pub fn chapter_state(&self, chapter: Key) -> ChapterState {
        let tasks: Vec<_> = self.live(chapter).map(Item::task_status).collect();
        if tasks.is_empty() {
            ChapterState::Empty
        } else if tasks.iter().all(|status| *status == TaskStatus::Completed) {
            ChapterState::Completed
        } else if tasks.iter().any(|status| *status != TaskStatus::Todo) {
            ChapterState::InProgress
        } else {
            ChapterState::NotStarted
        }
    }

    /// What is still to finish directly under an item, in tree order. It can be completed
    /// without asking when it has something under it and none of that is open.
    pub fn open_children(&self, key: Key) -> Vec<&Item> {
        let done = |item: &Item| match item.key.0 {
            Kind::Chapter => self.chapter_state(item.key) == ChapterState::Completed,
            _ => item.completed(),
        };
        self.live(key).filter(|item| !done(item)).collect()
    }

    /// How much each item counts toward `item` (0 to 1, adding up to 1).
    ///
    /// A milestone, side quest, or chapter shares by task weight, chapters folded in, so its
    /// shares are of tasks. In a goal or ambition every milestone or goal is one equal part, and
    /// the loose tasks directly on it are together one more, split evenly: ticking off a small
    /// task never counts as much as a whole goal.
    pub fn shares(&self, item: &Item) -> Rc<Shares> {
        if let Some(known) = self.shares.borrow().get(&item.key) {
            return known.clone();
        }
        let shares: Shares = if item.key.0.weighs_tasks() || item.key.0 == Kind::Chapter {
            let tasks = self.tasks_under(item);
            let weights: Vec<_> = tasks.iter().map(|task| task.weight).collect();
            let keys = tasks.iter().map(|task| task.key);
            keys.zip(task_shares(&weights)).collect()
        } else {
            let children: Vec<_> = self.live(item.key).collect();
            let loose = children.iter().filter(|child| child.is_task()).count();
            let parts = children.len() - loose + usize::from(loose > 0);
            let share = |child: &Item| match child.is_task() {
                true => 1.0 / parts as f64 / loose as f64,
                false => 1.0 / parts as f64,
            };
            children
                .iter()
                .map(|child| (child.key, share(child)))
                .collect()
        };
        let shares = Rc::new(shares);
        self.shares.borrow_mut().insert(item.key, shares.clone());
        shares
    }

    /// Progress from 0 to 1, or None when nothing is under the item.
    ///
    /// A task is 1 once completed (in progress counts 0). Above, it is the shares of what is
    /// done. Completing an item by hand does not change its progress, except that a completed
    /// one with nothing under it counts 1.
    pub fn progress(&self, item: &Item) -> Option<f64> {
        self.progress_if(item, &|_| true)
    }

    /// `progress` as it stood when a local day began: tasks finished on it or later count as
    /// open. The tree is today's, so a task added, moved, or archived since counts as if it had
    /// always been where it is now.
    pub fn progress_before(&self, item: &Item, day: Day) -> Option<f64> {
        let finished = |task: &Item| task.completed_at.map(|at| self.store.day_of(at));
        self.progress_if(item, &|task| finished(task).is_none_or(|on| on < day))
    }

    /// `progress` with a completed task counting only when `counts` says so.
    fn progress_if(&self, item: &Item, counts: &dyn Fn(&Item) -> bool) -> Option<f64> {
        if item.is_task() {
            let done = item.completed() && counts(item);
            return Some(if done { 1.0 } else { 0.0 });
        }
        let folded = item.key.0.weighs_tasks() || item.key.0 == Kind::Chapter;
        let parts: Vec<&Item> = match folded {
            true => self.tasks_under(item),
            false => self.live(item.key).collect(),
        };
        if parts.is_empty() {
            return item.completed().then_some(1.0);
        }
        let shares = self.shares(item);
        Some(sum(parts.iter().map(|part| {
            shares[&part.key] * self.progress_if(part, counts).unwrap_or(0.0)
        })))
    }

    /// How this item counts toward each item above it, nearest first. Chapters are left out.
    pub fn above(&self, item: &Item) -> Vec<Above> {
        let left = match item.completed() || item.archived() {
            true => 0.0,
            false => 1.0 - self.progress(item).unwrap_or(0.0),
        };
        let mut below = item.key;
        let mut share = 1.0;
        self.ancestors(item)
            .filter(|parent| parent.key.0 != Kind::Chapter)
            .map(|parent| {
                share *= self.shares(parent).get(&below).copied().unwrap_or(0.0);
                below = parent.key;
                Above {
                    item: parent.into(),
                    share,
                    adds: share * left,
                }
            })
            .collect()
    }

    /// A task's share of its milestone or side quest. None for any other item or place.
    pub fn weight_share(&self, item: &Item) -> Option<f64> {
        if !item.is_task() || item.archived() {
            return None;
        }
        let root = self
            .ancestors(item)
            .find(|parent| parent.key.0 != Kind::Chapter)
            .filter(|parent| parent.key.0.weighs_tasks())?;
        self.shares(root).get(&item.key).copied()
    }

    /// Whether a goal, milestone, or side quest with a date is keeping up.
    pub fn pace(&self, item: &Item) -> Option<Pace> {
        if item.completed() || matches!(item.key.0, Kind::Ambition | Kind::Task) {
            return None;
        }
        let start = self.store.day_of(item.created_at);
        let progress = self.progress(item)?;
        Some(pace(progress, start, item.due_on?, self.store.today()))
    }

    /// How recently anything under this item was worked on. A new item counts from the day it
    /// was made, so it never starts cold, and only real work makes it warm.
    pub fn activity(&self, item: &Item) -> Activity {
        let today = self.store.today();
        let moments = self.tasks_under(item).into_iter().flat_map(|task| {
            let done = self.sessions(task.key.1).iter();
            let done = done.filter(|session| session.status == BlockStatus::Completed);
            let kept = done.map(|session| session.end_at);
            task.started_at
                .into_iter()
                .chain(task.completed_at)
                .chain(kept)
        });
        let days = moments.map(|moment| self.store.day_of(moment));
        let last = days.filter(|day| *day <= today).max();
        let since = last.unwrap_or_else(|| self.store.day_of(item.created_at));
        let quiet = i64::from(today.0 - since.0).max(0);
        Activity {
            last_worked_on: last,
            quiet_days: quiet,
            warmth: if last.is_some() && quiet <= WARM_DAYS {
                Some(Warmth::Warm)
            } else if quiet > COLD_DAYS && !item.completed() {
                Some(Warmth::Cold)
            } else {
                None
            },
        }
    }

    /// The task to work on next under `item`: the open one with the earliest session still
    /// ahead; else the first in progress; else the first to do by due date, priority, and place.
    pub fn next_action<'q>(&'q self, item: &'q Item) -> Option<&'q Item> {
        let mut open = self.tasks_under(item);
        open.retain(|task| !task.completed());
        let next_start = |task: &Item| {
            let ahead = self.sessions(task.key.1).iter();
            let ahead = ahead.filter(|session| session.is_ahead(self.now));
            ahead.map(|session| session.start_at).min()
        };
        let planned = open
            .iter()
            .filter_map(|task| Some((next_start(task)?, *task)));
        // `min_by_key` keeps the first of equals: tree order.
        if let Some((_, task)) = planned.min_by_key(|(start, _)| *start) {
            return Some(task);
        }
        let started = |task: &&&Item| task.task_status() == TaskStatus::InProgress;
        if let Some(task) = open.iter().find(started) {
            return Some(task);
        }
        open.into_iter().min_by_key(|task| urgency(task))
    }

    /// The next action of each active goal, then of each active side quest, once per task.
    pub fn next_actions(&self) -> Vec<&Item> {
        let mut found: Vec<&Item> = Vec::new();
        for kind in [Kind::Goal, Kind::SideQuest] {
            for item in self.in_order(kind, true) {
                if item.status != Status::Quest(QuestStatus::Active) {
                    continue;
                }
                if let Some(task) = self.next_action(item)
                    && !found.iter().any(|known| known.key == task.key)
                {
                    found.push(task);
                }
            }
        }
        found
    }

    /// Every item of one kind, by position.
    pub fn in_order(&self, kind: Kind, archived: bool) -> Vec<&Item> {
        let items = self.of_kind(kind);
        let mut items: Vec<_> = items.filter(|item| archived || !item.archived()).collect();
        items.sort_by_key(|item| (item.position, item.key));
        items
    }
}

/// Dated tasks first, the nearest first, then the most important.
pub fn urgency(task: &Item) -> (Day, std::cmp::Reverse<TaskPriority>) {
    (
        task.due_on.unwrap_or(Day(i32::MAX)),
        std::cmp::Reverse(task.priority),
    )
}
