//! Seasons: a stretch of days, usually 90, in which some areas matter more than others. Started
//! from a preset, from the main areas you choose, or with each area's focus set by you.

use std::collections::HashMap;

use rusqlite::params;
use serde::Serialize;

use super::life::{areas, normal_focus, seasons};
use super::presets::{MAIN, MOST_MAIN, PRESETS, Preset, REST, USUAL_DAYS};
use crate::app::{Route, delete, get, patch, post};
use crate::base::*;
use crate::db::*;

names! {
    SeasonState { Upcoming = "upcoming", Running = "running", Over = "over" }
}

pub fn routes() -> Vec<Route> {
    vec![
        get("/season-presets", |store, _| json(presets(store)?)),
        get("/seasons", |store, ask| {
            let day = ask.query("as_of")?.unwrap_or_else(|| store.today());
            json(all(store, day)?)
        }),
        post("/seasons", |store, ask| {
            let new = ask.body(|body| {
                Ok(New {
                    preset: body.get("preset")?,
                    name: body.get("name")?,
                    description: body.get("description")?,
                    starts_on: body.get("starts_on")?,
                    days: body.or("days", USUAL_DAYS)?,
                    main: body.get("main")?,
                    focus: body.or("focus", ByArea::default())?,
                })
            })?;
            let id = new.start(store)?;
            created(one(store, id)?)
        }),
        patch("/seasons/{id}", |store, ask| {
            let mut season = find(store, ask.id()?)?;
            let change = ask.body(|body| {
                Ok(Change {
                    name: body.get("name")?,
                    description: body.sent("description")?,
                    starts_on: body.get("starts_on")?,
                    days: body.get("days")?,
                    main: body.get("main")?,
                    focus: body.or("focus", ByArea::default())?,
                })
            })?;
            change.apply(store, &mut season)?;
            json(one(store, season.id)?)
        }),
        delete("/seasons/{id}", |store, ask| {
            store.delete::<Season>(find(store, ask.id()?)?.id)?;
            empty()
        }),
    ]
}

fn find(store: &Store<'_>, id: i64) -> Result<Season> {
    store.need(id)
}

/// A focus per area slug.
#[derive(Default)]
struct ByArea(HashMap<String, i64>);

impl Field for ByArea {
    fn read(value: &Value) -> Result<Self, Issue> {
        let Value::Object(map) = value else {
            return Err(Issue::new(
                "dict_type",
                "Input should be a valid dictionary",
            ));
        };
        let read = |(slug, value): (&String, &Value)| {
            let focus = i64::read(value).map_err(|issue| issue.inside(slug.clone()))?;
            Ok((slug.clone(), focus))
        };
        Ok(Self(map.iter().map(read).collect::<Result<_, _>>()?))
    }
}

struct New {
    preset: Option<String>,
    name: Option<String>,
    description: Option<String>,
    /// Today when empty.
    starts_on: Option<Day>,
    days: i64,
    /// Slugs of the areas it is about; the rest step back by themselves.
    main: Option<Vec<String>>,
    /// Areas set one by one, over the preset or the main areas.
    focus: ByArea,
}

impl New {
    fn start(self, store: &Store<'_>) -> Result<i64> {
        let preset = match &self.preset {
            None => None,
            Some(key) => {
                let found = PRESETS.iter().find(|preset| preset.key == key);
                Some(found.ok_or_else(|| Error::no_slug("season preset", key))?)
            }
        };
        if preset.is_some() && self.main.is_some() {
            return Err(Error::invalid(
                "a season starts from a preset or from main areas, not both",
            ));
        }
        let areas = live_areas(store)?;
        let mut focus: HashMap<i64, i64> = match (preset, &self.main) {
            (Some(preset), _) => areas.iter().map(|a| (a.id, preset.focus_of(a))).collect(),
            (None, Some(main)) => around(&areas, main)?,
            (None, None) => areas.iter().map(|a| (a.id, normal_focus())).collect(),
        };
        set_each(&areas, &self.focus, &mut focus)?;
        check_focus(&focus)?;
        let name = clean(self.name.as_deref()).or(preset.map(|preset| preset.name.to_owned()));
        let season = Season {
            id: 0,
            preset: self.preset,
            name: name.ok_or_else(|| Error::invalid("a season of your own needs a name"))?,
            description: clean(self.description.as_deref())
                .or(preset.map(|preset| preset.description.to_owned())),
            starts_on: self.starts_on.unwrap_or_else(|| store.today()),
            days: self.days,
            created_at: store.now(),
            updated_at: store.now(),
        };
        check(store, &season)?;
        let season = store.add(season)?;
        keep_focus(store, season.id, &focus)?;
        Ok(season.id)
    }
}

