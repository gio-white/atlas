//! Quests: ambitions, goals, milestones, side quests, chapters, and tasks, with their sessions.
//! docs/domain/quests.md

mod item;
mod outline;
mod pinned;
mod sessions;
mod supports;
mod tree;

use std::collections::HashMap;

pub use item::{Item, ItemRef, Key, Kind, Status};
pub use outline::{ItemView, Today};
pub use pinned::PinnedGoals;
pub use sessions::{Kept, Session, schedule, sessions_on};
pub use tree::Quests;

use crate::app::{Route, delete, get, patch, post, put};
use crate::base::*;
use crate::db::*;

pub fn routes() -> Vec<Route> {
    let mut routes = Vec::new();
    for kind in Kind::ALL.iter().filter(|kind| **kind != Kind::Task) {
        routes.extend(item_routes(*kind));
    }
    routes.extend(task_routes());
    routes.extend(outline::routes());
    routes.extend(pinned::routes());
    routes.extend(sessions::routes());
    routes.extend(supports::routes());
    routes
}

/// Where the API keeps items of a kind.
fn place(kind: Kind) -> &'static str {
    match kind {
        Kind::Ambition => "/ambitions",
        Kind::Goal => "/goals",
        Kind::Milestone => "/milestones",
        Kind::SideQuest => "/side-quests",
        Kind::Chapter => "/chapters",
        Kind::Task => "/tasks",
    }
}

/// The routes ambitions, goals, milestones, side quests, and chapters share.
fn item_routes(kind: Kind) -> Vec<Route> {
    let all = place(kind);
    let one = format!("{all}/{{id}}");
    let mut routes = vec![
        post(all, move |store, ask| {
            let change = ask.body(|body| Change::read(body, kind, true))?;
            let key = add(store, kind, change)?;
            created(shown(store, key)?)
        }),
        get(&one, move |store, ask| {
            json(shown(store, Key(kind, ask.id()?))?)
        }),
        patch(&one, move |store, ask| {
            let change = ask.body(|body| Change::read(body, kind, false))?;
            let mut item = find(store, Key(kind, ask.id()?))?;
            let archive = change.archived;
            change.apply(store, &mut item)?;
            if let Some(archive) = archive {
                set_archived(&mut item, archive, store.now());
            }
            item.updated_at = store.now();
            item.save(store)?;
            json(shown(store, item.key)?)
        }),
        delete(&one, move |store, ask| {
            let quests = Quests::load(store)?;
            let key = quests.need(Key(kind, ask.id()?))?.key;
            let under = quests.children(key).len();
            if under > 0 {
                return Err(Error::Conflict(format!(
                    "{key} still has {under} item(s) under it; \
                     archive it instead or remove them first"
                )));
            }
            remove(store, key, None)?;
            empty()
        }),
    ];
    if matches!(kind, Kind::Ambition | Kind::Goal | Kind::SideQuest) {
        routes.push(get(all, move |store, ask| {
            let archived = ask.flag("include_archived")?;
            let ambition: Option<i64> = match kind {
                Kind::Goal => ask.query("ambition_id")?,
                _ => None,
            };
            let under = ambition.map(|id| Key(Kind::Ambition, id));
            let quests = Quests::load(store)?;
            let items = quests.in_order(kind, archived).into_iter();
            let items = items.filter(|item| under.is_none() || item.parent == under);
            json(items.map(|item| quests.item(item)).collect::<Vec<_>>())
        }));
    }
    if kind != Kind::Chapter {
        routes.push(post(&format!("{one}/complete"), move |store, ask| {
            let forced = !ask.body.is_empty()
                && ask.value()? != Value::Null
                && ask.body(|body| body.or("override", false))?;
            let mut item = check_can_complete(store, Key(kind, ask.id()?), forced)?;
            if !item.completed() {
                item.status = Status::Quest(QuestStatus::Completed);
                item.completed_at = Some(store.now());
                item.updated_at = store.now();
                item.save(store)?;
            }
            json(shown(store, item.key)?)
        }));
        routes.push(post(&format!("{one}/reopen"), move |store, ask| {
            let mut item = find(store, Key(kind, ask.id()?))?;
            check_not_archived(&item)?;
            if item.completed() {
                item.status = Status::Quest(QuestStatus::Active);
                item.completed_at = None;
                item.updated_at = store.now();
                item.save(store)?;
            }
            json(shown(store, item.key)?)
        }));
    }
    if kind.weighs_tasks() {
        routes.push(put(&format!("{one}/task-weights"), move |store, ask| {
            let weights = ask.body(|body| {
                let sent = body.sent::<Weights>("weights")?;
                sent.ok_or_else(|| Issue::new("missing", "Field required").inside("weights"))
            })?;
            let key = Key(kind, ask.id()?);
            let tasks = set_weights(store, key, weights.map(|weights| weights.0))?;
            let quests = Quests::load(store)?;
            let tasks = tasks.iter().map(|task| quests.task(&quests.items[task]));
            json(serde_json::json!({ "tasks": tasks.collect::<Vec<_>>() }))
        }));
    }
    routes
}

