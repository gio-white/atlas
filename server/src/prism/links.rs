//! What counts toward which area: habits, goals, and what your devices send. One thing may count
//! toward several areas, with its own importance in each.

use std::collections::HashSet;

use serde::Serialize;

use super::area;
use super::life::{GOAL_USUAL, areas};
use super::score::REGULAR_DAYS;
use crate::app::{Route, delete, get, patch, post};
use crate::base::*;
use crate::db::*;
use crate::habits::{habit, sleep_goal};

const USUAL_IMPORTANCE: i64 = 3;

pub fn routes() -> Vec<Route> {
    vec![
        get("/area-links", |store, _| {
            let links: Vec<AreaLink> = store.rows("ORDER BY area_id, importance DESC, id", [])?;
            let views: Result<Vec<_>> = links.iter().map(|link| view(store, link)).collect();
            json(views?)
        }),
        post("/area-links", |store, ask| {
            let new = ask.body(|body| {
                Ok(New {
                    area: body.need("area")?,
                    thing: Thing::read(body)?,
                    importance: body.or("importance", USUAL_IMPORTANCE)?,
                    sub_area: body.get("sub_area")?,
                    target: body.get("target")?,
                    every_days: body.get("every_days")?,
                })
            })?;
            created(view(store, &new.add(store)?)?)
        }),
        patch("/area-links/{id}", |store, ask| {
            let mut link = find(store, ask.id()?)?;
            let (importance, sub_area, target, every) = ask.body(|body| {
                Ok((
                    body.get("importance")?,
                    body.sent("sub_area")?,
                    body.sent("target")?,
                    body.sent("every_days")?,
                ))
            })?;
            link.importance = importance.unwrap_or(link.importance);
            link.sub_area_id = sub_area.unwrap_or(link.sub_area_id);
            link.target = target.unwrap_or(link.target);
            link.every_days = every.unwrap_or(link.every_days);
            check(store, &link)?;
            store.save(&link)?;
            json(view(store, &link)?)
        }),
        delete("/area-links/{id}", |store, ask| {
            store.delete::<AreaLink>(find(store, ask.id()?)?.id)?;
            empty()
        }),
        // It counts nowhere, and Atlas stops asking about it.
        post("/area-links/left-out", |store, ask| {
            let named = ask.body(Thing::read)?;
            let (habit_id, goal_id, reading) = named.ids(store)?;
            let thing = rusqlite::params![habit_id, goal_id, reading];
            if store.first::<AreaLink>(SAME_THING, thing)?.is_some() {
                return Err(Error::Conflict("this already counts toward an area".into()));
            }
            if store.first::<LeftOut>(SAME_THING, thing)?.is_none() {
                store.add(LeftOut {
                    id: 0,
                    habit_id,
                    goal_id,
                    reading,
                    created_at: store.now(),
                })?;
            }
            empty()
        }),
        get("/area-links/suggestions", |store, _| {
            json(suggestions(store)?)
        }),
        // Links everything Atlas has a guess for.
        post("/area-links/suggestions", |store, _| {
            let mut added = Vec::new();
            for found in suggestions(store)? {
                let (Some(area), false) = (found.area, found.left_out) else {
                    continue;
                };
                let new = New {
                    area,
                    thing: Thing {
                        habit: found.habit,
                        goal: found.goal,
                        reading: found.reading,
                    },
                    importance: USUAL_IMPORTANCE,
                    sub_area: None,
                    target: None,
                    every_days: None,
                };
                added.push(view(store, &new.add(store)?)?);
            }
            created(added)
        }),
    ]
}

fn find(store: &Store<'_>, id: i64) -> Result<AreaLink> {
    let found = store.find(id)?;
    found.ok_or_else(|| Error::no_id("area link", id))
}

const SAME_THING: &str = "WHERE habit_id IS ? AND goal_id IS ? AND reading IS ?";

/// What a request is about: one habit, one goal, or one reading.
struct Thing {
    habit: Option<String>,
    goal: Option<i64>,
    reading: Option<AreaReading>,
}

impl Thing {
    fn read(body: &mut Fields) -> Result<Self, Issue> {
        Ok(Self {
            habit: body.get("habit")?,
            goal: body.get("goal")?,
            reading: body.get("reading")?,
        })
    }

    fn ids(&self, store: &Store<'_>) -> Result<(Option<i64>, Option<i64>, Option<AreaReading>)> {
        let habit = match &self.habit {
            Some(slug) => Some(habit(store, slug)?),
            None => None,
        };
        let goal: Option<Goal> = self.goal.map(|id| store.need(id)).transpose()?;
        let things = [habit.is_some(), goal.is_some(), self.reading.is_some()];
        if things.iter().filter(|there| **there).count() != 1 {
            return Err(Error::invalid(
                "a link names one habit, one goal, or one reading",
            ));
        }
        let (habit, goal) = (habit.map(|habit| habit.id), goal.map(|goal| goal.id));
        Ok((habit, goal, self.reading))
    }
}

