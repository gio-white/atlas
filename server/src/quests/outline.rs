//! What the quest screens show: one item with its computed state, and the trees, lists, today,
//! and plan built from them. Every number comes from `Quests`.

use std::collections::BTreeMap;
use std::rc::Rc;

use serde::Serialize;

use super::item::{Item, ItemRef, Key, Kind, Status};
use super::sessions::{Session, overlapping};
use super::tree::{Above, Activity, ChapterState, Pace, Quests, urgency};
use crate::app::{Route, get};
use crate::base::*;
use crate::db::*;

pub fn routes() -> Vec<Route> {
    vec![
        get("/views/main-quests", |store, ask| {
            let archived = ask.flag("include_archived")?;
            json(Quests::load(store)?.main_quests(archived))
        }),
        get("/views/quest-map", |store, _| {
            json(Quests::load(store)?.map())
        }),
        get("/views/ambitions/{id}", |store, ask| {
            let archived = ask.flag("include_archived")?;
            let quests = Quests::load(store)?;
            let ambition = quests.need(Key(Kind::Ambition, ask.id()?))?;
            json(quests.ambition(ambition, archived))
        }),
        get("/views/goals/{id}", |store, ask| {
            let archived = ask.flag("include_archived")?;
            let quests = Quests::load(store)?;
            let goal = quests.need(Key(Kind::Goal, ask.id()?))?;
            json(quests.goal_tree(goal, archived))
        }),
        get("/views/side-quests", |store, ask| {
            let archived = ask.flag("include_archived")?;
            json(Quests::load(store)?.side_quests(archived))
        }),
        get("/views/side-quests/{id}", |store, ask| {
            let archived = ask.flag("include_archived")?;
            let quests = Quests::load(store)?;
            let side = quests.need(Key(Kind::SideQuest, ask.id()?))?;
            json(SideQuestTree {
                side_quest: quests.item(side),
                chapters: quests.chapters(side.key, archived),
                tasks: quests.tasks(side.key, archived),
            })
        }),
        get("/views/inbox", |store, _| {
            json(Quests::load(store)?.inbox())
        }),
        get("/views/today", |store, ask| {
            let as_of = ask.query("as_of")?;
            json(Quests::load(store)?.today(as_of.unwrap_or_else(|| store.today())))
        }),
        get("/views/plan", |store, ask| {
            let (start, end) = (ask.query_need("start")?, ask.query_need("end")?);
            json(Quests::load(store)?.plan(start, end))
        }),
    ]
}

// --- One item --------------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct TaskView {
    pub id: i64,
    pub title: String,
    pub description: Option<String>,
    pub status: TaskStatus,
    pub priority: TaskPriority,
    pub estimate_minutes: Option<i64>,
    pub due_on: Option<Day>,
    pub weight: Option<f64>,
    pub weight_share: Option<f64>,
    pub position: i64,
    pub parent: Option<ItemRef>,
    pub path: Vec<ItemRef>,
    pub inbox: bool,
    pub standalone: bool,
    pub organized_at: Option<Instant>,
    pub started_at: Option<Instant>,
    pub completed_at: Option<Instant>,
    pub archived_at: Option<Instant>,
    pub created_at: Instant,
    pub updated_at: Instant,
    pub planned_minutes: f64,
    pub block_count: usize,
}

/// A task with its sessions.
#[derive(Serialize)]
pub struct TaskDetail {
    #[serde(flatten)]
    task: Rc<TaskView>,
    blocks: Vec<Session>,
}

/// An ambition, goal, milestone, side quest, or chapter.
#[derive(Serialize)]
pub struct ItemView {
    pub id: i64,
    pub title: String,
    description: Option<String>,
    position: i64,
    archived_at: Option<Instant>,
    created_at: Instant,
    updated_at: Instant,
    path: Vec<ItemRef>,
    pub progress: Option<f64>,
    done_tasks: usize,
    total_tasks: usize,
    planned_minutes: f64,
    /// It can be completed without asking: something is under it and all of that is done.
    eligible: bool,
    open_children: Vec<ItemRef>,
    next_action: Option<Rc<TaskView>>,
    task_count: usize,
    #[serde(flatten)]
    more: More,
}