fn task_routes() -> Vec<Route> {
    vec![
        get("/tasks", |store, ask| {
            let parent = parent_asked(ask.query("parent_kind")?, ask.query("parent_id")?);
            let status: Option<TaskStatus> = ask.query("status")?;
            let inbox: Option<bool> = ask.query("inbox")?;
            let standalone: Option<bool> = ask.query("standalone")?;
            let due_on: Option<Day> = ask.query("due_on")?;
            let archived = ask.flag("include_archived")?;
            let parent = parent?;
            let quests = Quests::load(store)?;
            let tasks = quests.in_order(Kind::Task, archived).into_iter();
            let tasks = tasks.filter(|task| {
                let alone = task.parent.is_none() && !task.in_inbox();
                (parent.is_none() || task.parent == parent)
                    && status.is_none_or(|status| task.task_status() == status)
                    && inbox.is_none_or(|inbox| task.in_inbox() == inbox)
                    && standalone.is_none_or(|standalone| alone == standalone)
                    && (due_on.is_none() || task.due_on == due_on)
            });
            json(tasks.map(|task| quests.task(task)).collect::<Vec<_>>())
        }),
        post("/tasks", |store, ask| {
            let new = ask.body(|body| {
                Ok(NewTask {
                    title: body.need("title")?,
                    description: body.get("description")?,
                    parent_kind: body.get("parent_kind")?,
                    parent_id: body.get("parent_id")?,
                    standalone: body.or("standalone", false)?,
                    priority: body.or("priority", TaskPriority::Normal)?,
                    estimate_minutes: positive(body, "estimate_minutes")?.flatten(),
                    due_on: body.get("due_on")?,
                    weight: percentage(body)?.flatten(),
                    position: body.get("position")?,
                })
            })?;
            let key = add_task(store, new)?;
            created(task_shown(store, key)?)
        }),
        get("/tasks/{id}", |store, ask| {
            json(task_shown(store, Key(Kind::Task, ask.id()?))?)
        }),
        patch("/tasks/{id}", |store, ask| {
            let change = ask.body(|body| {
                Ok(TaskChange {
                    title: body.sent("title")?,
                    description: body.sent("description")?,
                    status: body.get("status")?,
                    priority: body.get("priority")?,
                    estimate_minutes: positive(body, "estimate_minutes")?,
                    due_on: body.sent("due_on")?,
                    weight: percentage(body)?,
                    position: body.get("position")?,
                    archived: body.get("archived")?,
                })
            })?;
            let key = Key(Kind::Task, ask.id()?);
            change_task(store, key.1, change)?;
            json(task_shown(store, key)?)
        }),
        delete("/tasks/{id}", |store, ask| {
            let task = find_task(store, ask.id()?)?;
            if !task.in_inbox() {
                return Err(Error::conflict(
                    "only an Inbox task can be deleted; archive it instead",
                ));
            }
            if has_sessions(store, &task)? {
                return Err(Error::conflict(
                    "this task has time blocks; archive it instead",
                ));
            }
            remove(store, task.key, None)?;
            empty()
        }),
        post("/tasks/{id}/organize", |store, ask| {
            let (kind, id, standalone) = ask.body(|body| {
                Ok((
                    body.get::<Parent>("parent_kind")?,
                    body.get::<i64>("parent_id")?,
                    body.or("standalone", false)?,
                ))
            })?;
            let mut task = find_task(store, ask.id()?)?;
            if standalone == (kind.is_some() || id.is_some()) {
                return Err(Error::invalid(
                    "give either parent_kind and parent_id, or standalone",
                ));
            }
            task.parent = parent_asked(kind, id)?;
            check_parent(store, &task)?;
            task.organized_at = task.organized_at.or(Some(store.now()));
            task.position = next_position(store, &task)?;
            task.updated_at = store.now();
            task.save(store)?;
            json(task_shown(store, task.key)?)
        }),
        // Turns an Inbox task into something larger, which takes over its habits and notes.
        post("/tasks/{id}/promote", |store, ask| {
            let (kind, parent_kind, parent_id) = ask.body(|body| {
                Ok((
                    body.need("kind")?,
                    body.get("parent_kind")?,
                    body.get("parent_id")?,
                ))
            })?;
            let task = find_task(store, ask.id()?)?;
            let new = promote(store, task, kind, parent_kind, parent_id)?;
            created(ItemRef::from(&new))
        }),
    ]
}