struct New {
    area: String,
    thing: Thing,
    importance: i64,
    sub_area: Option<i64>,
    target: Option<f64>,
    every_days: Option<i64>,
}

impl New {
    fn add(self, store: &Store<'_>) -> Result<AreaLink> {
        let area = area(store, &self.area)?;
        if area.archived_at.is_some() {
            return Err(Error::invalid("this area is archived; restore it first"));
        }
        let (habit_id, goal_id, reading) = self.thing.ids(store)?;
        let link = AreaLink {
            id: 0,
            area_id: area.id,
            sub_area_id: self.sub_area,
            habit_id,
            goal_id,
            reading,
            importance: self.importance,
            target: self.target,
            every_days: self.every_days,
            created_at: store.now(),
        };
        check(store, &link)?;
        let same: Option<AreaLink> = store.first(
            "WHERE area_id = ? AND habit_id IS ? AND goal_id IS ? AND reading IS ?",
            rusqlite::params![link.area_id, link.habit_id, link.goal_id, link.reading],
        )?;
        if same.is_some() {
            return Err(Error::Conflict(format!(
                "this already counts toward {}",
                quoted(&area.name)
            )));
        }
        let thing = rusqlite::params![habit_id, goal_id, reading];
        if let Some(left_out) = store.first::<LeftOut>(SAME_THING, thing)? {
            store.delete::<LeftOut>(left_out.id)?;
        }
        store.add(link)
    }
}

fn check(store: &Store<'_>, link: &AreaLink) -> Result<()> {
    if !(1..=5).contains(&link.importance) {
        return Err(Error::invalid(
            "importance is a whole number from 1 (a little) to 5 (a lot)",
        ));
    }
    if let Some(id) = link.sub_area_id {
        let found: Option<SubArea> = store.find(id)?;
        if found.is_none_or(|sub_area| sub_area.area_id != link.area_id) {
            return Err(Error::invalid("this sub-area is not in the link's area"));
        }
    }
    match (link.target, link.every_days) {
        (None, None) => Ok(()),
        (Some(target), Some(days)) => {
            if target <= 0.0 {
                return Err(Error::invalid("a target is above 0"));
            }
            // Only a habit can be rare: a year without a session or a night is not a rhythm.
            let most = if link.habit_id.is_some() {
                365
            } else {
                i64::from(REGULAR_DAYS)
            };
            match (1..=most).contains(&days) {
                true => Ok(()),
                false => Err(Error::Invalid(format!(
                    "a target is for every 1 to {most} days"
                ))),
            }
        }
        _ => Err(Error::invalid(
            "a target needs its number of days, and the other way round",
        )),
    }
}

// --- Reading ---------------------------------------------------------------------------------

#[derive(Serialize)]
pub struct LinkView {
    pub id: i64,
    area: String,
    pub sub_area: Option<i64>,
    /// One of the three is set.
    habit: Option<String>,
    goal: Option<i64>,
    reading: Option<AreaReading>,
    /// The habit's or goal's; a reading is worded by the screen.
    name: Option<String>,
    pub importance: i64,
    /// So much in so many days, when you set it here.
    target: Option<f64>,
    every_days: Option<i64>,
    /// What it follows otherwise. None for a habit, which follows its own rule.
    usual: Option<Usual>,
}

#[derive(Serialize)]
struct Usual {
    target: f64,
    every_days: i32,
}

pub fn view(store: &Store<'_>, link: &AreaLink) -> Result<LinkView> {
    let area: Area = store.need(link.area_id)?;
    let habit: Option<Habit> = link.habit_id.map(|id| store.need(id)).transpose()?;
    let goal: Option<Goal> = link.goal_id.map(|id| store.need(id)).transpose()?;
    let usual = match link.reading {
        Some(AreaReading::AsleepMinutes) => Some((sleep_goal(store)?.on(store.today()), 1)),
        reading => reading.map(AreaReading::usual),
    };
    let usual = usual.or(goal.is_some().then_some(GOAL_USUAL));
    Ok(LinkView {
        id: link.id,
        area: area.slug,
        sub_area: link.sub_area_id,
        name: (habit.as_ref().map(|habit| habit.name.clone()))
            .or(goal.as_ref().map(|goal| goal.title.clone())),
        habit: habit.map(|habit| habit.slug),
        goal: goal.map(|goal| goal.id),
        reading: link.reading,
        importance: link.importance,
        target: link.target,
        every_days: link.every_days,
        usual: usual.map(|(target, every_days)| Usual { target, every_days }),
    })
}

// --- Suggestions -----------------------------------------------------------------------------

/// Something that counts toward no area yet, and where Atlas would put it.
#[derive(Serialize)]
pub struct Suggestion {
    habit: Option<String>,
    goal: Option<i64>,
    reading: Option<AreaReading>,
    name: Option<String>,
    /// None when its name gives no hint, or the area is archived.
    area: Option<String>,
    /// You said it doesn't count.
    pub left_out: bool,
}