/// What only some kinds have.
#[derive(Serialize)]
#[serde(untagged)]
enum More {
    Ambition {
        #[serde(flatten)]
        completion: Completion,
        target_on: Option<Day>,
        weight: Option<f64>,
        goal_count: usize,
    },
    Goal {
        #[serde(flatten)]
        completion: Completion,
        ambition_id: Option<i64>,
        success_description: Option<String>,
        due_on: Option<Day>,
        pace: Option<Pace>,
        weight: Option<f64>,
        weight_share: Option<f64>,
        milestone_count: usize,
    },
    Milestone {
        #[serde(flatten)]
        completion: Completion,
        goal_id: Option<i64>,
        due_on: Option<Day>,
        pace: Option<Pace>,
        weight: Option<f64>,
        weight_share: Option<f64>,
        chapter_count: usize,
    },
    SideQuest {
        #[serde(flatten)]
        completion: Completion,
        due_on: Option<Day>,
        pace: Option<Pace>,
        chapter_count: usize,
    },
    Chapter {
        milestone_id: Option<i64>,
        side_quest_id: Option<i64>,
        weight: Option<f64>,
        weight_share: Option<f64>,
        state: ChapterState,
    },
}

#[derive(Serialize)]
struct Completion {
    status: QuestStatus,
    completed_at: Option<Instant>,
    completed_with_open_items: bool,
}

impl Quests<'_> {
    /// A task as every screen shows it, worked out once however many sessions it has.
    pub fn task(&self, task: &Item) -> Rc<TaskView> {
        if let Some(known) = self.shown.borrow().get(&task.key.1) {
            return known.clone();
        }
        let sessions = self.sessions(task.key.1);
        let path = self.path(task);
        let view = Rc::new(TaskView {
            id: task.key.1,
            title: task.title.clone(),
            description: task.description.clone(),
            status: task.task_status(),
            priority: task.priority,
            estimate_minutes: task.estimate_minutes,
            due_on: task.due_on,
            weight: task.weight,
            weight_share: self.weight_share(task),
            position: task.position,
            parent: path.last().cloned(),
            path,
            inbox: task.in_inbox(),
            standalone: task.parent.is_none() && !task.in_inbox(),
            organized_at: task.organized_at,
            started_at: task.started_at,
            completed_at: task.completed_at,
            archived_at: task.archived_at,
            created_at: task.created_at,
            updated_at: task.updated_at,
            planned_minutes: planned(sessions.iter()),
            block_count: sessions.len(),
        });
        self.shown.borrow_mut().insert(task.key.1, view.clone());
        view
    }

    pub fn task_detail(&self, task: &Item) -> TaskDetail {
        let sessions = self.sessions(task.key.1).iter();
        TaskDetail {
            task: self.task(task),
            blocks: sessions
                .map(|row| Session::new(row.clone(), self.now, false))
                .collect(),
        }
    }

    /// Any item but a task, with its computed state.
    pub fn item(&self, item: &Item) -> ItemView {
        let tasks = self.tasks_under(item);
        let open = self.open_children(item.key);
        let count = |kind| {
            self.live(item.key)
                .filter(|child| child.key.0 == kind)
                .count()
        };
        let parent = |kind| item.parent.filter(|key| key.0 == kind).map(|key| key.1);
        let (weight, due_on) = (item.weight, item.due_on);
        let completion = Completion {
            status: match item.status {
                Status::Quest(status) => status,
                _ => QuestStatus::Active,
            },
            completed_at: item.completed_at,
            completed_with_open_items: item.completed() && !open.is_empty(),
        };
        ItemView {
            id: item.key.1,
            title: item.title.clone(),
            description: item.description.clone(),
            position: item.position,
            archived_at: item.archived_at,
            created_at: item.created_at,
            updated_at: item.updated_at,
            path: self.path(item),
            progress: self.progress(item),
            done_tasks: tasks.iter().filter(|task| task.completed()).count(),
            total_tasks: tasks.len(),
            planned_minutes: planned(tasks.iter().flat_map(|task| self.sessions(task.key.1))),
            eligible: open.is_empty() && self.live(item.key).next().is_some(),
            open_children: open.into_iter().map(ItemRef::from).collect(),
            next_action: self.next_action(item).map(|task| self.task(task)),
            task_count: count(Kind::Task),
            more: match item.key.0 {
                Kind::Ambition => More::Ambition {
                    completion,
                    target_on: due_on,
                    weight,
                    goal_count: count(Kind::Goal),
                },
                Kind::Goal => More::Goal {
                    completion,
                    ambition_id: parent(Kind::Ambition),
                    success_description: item.success_description.clone(),
                    due_on,
                    pace: self.pace(item),
                    weight,
                    weight_share: None,
                    milestone_count: count(Kind::Milestone),
                },
                Kind::Milestone => More::Milestone {
                    completion,
                    goal_id: parent(Kind::Goal),
                    due_on,
                    pace: self.pace(item),
                    weight,
                    weight_share: None,
                    chapter_count: count(Kind::Chapter),
                },
                Kind::SideQuest => More::SideQuest {
                    completion,
                    due_on,
                    pace: self.pace(item),
                    chapter_count: count(Kind::Chapter),
                },
                Kind::Chapter | Kind::Task => More::Chapter {
                    milestone_id: parent(Kind::Milestone),
                    side_quest_id: parent(Kind::SideQuest),
                    weight,
                    weight_share: None,
                    state: self.chapter_state(item.key),
                },
            },
        }
    }
}