struct Change {
    name: Option<String>,
    description: Option<Option<String>>,
    starts_on: Option<Day>,
    days: Option<i64>,
    main: Option<Vec<String>>,
    focus: ByArea,
}

impl Change {
    fn apply(self, store: &Store<'_>, season: &mut Season) -> Result<()> {
        if let Some(name) = self.name {
            season.name =
                clean(Some(&name)).ok_or_else(|| Error::invalid("a season needs a name"))?;
        }
        if let Some(description) = self.description {
            season.description = clean(description.as_deref());
        }
        season.starts_on = self.starts_on.unwrap_or(season.starts_on);
        season.days = self.days.unwrap_or(season.days);
        season.updated_at = store.now();
        check(store, season)?;
        let areas = live_areas(store)?;
        let mut focus = HashMap::new();
        if let Some(main) = &self.main {
            focus = around(&areas, main)?;
        }
        set_each(&areas, &self.focus, &mut focus)?;
        keep_focus(store, season.id, &focus)?;
        let kept = seasons(store)?
            .into_iter()
            .find(|(known, _)| known.id == season.id);
        check_focus(&kept.map(|(_, focus)| focus).unwrap_or_default())?;
        store.save(season)
    }
}

fn live_areas(store: &Store<'_>) -> Result<Vec<Area>> {
    let mut found = areas(store)?;
    found.retain(|area| area.archived_at.is_none());
    Ok(found)
}

fn area_id(areas: &[Area], slug: &str) -> Result<i64> {
    let found = areas.iter().find(|area| area.slug == slug);
    found
        .map(|area| area.id)
        .ok_or_else(|| Error::no_slug("area", slug))
}

/// The focus of every area when these are the main ones.
fn around(areas: &[Area], main: &[String]) -> Result<HashMap<i64, i64>> {
    if main.is_empty() || main.len() > MOST_MAIN {
        return Err(Error::Invalid(format!(
            "choose 1 to {MOST_MAIN} main areas"
        )));
    }
    let mut focus: HashMap<i64, i64> = areas.iter().map(|area| (area.id, REST)).collect();
    for slug in main {
        focus.insert(area_id(areas, slug)?, MAIN);
    }
    Ok(focus)
}

fn set_each(areas: &[Area], asked: &ByArea, focus: &mut HashMap<i64, i64>) -> Result<()> {
    for (slug, value) in &asked.0 {
        if !(0..=MAIN).contains(value) {
            return Err(Error::Invalid(format!(
                "focus is a whole number from 0 to {MAIN}"
            )));
        }
        focus.insert(area_id(areas, slug)?, *value);
    }
    Ok(())
}

fn check_focus(focus: &HashMap<i64, i64>) -> Result<()> {
    match !focus.is_empty() && focus.values().all(|value| *value == 0) {
        true => Err(Error::invalid("a season needs at least one area in focus")),
        false => Ok(()),
    }
}

fn check(store: &Store<'_>, season: &Season) -> Result<()> {
    if !(7..=365).contains(&season.days) {
        return Err(Error::invalid("a season lasts 7 to 365 days"));
    }
    let same: Option<Season> = store.first(
        "WHERE starts_on = ? AND id <> ?",
        params![season.starts_on, season.id],
    )?;
    match same {
        Some(other) => Err(Error::Conflict(format!(
            "{} already starts on that day",
            quoted(&other.name)
        ))),
        None => Ok(()),
    }
}