/// Beginnings of words that say which area something is about, the first match winning.
const HINTS: [(&str, &[&str]); 5] = [
    (
        "relationships",
        &[
            "family", "friend", "partner", "mom", "mum", "dad", "parent", "sister", "brother",
            "wife", "husband", "date", "dinner", "together",
        ],
    ),
    (
        "fitness",
        &[
            "run", "gym", "workout", "train", "pushup", "push-up", "pullup", "squat", "swim",
            "bike", "cycl", "climb", "yoga", "stretch", "walk", "marathon", "sport", "lift",
        ],
    ),
    (
        "health",
        &[
            "sleep",
            "wake",
            "bed",
            "meditat",
            "breath",
            "water",
            "coffee",
            "alcohol",
            "smok",
            "sugar",
            "dentist",
            "doctor",
            "check-up",
            "checkup",
            "therapy",
            "doom",
            "instagram",
            "tiktok",
            "phone",
            "scroll",
            "screen",
            "eat",
            "vegetable",
            "vitamin",
            "journal",
        ],
    ),
    (
        "business",
        &[
            "work", "job", "client", "sales", "product", "launch", "project", "career", "business",
            "money", "budget", "invest", "code", "coding", "study", "learn", "plan", "engineer",
        ],
    ),
    (
        "fun",
        &[
            "read",
            "book",
            "guitar",
            "piano",
            "music",
            "play",
            "game",
            "film",
            "movie",
            "trip",
            "travel",
            "adventure",
            "paint",
            "draw",
            "photo",
            "hobby",
            "concert",
            "cook",
        ],
    ),
];

fn guess(name: &str) -> Option<&'static str> {
    let name = name.to_lowercase();
    let words: Vec<&str> = name
        .split(|letter: char| !letter.is_alphanumeric() && letter != '-')
        .collect();
    let found = HINTS.iter().find(|(_, hints)| {
        let hinted = |word: &&str| hints.iter().any(|hint| word.starts_with(hint));
        words.iter().any(hinted)
    });
    found.map(|(area, _)| *area)
}

pub fn suggestions(store: &Store<'_>) -> Result<Vec<Suggestion>> {
    let links: Vec<AreaLink> = store.rows("", [])?;
    let (mut habits, mut goals, mut readings) = (HashSet::new(), HashSet::new(), HashSet::new());
    for link in &links {
        habits.extend(link.habit_id);
        goals.extend(link.goal_id);
        readings.extend(link.reading);
    }
    let (mut no_habits, mut no_goals, mut no_readings) =
        (HashSet::new(), HashSet::new(), HashSet::new());
    for row in store.rows::<LeftOut>("", [])? {
        no_habits.extend(row.habit_id);
        no_goals.extend(row.goal_id);
        no_readings.extend(row.reading);
    }
    let areas = areas(store)?;
    let live = |slug: &str| {
        let mut live = areas.iter().filter(|area| area.archived_at.is_none());
        live.any(|area| area.slug == slug).then(|| slug.to_owned())
    };
    let mut found = Vec::new();
    for habit in store.rows::<Habit>("WHERE archived_at IS NULL ORDER BY name", [])? {
        if !habits.contains(&habit.id) {
            found.push(Suggestion {
                left_out: no_habits.contains(&habit.id),
                area: guess(&habit.name).and_then(live),
                habit: Some(habit.slug),
                goal: None,
                reading: None,
                name: Some(habit.name),
            });
        }
    }
    let open = "WHERE archived_at IS NULL AND completed_at IS NULL ORDER BY title, id";
    for goal in store.rows::<Goal>(open, [])? {
        if !goals.contains(&goal.id) {
            found.push(Suggestion {
                left_out: no_goals.contains(&goal.id),
                area: guess(&goal.title).and_then(live),
                habit: None,
                goal: Some(goal.id),
                reading: None,
                name: Some(goal.title),
            });
        }
    }
    for reading in AreaReading::ALL {
        if !readings.contains(reading) {
            let area = match reading {
                AreaReading::AsleepMinutes | AreaReading::BadAppMinutes => "health",
                AreaReading::Steps | AreaReading::WorkoutMinutes => "fitness",
            };
            found.push(Suggestion {
                left_out: no_readings.contains(reading),
                area: live(area),
                habit: None,
                goal: None,
                reading: Some(*reading),
                name: None,
            });
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::guess;

    #[test]
    fn a_name_says_where_it_belongs() {
        for (name, area) in [
            ("Call family", Some("relationships")),
            ("Run a half marathon", Some("fitness")),
            ("Morning pushups", Some("fitness")),
            ("Meditate", Some("health")),
            ("Deep work", Some("business")),
            ("Read before bed", Some("health")),
            ("Play the guitar", Some("fun")),
            ("Zzz", None),
        ] {
            assert_eq!(guess(name), area, "{name}");
        }
    }
}