/// Minutes set aside: every session that was not cancelled and did not go missed. It is what
/// was planned, never actual effort.
fn planned<'s>(sessions: impl Iterator<Item = &'s TimeBlock>) -> f64 {
    let held = sessions.filter(|session| session.holds_time());
    sum(held.map(TimeBlock::minutes))
}

// --- Trees and lists -------------------------------------------------------------------------

#[derive(Serialize)]
struct ChapterTree {
    chapter: ItemView,
    tasks: Vec<Rc<TaskView>>,
}

#[derive(Serialize)]
struct MilestoneTree {
    milestone: ItemView,
    chapters: Vec<ChapterTree>,
    tasks: Vec<Rc<TaskView>>,
}

#[derive(Serialize)]
struct GoalTree {
    goal: ItemView,
    milestones: Vec<MilestoneTree>,
    tasks: Vec<Rc<TaskView>>,
}

#[derive(Serialize)]
struct SideQuestTree {
    side_quest: ItemView,
    chapters: Vec<ChapterTree>,
    tasks: Vec<Rc<TaskView>>,
}

/// An ambition with its goals: each alone, or with its whole tree.
#[derive(Serialize)]
pub struct AmbitionSection<G = ItemView> {
    pub ambition: ItemView,
    pub goals: Vec<G>,
    tasks: Vec<Rc<TaskView>>,
}

#[derive(Serialize)]
struct MainQuests {
    pub ambitions: Vec<AmbitionSection>,
    pub independent_goals: Vec<ItemView>,
}

/// What the map adds to an item: how it counts toward the items above it, nearest first, and,
/// of a goal, how recently it was worked on.
#[derive(Serialize)]
struct MapItem {
    above: Vec<Above>,
    activity: Option<Activity>,
}

#[derive(Serialize)]
struct QuestMap {
    ambitions: Vec<AmbitionSection<GoalTree>>,
    independent_goals: Vec<GoalTree>,
    /// Every goal, milestone, and task in the trees, under "kind-id".
    items: BTreeMap<String, MapItem>,
}

#[derive(Serialize)]
struct SideQuests {
    side_quests: Vec<ItemView>,
    standalone_tasks: Vec<Rc<TaskView>>,
}

#[derive(Serialize)]
struct Inbox {
    count: usize,
    tasks: Vec<Rc<TaskView>>,
    /// Sessions that ended without an answer, on any day: they wait for you too.
    unanswered: usize,
}