fn find(store: &Store<'_>, key: Key) -> Result<Item> {
    Item::find(store, key)?.ok_or_else(|| key.missing())
}

pub fn find_task(store: &Store<'_>, id: i64) -> Result<Item> {
    find(store, Key(Kind::Task, id))
}

fn shown(store: &Store<'_>, key: Key) -> Result<ItemView> {
    let quests = Quests::load(store)?;
    Ok(quests.item(quests.need(key)?))
}

fn task_shown(store: &Store<'_>, key: Key) -> Result<outline::TaskDetail> {
    let quests = Quests::load(store)?;
    Ok(quests.task_detail(quests.need(key)?))
}

// --- Reading a change ------------------------------------------------------------------------

/// A kind another item can be under: any but a task.
#[derive(Clone, Copy, Debug)]
pub struct Parent(pub Kind);

impl Field for Parent {
    fn read(value: &Value) -> Result<Self, Issue> {
        match Kind::read(value)? {
            Kind::Task => Err(Issue::new(
                "enum",
                "Input should be a kind that holds tasks",
            )),
            kind => Ok(Self(kind)),
        }
    }
}

/// The parent named by its kind and id, which go together.
fn parent_asked(kind: Option<Parent>, id: Option<i64>) -> Result<Option<Key>> {
    match (kind, id) {
        (Some(Parent(kind)), Some(id)) => Ok(Some(Key(kind, id))),
        (None, None) => Ok(None),
        _ => Err(Error::invalid("parent_kind and parent_id go together")),
    }
}

fn positive<T: Field + PartialOrd + Default>(
    body: &mut Fields,
    name: &str,
) -> Result<Option<Option<T>>, Issue> {
    let sent = body.sent::<T>(name)?;
    match &sent {
        Some(Some(number)) if *number <= T::default() => {
            Err(Issue::new("greater_than", "Input should be greater than 0").inside(name))
        }
        _ => Ok(sent),
    }
}

/// A task's weight, 0 to 100.
fn percentage(body: &mut Fields) -> Result<Option<Option<f64>>, Issue> {
    let sent = body.sent::<f64>("weight")?;
    match sent {
        Some(Some(weight)) if !(0.0..=100.0).contains(&weight) => {
            Err(Issue::new("out_of_range", "Input should be from 0 to 100").inside("weight"))
        }
        _ => Ok(sent),
    }
}

/// Every task's weight by its id.
struct Weights(HashMap<i64, f64>);

impl Field for Weights {
    fn read(value: &Value) -> Result<Self, Issue> {
        let Value::Object(map) = value else {
            return Err(Issue::new(
                "dict_type",
                "Input should be a valid dictionary",
            ));
        };
        let read = |(id, weight): (&String, &Value)| {
            let key = i64::read(&Value::String(id.clone()));
            let pair = key.and_then(|key| Ok((key, f64::read(weight)?)));
            pair.map_err(|issue| issue.inside(id.clone()))
        };
        Ok(Self(map.iter().map(read).collect::<Result<_, _>>()?))
    }
}

/// What a request sets on an item that is not a task. `Some(None)` empties a field.
#[derive(Default)]
pub struct Change {
    pub title: Option<Option<String>>,
    pub description: Option<Option<String>>,
    pub success_description: Option<Option<String>>,
    pub due_on: Option<Option<Day>>,
    pub weight: Option<Option<f64>>,
    pub position: Option<i64>,
    pub archived: Option<bool>,
    /// The parents named, when a parent was sent at all.
    pub parents: Option<Vec<Key>>,
}

