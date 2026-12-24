//! One quest item, whatever its kind. Each kind has its own table, but they hold the same facts,
//! so everything above the database works with one type. docs/domain/quests.md

use rusqlite::ToSql;
use serde::Serialize;

use crate::base::*;
use crate::db::*;

names! {
    /// Ordered from the top of the tree down.
    Kind {
        Ambition = "ambition", Goal = "goal", Milestone = "milestone",
        SideQuest = "side_quest", Chapter = "chapter", Task = "task",
    }
}

impl Kind {
    /// Its name inside a sentence: "side quest".
    pub fn label(self) -> String {
        spaced(self.word())
    }

    /// The column that points at an item of this kind.
    pub fn column(self) -> &'static str {
        match self {
            Self::Ambition => "ambition_id",
            Self::Goal => "goal_id",
            Self::Milestone => "milestone_id",
            Self::SideQuest => "side_quest_id",
            Self::Chapter => "chapter_id",
            Self::Task => "task_id",
        }
    }

    /// What an item of this kind can belong to.
    pub fn parents(self) -> &'static [Self] {
        match self {
            Self::Ambition | Self::SideQuest => &[],
            Self::Goal => &[Self::Ambition],
            Self::Milestone => &[Self::Goal],
            Self::Chapter => &[Self::Milestone, Self::SideQuest],
            Self::Task => &[
                Self::Ambition,
                Self::Goal,
                Self::Milestone,
                Self::Chapter,
                Self::SideQuest,
            ],
        }
    }

    pub fn needs_parent(self) -> bool {
        matches!(self, Self::Milestone | Self::Chapter)
    }

    /// Whether its tasks carry percentage weights. A chapter is a group of tasks inside one of
    /// these: its tasks count straight toward the milestone or side quest.
    pub fn weighs_tasks(self) -> bool {
        matches!(self, Self::Milestone | Self::SideQuest)
    }

    fn columns(self) -> &'static [&'static str] {
        match self {
            Self::Ambition => Ambition::COLUMNS,
            Self::Goal => Goal::COLUMNS,
            Self::Milestone => Milestone::COLUMNS,
            Self::SideQuest => SideQuest::COLUMNS,
            Self::Chapter => Chapter::COLUMNS,
            Self::Task => Task::COLUMNS,
        }
    }

    /// An ambition has a day to aim for, the others a day they are due.
    pub fn due_column(self) -> &'static str {
        match self {
            Self::Ambition => "target_on",
            _ => "due_on",
        }
    }
}

/// Which item: its kind and its id within that kind.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Key(pub Kind, pub i64);

impl Key {
    pub fn missing(self) -> Error {
        Error::no_id(self.0.word(), self.1)
    }
}

impl std::fmt::Display for Key {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(out, "{} {}", self.0.label(), self.1)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Quest(QuestStatus),
    Task(TaskStatus),
    /// A chapter stores none: its tasks say how far it is.
    FromTasks,
}

/// Fields a kind does not have are empty.
#[derive(Clone, Debug)]
pub struct Item {
    pub key: Key,
    pub parent: Option<Key>,
    pub title: String,
    pub description: Option<String>,
    pub success_description: Option<String>,
    pub due_on: Option<Day>,
    /// Of a task: its percentage of the milestone or side quest.
    pub weight: Option<f64>,
    pub position: i64,
    pub status: Status,
    pub priority: TaskPriority,
    pub estimate_minutes: Option<i64>,
    /// When a task left the Inbox.
    pub organized_at: Option<Instant>,
    pub started_at: Option<Instant>,
    pub completed_at: Option<Instant>,
    pub archived_at: Option<Instant>,
    pub created_at: Instant,
    pub updated_at: Instant,
    /// A goal's place among those pinned to Home, 1 first.
    pub pin_rank: Option<i64>,
}

/// Every column an item is read from, in the order `Item::read` takes them. A kind without one
/// reads it as empty.
const READ: &[&str] = &[
    "ambition_id",
    "goal_id",
    "milestone_id",
    "chapter_id",
    "side_quest_id",
    "title",
    "description",
    "success_description",
    "due_on",
    "weight",
    "position",
    "status",
    "priority",
    "estimate_minutes",
    "organized_at",
    "started_at",
    "completed_at",
    "archived_at",
    "created_at",
    "updated_at",
    "pin_rank",
];

impl Item {
    pub fn new(kind: Kind, title: String, now: Instant) -> Self {
        Self {
            key: Key(kind, 0),
            parent: None,
            title,
            description: None,
            success_description: None,
            due_on: None,
            weight: None,
            position: 0,
            status: match kind {
                Kind::Task => Status::Task(TaskStatus::Todo),
                Kind::Chapter => Status::FromTasks,
                _ => Status::Quest(QuestStatus::Active),
            },
            priority: TaskPriority::Normal,
            estimate_minutes: None,
            organized_at: None,
            started_at: None,
            completed_at: None,
            archived_at: None,
            created_at: now,
            updated_at: now,
            pin_rank: None,
        }
    }

    pub fn is_task(&self) -> bool {
        self.key.0 == Kind::Task
    }

    pub fn archived(&self) -> bool {
        self.archived_at.is_some()
    }