impl Quests<'_> {
    fn under(&self, key: Key, kind: Kind, archived: bool) -> impl Iterator<Item = &Item> {
        let items = self.children(key).iter().map(|key| &self.items[key]);
        items.filter(move |item| item.key.0 == kind && (archived || !item.archived()))
    }

    fn tasks(&self, key: Key, archived: bool) -> Vec<Rc<TaskView>> {
        let tasks = self.under(key, Kind::Task, archived);
        tasks.map(|task| self.task(task)).collect()
    }

    fn chapters(&self, key: Key, archived: bool) -> Vec<ChapterTree> {
        self.under(key, Kind::Chapter, archived)
            .map(|chapter| ChapterTree {
                chapter: self.item(chapter),
                tasks: self.tasks(chapter.key, archived),
            })
            .collect()
    }

    fn goal_tree(&self, goal: &Item, archived: bool) -> GoalTree {
        let milestones = self.under(goal.key, Kind::Milestone, archived);
        GoalTree {
            goal: self.item(goal),
            milestones: milestones
                .map(|milestone| MilestoneTree {
                    milestone: self.item(milestone),
                    chapters: self.chapters(milestone.key, archived),
                    tasks: self.tasks(milestone.key, archived),
                })
                .collect(),
            tasks: self.tasks(goal.key, archived),
        }
    }

    fn section<G>(
        &self,
        ambition: &Item,
        archived: bool,
        goal: impl Fn(&Item) -> G,
    ) -> AmbitionSection<G> {
        AmbitionSection {
            ambition: self.item(ambition),
            goals: self
                .under(ambition.key, Kind::Goal, archived)
                .map(goal)
                .collect(),
            tasks: self.tasks(ambition.key, archived),
        }
    }

    fn ambition(&self, ambition: &Item, archived: bool) -> AmbitionSection {
        self.section(ambition, archived, |goal| self.item(goal))
    }

    /// The goals under no ambition.
    pub fn independent(&self, archived: bool) -> impl Iterator<Item = &Item> {
        let goals = self.in_order(Kind::Goal, archived).into_iter();
        goals.filter(|goal| goal.parent.is_none())
    }

    fn main_quests(&self, archived: bool) -> MainQuests {
        let ambitions = self.in_order(Kind::Ambition, archived).into_iter();
        let independent = self.independent(archived);
        MainQuests {
            ambitions: ambitions
                .map(|item| self.ambition(item, archived))
                .collect(),
            independent_goals: independent.map(|goal| self.item(goal)).collect(),
        }
    }

    /// Every ambition's whole tree, then the goals under none, without archived items.
    fn map(&self) -> QuestMap {
        let tree = |goal: &Item| self.goal_tree(goal, false);
        let ambitions = self.in_order(Kind::Ambition, false);
        let mut items = BTreeMap::new();
        let mut next: Vec<Key> = ambitions.iter().map(|item| item.key).collect();
        next.extend(self.independent(false).map(|goal| goal.key));
        while let Some(key) = next.pop() {
            next.extend(self.live(key).map(|child| child.key));
            let item = &self.items[&key];
            if matches!(key.0, Kind::Ambition | Kind::Chapter) {
                continue;
            }
            let more = MapItem {
                above: self.above(item),
                activity: (key.0 == Kind::Goal).then(|| self.activity(item)),
            };
            items.insert(format!("{}-{}", key.0, key.1), more);
        }
        QuestMap {
            ambitions: ambitions
                .into_iter()
                .map(|ambition| self.section(ambition, false, tree))
                .collect(),
            independent_goals: self.independent(false).map(tree).collect(),
            items,
        }
    }

    fn side_quests(&self, archived: bool) -> SideQuests {
        let side_quests = self.in_order(Kind::SideQuest, archived).into_iter();
        let tasks = self.in_order(Kind::Task, archived).into_iter();
        let standalone = tasks.filter(|task| task.parent.is_none() && !task.in_inbox());
        SideQuests {
            side_quests: side_quests.map(|item| self.item(item)).collect(),
            standalone_tasks: standalone.map(|task| self.task(task)).collect(),
        }
    }

    /// What you added and have not put anywhere yet, newest first.
    fn inbox(&self) -> Inbox {
        let tasks = self.of_kind(Kind::Task);
        let mut tasks: Vec<_> = tasks
            .filter(|task| task.in_inbox() && !task.archived())
            .collect();
        tasks.sort_by_key(|task| std::cmp::Reverse((task.created_at, task.key)));
        Inbox {
            count: tasks.len(),
            tasks: tasks.into_iter().map(|task| self.task(task)).collect(),
            unanswered: self.unconfirmed().len(),
        }
    }
}