impl Change {
    fn read(body: &mut Fields, kind: Kind, new: bool) -> Result<Self, Issue> {
        let mut change = Self {
            title: match new {
                true => Some(Some(body.need("title")?)),
                false => body.sent("title")?,
            },
            description: body.sent("description")?,
            position: body.get("position")?,
            ..Self::default()
        };
        if kind == Kind::Goal {
            change.success_description = body.sent("success_description")?;
        }
        if kind != Kind::Chapter {
            change.due_on = body.sent(kind.due_column())?;
        }
        if kind != Kind::SideQuest {
            change.weight = positive(body, "weight")?;
        }
        if !new {
            change.archived = body.get("archived")?;
        }
        for parent in kind.parents() {
            let sent = match new && kind == Kind::Milestone {
                true => Some(Some(body.need(parent.column())?)),
                false => body.sent(parent.column())?,
            };
            if let Some(id) = sent {
                let named = change.parents.get_or_insert_default();
                named.extend(id.map(|id| Key(*parent, id)));
            }
        }
        Ok(change)
    }

    /// Puts everything but `archived` on the item.
    fn apply(self, store: &Store<'_>, item: &mut Item) -> Result<()> {
        if let Some(title) = self.title {
            item.title = needed_title(title)?;
        }
        if let Some(parents) = self.parents {
            if parents.len() > 1 {
                return Err(Error::Invalid(format!(
                    "a {} belongs to one parent, not two",
                    item.key.0.label()
                )));
            }
            item.parent = parents.first().copied();
            check_parent(store, item)?;
        }
        item.description = self.description.unwrap_or(item.description.take());
        item.success_description = self
            .success_description
            .unwrap_or(item.success_description.take());
        item.due_on = self.due_on.unwrap_or(item.due_on);
        item.weight = self.weight.unwrap_or(item.weight);
        item.position = self.position.unwrap_or(item.position);
        Ok(())
    }
}

fn needed_title(title: Option<String>) -> Result<String> {
    clean(title.as_deref()).ok_or_else(|| Error::invalid("a title is required"))
}

// --- Rules -----------------------------------------------------------------------------------

/// Whether the item may be where it is put.
fn check_parent(store: &Store<'_>, item: &Item) -> Result<()> {
    let kind = item.key.0;
    let Some(key) = item.parent else {
        return match kind.needs_parent() {
            true => Err(Error::Invalid(format!("a {} needs a parent", kind.label()))),
            false => Ok(()),
        };
    };
    let parent =
        Item::find(store, key)?.ok_or_else(|| Error::Invalid(format!("{key} does not exist")))?;
    check_not_archived(&parent)
}

fn check_not_archived(item: &Item) -> Result<()> {
    match item.archived() {
        true => Err(Error::Invalid(format!("{} is archived", item.key))),
        false => Ok(()),
    }
}

/// The place after the last item of its kind under the same parent. The Inbox and standalone
/// tasks are two lists.
fn next_position(store: &Store<'_>, item: &Item) -> Result<i64> {
    let beside = Item::all(store, item.key.0)?.into_iter().filter(|other| {
        other.key != item.key && other.parent == item.parent && other.in_inbox() == item.in_inbox()
    });
    Ok(beside.map(|other| other.position).max().unwrap_or(-1) + 1)
}

/// Adds anything but a task.
pub fn add(store: &Store<'_>, kind: Kind, change: Change) -> Result<Key> {
    let mut item = Item::new(kind, String::new(), store.now());
    let placed = change.position.is_some();
    let named = Change {
        parents: Some(change.parents.unwrap_or_default()),
        title: Some(change.title.flatten()),
        ..change
    };
    named.apply(store, &mut item)?;
    if !placed {
        item.position = next_position(store, &item)?;
    }
    item.save(store)?;
    Ok(item.key)
}

fn set_archived(item: &mut Item, archive: bool, now: Instant) {
    let status = match (archive, item.completed_at) {
        (true, _) => QuestStatus::Archived,
        (false, Some(_)) => QuestStatus::Completed,
        (false, None) => QuestStatus::Active,
    };
    item.archived_at = archive.then(|| item.archived_at.unwrap_or(now));
    if item.key.0 != Kind::Chapter {
        item.status = Status::Quest(status);
    }
}