fn keep_focus(store: &Store<'_>, season: i64, focus: &HashMap<i64, i64>) -> Result<()> {
    for (area, value) in focus {
        store.run(
            "INSERT INTO season_focus (season_id, area_id, focus) VALUES (?, ?, ?)
             ON CONFLICT (season_id, area_id) DO UPDATE SET focus = excluded.focus",
            params![season, area, value],
        )?;
    }
    Ok(())
}

// --- Reading ---------------------------------------------------------------------------------

#[derive(Serialize)]
struct FocusView {
    area: String,
    name: String,
    /// 0 (paused) to 5 (main).
    focus: i64,
    /// Its share of the index, 0 to 1.
    share: f64,
    /// One of the areas the season is about.
    main: bool,
}

/// The areas from most to least focus.
fn focus_views(areas: &[Area], focus_of: impl Fn(&Area) -> i64) -> Vec<FocusView> {
    let all: i64 = areas.iter().map(&focus_of).sum();
    let mut views: Vec<FocusView> = areas
        .iter()
        .map(|area| {
            let focus = focus_of(area);
            FocusView {
                area: area.slug.clone(),
                name: area.name.clone(),
                focus,
                share: fixed(focus as f64 / all.max(1) as f64, 3),
                main: focus > normal_focus(),
            }
        })
        .collect();
    views.sort_by_key(|view| -view.focus);
    views
}

impl Preset {
    fn focus_of(&self, area: &Area) -> i64 {
        let known = self.focus.iter().find(|(slug, _)| *slug == area.slug);
        known.map_or(self.others, |(_, focus)| *focus)
    }
}

#[derive(Serialize)]
struct PresetView {
    key: &'static str,
    name: &'static str,
    description: &'static str,
    days: i64,
    focus: Vec<FocusView>,
}

fn presets(store: &Store<'_>) -> Result<Vec<PresetView>> {
    let areas = live_areas(store)?;
    let view = |preset: &Preset| PresetView {
        key: preset.key,
        name: preset.name,
        description: preset.description,
        days: USUAL_DAYS,
        focus: focus_views(&areas, |area| preset.focus_of(area)),
    };
    Ok(PRESETS.iter().map(view).collect())
}

#[derive(Serialize)]
pub struct SeasonView {
    pub id: i64,
    preset: Option<String>,
    name: String,
    description: Option<String>,
    pub starts_on: Day,
    /// Its last day: earlier than planned when another season follows sooner.
    pub ends_on: Day,
    /// How long it was planned to last.
    days: i64,
    pub state: SeasonState,
    /// Which day of it `as_of` is, 0 before it starts.
    day: i32,
    days_left: i32,
    focus: Vec<FocusView>,
}

/// Every season as of a day, the newest first.
pub fn all(store: &Store<'_>, day: Day) -> Result<Vec<SeasonView>> {
    let areas = live_areas(store)?;
    let seasons = seasons(store)?;
    let next: Vec<Day> = seasons.iter().skip(1).map(|(s, _)| s.starts_on).collect();
    let views = seasons
        .into_iter()
        .enumerate()
        .map(|(at, (season, focus))| {
            let last = season.starts_on + (season.days as i32 - 1);
            let ends_on = next.get(at).map_or(last, |next| last.min(*next - 1));
            let length = ends_on - season.starts_on + 1;
            let state = if day < season.starts_on {
                SeasonState::Upcoming
            } else if day <= ends_on {
                SeasonState::Running
            } else {
                SeasonState::Over
            };
            SeasonView {
                id: season.id,
                preset: season.preset,
                name: season.name,
                description: season.description,
                starts_on: season.starts_on,
                ends_on,
                days: season.days,
                state,
                day: (day - season.starts_on + 1).clamp(0, length),
                days_left: (ends_on - day).clamp(0, length),
                focus: focus_views(&areas, |area| {
                    focus.get(&area.id).copied().unwrap_or(normal_focus())
                }),
            }
        });
    let mut views: Vec<SeasonView> = views.collect();
    views.reverse();
    Ok(views)
}

fn one(store: &Store<'_>, id: i64) -> Result<SeasonView> {
    let mut found = all(store, store.today())?.into_iter();
    found
        .find(|season| season.id == id)
        .ok_or_else(|| Error::no_id("season", id))
}