    /// Marked as completed. A chapter never is.
    pub fn completed(&self) -> bool {
        matches!(
            self.status,
            Status::Quest(QuestStatus::Completed) | Status::Task(TaskStatus::Completed)
        )
    }

    pub fn task_status(&self) -> TaskStatus {
        match self.status {
            Status::Task(status) => status,
            _ => TaskStatus::Todo,
        }
    }

    /// A task you added and have not put anywhere yet.
    pub fn in_inbox(&self) -> bool {
        self.is_task() && self.parent.is_none() && self.organized_at.is_none()
    }

    fn read(kind: Kind, row: &Row<'_>) -> rusqlite::Result<Self> {
        let mut parent = None;
        for (at, above) in Kind::Task.parents().iter().enumerate() {
            if let Some(id) = row.get(at + 1)? {
                parent = Some(Key(*above, id));
            }
        }
        Ok(Self {
            key: Key(kind, row.get(0)?),
            parent,
            title: row.get(6)?,
            description: row.get(7)?,
            success_description: row.get(8)?,
            due_on: row.get(9)?,
            weight: row.get(10)?,
            position: row.get(11)?,
            status: match kind {
                Kind::Task => Status::Task(row.get(12)?),
                Kind::Chapter => Status::FromTasks,
                _ => Status::Quest(row.get(12)?),
            },
            priority: row.get::<_, Option<_>>(13)?.unwrap_or(TaskPriority::Normal),
            estimate_minutes: row.get(14)?,
            organized_at: row.get(15)?,
            started_at: row.get(16)?,
            completed_at: row.get(17)?,
            archived_at: row.get(18)?,
            created_at: row.get(19)?,
            updated_at: row.get(20)?,
            pin_rank: row.get(21)?,
        })
    }

    /// Every item of one kind, by id.
    pub fn all(store: &Store<'_>, kind: Kind) -> Result<Vec<Self>> {
        Self::query(store, kind, "ORDER BY id", [])
    }

    pub fn find(store: &Store<'_>, key: Key) -> Result<Option<Self>> {
        Ok(Self::query(store, key.0, "WHERE id = ?", [key.1])?.pop())
    }

    fn query(
        store: &Store<'_>,
        kind: Kind,
        rest: &str,
        params: impl rusqlite::Params,
    ) -> Result<Vec<Self>> {
        let known = kind.columns();
        let columns: Vec<_> = READ
            .iter()
            .map(|column| match *column {
                "due_on" if known.contains(&kind.due_column()) => kind.due_column(),
                column if known.contains(&column) => column,
                _ => "NULL",
            })
            .collect();
        let sql = format!("SELECT id, {} FROM {kind} {rest}", columns.join(", "));
        store.query(&sql, params, |row| Self::read(kind, row))
    }

    fn value(&self, column: &str) -> Box<dyn ToSql + '_> {
        match column {
            "title" => Box::new(&self.title),
            "description" => Box::new(&self.description),
            "success_description" => Box::new(&self.success_description),
            "target_on" | "due_on" => Box::new(self.due_on),
            "weight" => Box::new(self.weight),
            "position" => Box::new(self.position),
            "status" => match self.status {
                Status::Quest(status) => Box::new(status),
                Status::Task(status) => Box::new(status),
                Status::FromTasks => Box::new(None::<String>),
            },
            "priority" => Box::new(self.priority),
            "estimate_minutes" => Box::new(self.estimate_minutes),
            "organized_at" => Box::new(self.organized_at),
            "started_at" => Box::new(self.started_at),
            "completed_at" => Box::new(self.completed_at),
            "archived_at" => Box::new(self.archived_at),
            "created_at" => Box::new(self.created_at),
            "updated_at" => Box::new(self.updated_at),
            "pin_rank" => Box::new(self.pin_rank),
            parent => {
                let above = self.parent.filter(|above| above.0.column() == parent);
                Box::new(above.map(|above| above.1))
            }
        }
    }

    /// Stores the item: a new one when it has no id yet.
    pub fn save(&mut self, store: &Store<'_>) -> Result<()> {
        let Key(kind, id) = self.key;
        let columns = kind.columns();
        let mut values: Vec<_> = columns.iter().map(|column| self.value(column)).collect();
        if id == 0 {
            let marks = vec!["?"; columns.len()].join(", ");
            let sql = format!(
                "INSERT INTO {kind} ({}) VALUES ({marks})",
                columns.join(", ")
            );
            store.run(&sql, rusqlite::params_from_iter(values))?;
            self.key.1 = store.db.last_insert_rowid();
        } else {
            let set: Vec<_> = columns
                .iter()
                .map(|column| format!("{column} = ?"))
                .collect();
            values.push(Box::new(id));
            let sql = format!("UPDATE {kind} SET {} WHERE id = ?", set.join(", "));
            store.run(&sql, rusqlite::params_from_iter(values))?;
        }
        Ok(())
    }
}

/// An item as others point at it.
#[derive(Clone, Debug, Serialize)]
pub struct ItemRef {
    pub kind: Kind,
    pub id: i64,
    pub title: String,
}

impl From<&Item> for ItemRef {
    fn from(item: &Item) -> Self {
        Self {
            kind: item.key.0,
            id: item.key.1,
            title: item.title.clone(),
        }
    }
}