/// An item can be completed once everything under it is done. Completing it earlier, or with
/// nothing under it, has to be asked for.
fn check_can_complete(store: &Store<'_>, key: Key, forced: bool) -> Result<Item> {
    let quests = Quests::load(store)?;
    let item = quests.need(key)?;
    check_not_archived(item)?;
    let open = quests.open_children(key);
    if !forced && !item.completed() {
        if !open.is_empty() {
            let names = open.iter().map(|child| {
                let kind = child.key.0.label();
                format!("{kind} {}", quoted(&child.title))
            });
            return Err(Error::Conflict(format!(
                "not everything is done yet ({}); pass override to complete",
                names.collect::<Vec<_>>().join(", ")
            )));
        }
        if quests.live(key).next().is_none() {
            return Err(Error::conflict(
                "nothing has been added yet; pass override to complete",
            ));
        }
    }
    Ok(item.clone())
}

/// Deletes an item. What pointed at it moves to `heir`; without one, habit links go and notes
/// stay as unlinked ones. A challenge that counts the sessions under it keeps it.
fn remove(store: &Store<'_>, key: Key, heir: Option<Key>) -> Result<()> {
    let Key(kind, id) = key;
    let column = kind.column();
    let counted: Option<ChallengeTotal> = store.first(&format!("WHERE {column} = ?"), [id])?;
    if counted.is_some() {
        return Err(Error::Conflict(format!(
            "a challenge counts the sessions under this {}; \
             remove it from the challenge or archive it instead",
            kind.label()
        )));
    }
    match heir {
        Some(Key(to, new)) => {
            for table in ["habit_support", "note"] {
                let to = to.column();
                let sql =
                    format!("UPDATE {table} SET {column} = NULL, {to} = ? WHERE {column} = ?");
                store.run(&sql, [new, id])?;
            }
        }
        None => {
            store.run(
                &format!("DELETE FROM habit_support WHERE {column} = ?"),
                [id],
            )?;
            let sql = format!("UPDATE note SET {column} = NULL WHERE {column} = ?");
            store.run(&sql, [id])?;
        }
    }
    store.run(&format!("DELETE FROM {kind} WHERE id = ?"), [id])?;
    Ok(())
}

// --- Tasks -----------------------------------------------------------------------------------

/// A task to add. With no parent, and not standalone, it lands in the Inbox.
#[derive(Default)]
pub struct NewTask {
    pub title: String,
    pub description: Option<String>,
    pub parent_kind: Option<Parent>,
    pub parent_id: Option<i64>,
    pub standalone: bool,
    pub priority: TaskPriority,
    pub estimate_minutes: Option<i64>,
    pub due_on: Option<Day>,
    pub weight: Option<f64>,
    pub position: Option<i64>,
}

pub fn add_task(store: &Store<'_>, new: NewTask) -> Result<Key> {
    let parent = parent_asked(new.parent_kind, new.parent_id)?;
    if parent.is_some() && new.standalone {
        return Err(Error::invalid("a task with a parent is not standalone"));
    }
    let mut task = Item::new(Kind::Task, needed_title(Some(new.title))?, store.now());
    task.parent = parent;
    check_parent(store, &task)?;
    task.description = new.description;
    task.priority = new.priority;
    task.estimate_minutes = new.estimate_minutes;
    task.due_on = new.due_on;
    task.weight = new.weight;
    task.organized_at = (parent.is_some() || new.standalone).then(|| store.now());
    task.position = match new.position {
        Some(position) => position,
        None => next_position(store, &task)?,
    };
    task.save(store)?;
    Ok(task.key)
}

#[derive(Default)]
pub struct TaskChange {
    pub title: Option<Option<String>>,
    pub description: Option<Option<String>>,
    pub status: Option<TaskStatus>,
    pub priority: Option<TaskPriority>,
    pub estimate_minutes: Option<Option<i64>>,
    pub due_on: Option<Option<Day>>,
    pub weight: Option<Option<f64>>,
    pub position: Option<i64>,
    pub archived: Option<bool>,
}

pub fn change_task(store: &Store<'_>, id: i64, change: TaskChange) -> Result<()> {
    let mut task = find_task(store, id)?;
    if let Some(title) = change.title {
        task.title = needed_title(title)?;
    }
    task.description = change.description.unwrap_or(task.description.take());
    task.priority = change.priority.unwrap_or(task.priority);
    task.estimate_minutes = change.estimate_minutes.unwrap_or(task.estimate_minutes);
    task.due_on = change.due_on.unwrap_or(task.due_on);
    task.weight = change.weight.unwrap_or(task.weight);
    task.position = change.position.unwrap_or(task.position);
    if let Some(status) = change.status {
        move_task(&mut task, status, store.now());
    }
    if let Some(archive) = change.archived {
        task.archived_at = archive.then(|| store.now());
    }
    task.updated_at = store.now();
    task.save(store)?;
    if change.status == Some(TaskStatus::Completed) || change.archived == Some(true) {
        sessions::call_off_ahead(store, id)?;
    }
    Ok(())
}