// --- Today and Plan --------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Scheduled {
    pub block: Session,
    pub task: Rc<TaskView>,
}

#[derive(Serialize)]
pub struct Today {
    pub date: Day,
    pub blocks: Vec<Scheduled>,
    pub unconfirmed: Vec<Scheduled>,
    due_today: Vec<Rc<TaskView>>,
    up_next: Vec<Rc<TaskView>>,
}

names! {
    /// Why an open task with nothing planned next needs a new time.
    RescheduleReason { Unconfirmed = "unconfirmed", Missed = "missed", Overdue = "overdue" }
}

#[derive(Serialize)]
struct Reschedule {
    task: Rc<TaskView>,
    reason: RescheduleReason,
    /// The last session to end, unconfirmed or missed; none when only the due date passed.
    block: Option<Session>,
}

/// One day's sessions in minutes, by the day each starts on.
#[derive(Serialize)]
struct PlanDay {
    date: Day,
    planned_minutes: f64,
    done_minutes: f64,
}

#[derive(Serialize)]
struct Plan {
    start: Instant,
    end: Instant,
    blocks: Vec<Scheduled>,
    /// Next actions with no session ahead.
    not_scheduled: Vec<Rc<TaskView>>,
    unscheduled: Vec<Rc<TaskView>>,
    to_reschedule: Vec<Reschedule>,
    unconfirmed: Vec<Scheduled>,
    due: Vec<Rc<TaskView>>,
    days: Vec<PlanDay>,
}

