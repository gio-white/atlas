//! Which quest items a habit supports, at any level. The link is only for you to see: no
//! progress, completion, or next action reads it. docs/domain/habits.md

use std::cmp::Reverse;

use rusqlite::params;
use serde::Serialize;

use super::item::{Item, ItemRef, Key, Kind};
use super::{Quests, place};
use crate::app::{Route, delete, get, post};
use crate::base::*;
use crate::db::*;
use crate::habits::{check_today, habit};

pub fn routes() -> Vec<Route> {
    let mut routes = vec![
        get("/habits/{slug}/supports", |store, ask| {
            let habit = habit(store, ask.slug())?;
            let quests = Quests::load(store)?;
            let links: Vec<HabitSupport> = store.rows("WHERE habit_id = ?", [habit.id])?;
            let found: Result<Vec<_>> = links
                .iter()
                .map(|link| Ok((quests.need(target(link)?)?, link)))
                .collect();
            let mut found = found?;
            found.sort_by_key(|(item, _)| (item.key.0, item.title.to_lowercase(), item.key.1));
            let shown = found
                .into_iter()
                .map(|(item, link)| Supported::new(&quests, item, link));
            json(shown.collect::<Vec<_>>())
        }),
        post("/habits/{slug}/supports", |store, ask| {
            let (kind, id) = ask.body(|body| Ok((body.need("kind")?, body.need("id")?)))?;
            let key = Key(kind, id);
            let habit = habit(store, ask.slug())?;
            let name = quoted(&habit.slug);
            if habit.archived_at.is_some() {
                return Err(Error::Invalid(format!(
                    "habit {name} is archived; restore it first"
                )));
            }
            let quests = Quests::load(store)?;
            let item = quests.need(key)?;
            if item.archived() {
                return Err(Error::Invalid(format!(
                    "{key} is archived and cannot be linked"
                )));
            }
            if link(store, habit.id, key)?.is_some() {
                return Err(Error::Conflict(format!(
                    "habit {name} already supports {key}"
                )));
            }
            let points = |kind: Kind| (key.0 == kind).then_some(key.1);
            let link = store.add(HabitSupport {
                id: 0,
                habit_id: habit.id,
                ambition_id: points(Kind::Ambition),
                goal_id: points(Kind::Goal),
                milestone_id: points(Kind::Milestone),
                side_quest_id: points(Kind::SideQuest),
                chapter_id: points(Kind::Chapter),
                task_id: points(Kind::Task),
                created_at: store.now(),
            })?;
            created(Supported::new(&quests, item, &link))
        }),
        delete("/habits/{slug}/supports/{kind}/{id}", |store, ask| {
            let key = Key(ask.part("kind")?, ask.id()?);
            let habit = habit(store, ask.slug())?;
            let link = link(store, habit.id, key)?.ok_or_else(|| {
                let path = format!("{}/{}/{}", habit.slug, key.0, key.1);
                Error::no_slug("habit_support", &path)
            })?;
            store.delete::<HabitSupport>(link.id)?;
            empty()
        }),
    ];
    for kind in Kind::ALL {
        let path = format!("{}/{{id}}/habits", place(*kind));
        routes.push(get(&path, |store, ask| {
            json(supporting(store, Key(*kind, ask.id()?))?)
        }));
    }
    routes
}

/// A quest item a habit supports.
#[derive(Serialize)]
struct Supported {
    #[serde(flatten)]
    item: ItemRef,
    path: Vec<ItemRef>,
    archived: bool,
    created_at: Instant,
}

impl Supported {
    fn new(quests: &Quests<'_>, item: &Item, link: &HabitSupport) -> Self {
        Self {
            item: item.into(),
            path: quests.path(item),
            archived: item.archived(),
            created_at: link.created_at,
        }
    }
}

/// A habit linked to an item, or to one under it.
#[derive(Serialize)]
struct Supporting {
    slug: String,
    name: String,
    check: HabitCheck,
    archived: bool,
    linked_to: ItemRef,
    direct: bool,
}

fn target(link: &HabitSupport) -> Result<Key> {
    [
        (Kind::Ambition, link.ambition_id),
        (Kind::Goal, link.goal_id),
        (Kind::Milestone, link.milestone_id),
        (Kind::SideQuest, link.side_quest_id),
        (Kind::Chapter, link.chapter_id),
        (Kind::Task, link.task_id),
    ]
    .into_iter()
    .find_map(|(kind, id)| Some(Key(kind, id?)))
    .ok_or_else(|| Error::Status(500, format!("habit_support {} points at nothing", link.id)))
}

fn link(store: &Store<'_>, habit: i64, Key(kind, id): Key) -> Result<Option<HabitSupport>> {
    let rest = format!("WHERE habit_id = ? AND {} = ?", kind.column());
    store.first(&rest, params![habit, id])
}

/// One row per link, the ones to the item itself first: a habit linked at two levels is there
/// twice.
fn supporting(store: &Store<'_>, key: Key) -> Result<Vec<Supporting>> {
    let quests = Quests::load(store)?;
    quests.need(key)?;
    let under = quests.at_or_under(key);
    let mut found = Vec::new();
    for link in store.rows::<HabitSupport>("ORDER BY id", [])? {
        let target = target(&link)?;
        if under.contains(&target) {
            let habit: Habit = store.need(link.habit_id)?;
            found.push(Supporting {
                check: check_today(store, habit.id)?,
                archived: habit.archived_at.is_some(),
                slug: habit.slug,
                name: habit.name,
                linked_to: quests.need(target)?.into(),
                direct: target == key,
            });
        }
    }
    found.sort_by_key(|row| {
        (
            Reverse(row.direct),
            row.name.to_lowercase(),
            row.linked_to.id,
        )
    });
    Ok(found)
}