/// Moves a task to a status; any can follow any. When it first started is never cleared, and
/// when it was completed is kept only while it is.
fn move_task(task: &mut Item, status: TaskStatus, now: Instant) {
    if status != TaskStatus::Todo {
        task.started_at = task.started_at.or(Some(now));
    }
    let completed = status == TaskStatus::Completed;
    task.completed_at = completed.then(|| task.completed_at.unwrap_or(now));
    task.status = Status::Task(status);
}

fn has_sessions(store: &Store<'_>, task: &Item) -> Result<bool> {
    let found: Option<TimeBlock> = store.first("WHERE task_id = ?", [task.key.1])?;
    Ok(found.is_some())
}

/// How far a set of weights may be from 100, for rounding to one decimal.
const WEIGHT_SUM_SLACK: f64 = 0.5;

/// Sets the weight of every task in a milestone or side quest at once, or clears them all (an
/// even split). Gives the tasks in tree order.
fn set_weights(
    store: &Store<'_>,
    key: Key,
    weights: Option<HashMap<i64, f64>>,
) -> Result<Vec<Key>> {
    let quests = Quests::load(store)?;
    let tasks = quests.tasks_under(quests.need(key)?);
    if let Some(weights) = &weights {
        let all = tasks.iter().all(|task| weights.contains_key(&task.key.1));
        if !all || weights.len() != tasks.len() {
            return Err(Error::invalid(
                "give a weight for every task in it, and only those",
            ));
        }
        if weights
            .values()
            .any(|weight| !(0.0..=100.0).contains(weight))
        {
            return Err(Error::invalid(
                "a task's weight is a percentage from 0 to 100",
            ));
        }
        if (sum(weights.values().copied()) - 100.0).abs() > WEIGHT_SUM_SLACK {
            return Err(Error::invalid("the weights must add up to 100%"));
        }
    }
    for task in &tasks {
        let weight = weights.as_ref().map(|weights| weights[&task.key.1]);
        store.run(
            "UPDATE task SET weight = ?, updated_at = ? WHERE id = ?",
            rusqlite::params![weight, store.now(), task.key.1],
        )?;
    }
    Ok(tasks.iter().map(|task| task.key).collect())
}

fn promote(
    store: &Store<'_>,
    task: Item,
    kind: Kind,
    parent_kind: Option<Parent>,
    parent_id: Option<i64>,
) -> Result<Item> {
    if !task.in_inbox() {
        return Err(Error::invalid(
            "only an Inbox task can be turned into something else",
        ));
    }
    if has_sessions(store, &task)? {
        return Err(Error::invalid(
            "this task already has time blocks, so it cannot become something else; \
             organize it instead",
        ));
    }
    let named = parent_kind.map(|parent| parent.0);
    let fits = named.is_none_or(|named| kind.parents().contains(&named));
    let words = match kind {
        Kind::Task => "a task is already a task; organize it instead",
        Kind::Ambition | Kind::SideQuest if named.is_some() || parent_id.is_some() => {
            return Err(Error::Invalid(format!("a {} has no parent", kind.label())));
        }
        Kind::Goal if !fits => "a goal can only belong to an ambition",
        Kind::Milestone if !fits || parent_id.is_none() => "a milestone needs a goal (parent_id)",
        Kind::Chapter if !fits || named.is_none() || parent_id.is_none() => {
            "a chapter needs a milestone or side quest (parent_kind, parent_id)"
        }
        _ => "",
    };
    if !words.is_empty() {
        return Err(Error::invalid(words));
    }
    let parent = parent_id.map(|id| Key(named.unwrap_or(kind.parents()[0]), id));
    let change = Change {
        title: Some(Some(task.title)),
        description: Some(task.description),
        parents: Some(parent.into_iter().collect()),
        ..Change::default()
    };
    let new = add(store, kind, change)?;
    remove(store, task.key, Some(new))?;
    find(store, new)
}