impl Quests<'_> {
    pub fn scheduled(&self, row: &TimeBlock, overlaps: bool) -> Scheduled {
        Scheduled {
            block: Session::new(row.clone(), self.now, overlaps),
            task: self.task(&self.items[&Key(Kind::Task, row.task_id)]),
        }
    }

    /// The sessions `wanted` picks, oldest first.
    fn pick(&self, wanted: impl Fn(&TimeBlock) -> bool) -> Vec<&TimeBlock> {
        let mut rows: Vec<_> = self.all_sessions().filter(|row| wanted(row)).collect();
        rows.sort_by_key(|row| (row.start_at, row.id));
        rows
    }

    /// Every session still waiting for an answer, on any day, oldest first.
    pub fn unconfirmed(&self) -> Vec<Scheduled> {
        let archived = |task: i64| self.items[&Key(Kind::Task, task)].archived();
        self.pick(|row| row.is_unconfirmed(self.now) && !archived(row.task_id))
            .into_iter()
            .map(|row| self.scheduled(row, false))
            .collect()
    }

    /// Tasks by due date, then place.
    fn by_due(&self, wanted: impl Fn(&Item, Day) -> bool) -> Vec<Rc<TaskView>> {
        let tasks = self.of_kind(Kind::Task);
        let mut tasks: Vec<_> = tasks
            .filter(|task| task.due_on.is_some_and(|due| wanted(task, due)))
            .collect();
        tasks.sort_by_key(|task| (task.due_on, task.position, task.key));
        tasks.into_iter().map(|task| self.task(task)).collect()
    }

    /// The day's sessions that were not called off, every one waiting for an answer, what is due
    /// by the day, and the next action of each active goal and side quest.
    pub fn today(&self, day: Day) -> Today {
        let (start, end) = self.store.span(day, day);
        let blocks = self.pick(|row| {
            row.status != BlockStatus::Cancelled && row.start_at < end && row.end_at > start
        });
        let next = self.next_actions().into_iter();
        let next = next.filter(|task| !blocks.iter().any(|row| row.task_id == task.key.1));
        Today {
            date: day,
            unconfirmed: self.unconfirmed(),
            due_today: self.by_due(|task, due| due <= day && !task.completed() && !task.archived()),
            up_next: next.map(|task| self.task(task)).collect(),
            blocks: blocks
                .into_iter()
                .map(|row| self.scheduled(row, false))
                .collect(),
        }
    }

    /// An organized, open task that is not archived, with everything above it active.
    fn can_plan(&self, task: &Item) -> bool {
        task.organized_at.is_some()
            && !task.archived()
            && !task.completed()
            && self.ancestors(task).all(|above| {
                let active = [Status::Quest(QuestStatus::Active), Status::FromTasks];
                !above.archived() && active.contains(&above.status)
            })
    }

    fn has_session_ahead(&self, task: &Item) -> bool {
        let mut sessions = self.sessions(task.key.1).iter();
        sessions.any(|session| session.is_ahead(self.now))
    }

    /// Why an open task with nothing ahead needs a new time: its last session to end (called
    /// off and done ones aside) waits for an answer or was missed, or its due date has passed.
    fn needs_new_time(&self, task: &Item) -> Option<(RescheduleReason, Option<&TimeBlock>)> {
        let ended = self.sessions(task.key.1).iter();
        let last = ended
            .filter(|row| row.status != BlockStatus::Cancelled && row.end_at <= self.now)
            .max_by_key(|row| (row.end_at, row.id));
        match last.map(|row| row.status) {
            Some(BlockStatus::Scheduled) => Some((RescheduleReason::Unconfirmed, last)),
            Some(BlockStatus::Missed) => Some((RescheduleReason::Missed, last)),
            _ => {
                let overdue = task.due_on.is_some_and(|due| due < self.store.today());
                overdue.then_some((RescheduleReason::Overdue, None))
            }
        }
    }

    /// The sessions touching `start` to `end`, and what is still without a time (which does not
    /// depend on that window).
    fn plan(&self, start: Instant, end: Instant) -> Plan {
        let rows = self.pick(|row| row.start_at < end && row.end_at > start);
        let crossing = overlapping(&rows);
        let (mut unscheduled, mut to_reschedule) = (Vec::new(), Vec::new());
        for task in self.of_kind(Kind::Task) {
            if !self.can_plan(task) || self.has_session_ahead(task) {
                continue;
            }
            match self.needs_new_time(task) {
                Some((reason, last)) => to_reschedule.push((task, reason, last)),
                None => unscheduled.push(task),
            }
        }
        unscheduled.sort_by_key(|task| {
            let waiting = task.task_status() != TaskStatus::InProgress;
            (waiting, urgency(task), task.created_at, task.key)
        });
        to_reschedule
            .sort_by_key(|(task, _, last)| (last.is_none(), last.map(|row| row.end_at), task.key));
        let first = self.store.day_of(start);
        let last = self.store.day_of(Instant(end.0 - 1));
        let next = self.next_actions().into_iter();
        Plan {
            start,
            end,
            days: self.plan_days(&rows, first, last),
            blocks: rows
                .iter()
                .map(|row| self.scheduled(row, crossing.contains(&row.id)))
                .collect(),
            not_scheduled: next
                .filter(|task| !self.has_session_ahead(task))
                .map(|task| self.task(task))
                .collect(),
            unscheduled: unscheduled
                .into_iter()
                .map(|task| self.task(task))
                .collect(),
            to_reschedule: to_reschedule
                .into_iter()
                .map(|(task, reason, last)| Reschedule {
                    task: self.task(task),
                    reason,
                    block: last.map(|row| Session::new(row.clone(), self.now, false)),
                })
                .collect(),
            unconfirmed: self.unconfirmed(),
            due: self.by_due(|task, due| first <= due && due <= last && self.can_plan(task)),
        }
    }

    fn plan_days(&self, rows: &[&TimeBlock], first: Day, last: Day) -> Vec<PlanDay> {
        let mut minutes: BTreeMap<Day, (f64, f64)> = BTreeMap::new();
        for row in rows.iter().filter(|row| row.holds_time()) {
            let (planned, done) = minutes.entry(self.store.day_of(row.start_at)).or_default();
            *planned += row.minutes();
            if row.status == BlockStatus::Completed {
                *done += row.minutes();
            }
        }
        first
            .to(last)
            .map(|date| {
                let (planned_minutes, done_minutes) = minutes.remove(&date).unwrap_or_default();
                PlanDay {
                    date,
                    planned_minutes,
                    done_minutes,
                }
            })
            .collect()
    }
}
