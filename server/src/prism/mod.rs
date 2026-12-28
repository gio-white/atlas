//! Prism: the areas of your life, how well each one is doing, one index for all of them, and your
//! energy. Areas, seasons, and what counts toward an area are stored; every score is worked out
//! on read. docs/domain/prism.md

mod energy;
mod life;
mod links;
mod presets;
mod score;
mod seasons;
mod views;

use serde::Serialize;

pub use presets::{PRESETS, USUAL_DAYS};
pub use views::{EnergyView, Prism, energy_view, prism};

use crate::app::{Route, delete, get, patch, post};
use crate::base::*;
use crate::db::*;

/// Fewer corners are no figure, and more can't be read.
const LEAST_AREAS: usize = 3;
const MOST_AREAS: usize = 8;

pub fn routes() -> Vec<Route> {
    let own = vec![
        get("/areas", |store, _| {
            let areas = life::areas(store)?;
            let views: Result<Vec<_>> = areas.into_iter().map(|area| shown(store, area)).collect();
            json(views?)
        }),
        post("/areas", |store, ask| {
            let name: String = ask.body(|body| body.need("name"))?;
            created(shown(store, add(store, &name)?)?)
        }),
        patch("/areas/{slug}", |store, ask| {
            let mut found = area(store, ask.slug())?;
            let (name, position, archived) = ask.body(|body| {
                Ok((
                    body.get::<String>("name")?,
                    body.get::<i64>("position")?,
                    body.get::<bool>("archived")?,
                ))
            })?;
            if let Some(name) = name {
                found.name = needed_name(&name)?;
            }
            if let Some(archived) = archived
                && archived != found.archived_at.is_some()
            {
                check_count(store, if archived { -1 } else { 1 })?;
                found.archived_at = archived.then(|| store.now());
            }
            store.save(&found)?;
            if let Some(position) = position {
                move_to(store, found.id, position)?;
            }
            json(shown(store, store.need(found.id)?)?)
        }),
        post("/areas/{slug}/sub-areas", |store, ask| {
            let area = area(store, ask.slug())?;
            let name: String = ask.body(|body| body.need("name"))?;
            let mut row = SubArea {
                id: 0,
                area_id: area.id,
                name,
            };
            check_sub_area(store, &mut row)?;
            store.add(row)?;
            created(shown(store, area)?)
        }),
        patch("/sub-areas/{id}", |store, ask| {
            let mut row = sub_area(store, ask.id()?)?;
            row.name = ask.body(|body| body.need("name"))?;
            check_sub_area(store, &mut row)?;
            store.save(&row)?;
            json(shown(store, store.need(row.area_id)?)?)
        }),
        // What was in it stays in the area.
        delete("/sub-areas/{id}", |store, ask| {
            store.delete::<SubArea>(sub_area(store, ask.id()?)?.id)?;
            empty()
        }),
    ];
    [own, links::routes(), seasons::routes(), views::routes()]
        .into_iter()
        .flatten()
        .collect()
}

#[derive(Serialize)]
struct AreaOut {
    slug: String,
    name: String,
    position: i64,
    archived_at: Option<Instant>,
    sub_areas: Vec<SubAreaOut>,
}

#[derive(Serialize)]
struct SubAreaOut {
    id: i64,
    name: String,
}

fn shown(store: &Store<'_>, area: Area) -> Result<AreaOut> {
    let sub_areas = sub_areas(store, area.id)?.into_iter();
    Ok(AreaOut {
        slug: area.slug,
        name: area.name,
        position: area.position,
        archived_at: area.archived_at,
        sub_areas: sub_areas
            .map(|row| SubAreaOut {
                id: row.id,
                name: row.name,
            })
            .collect(),
    })
}

fn area(store: &Store<'_>, slug: &str) -> Result<Area> {
    let slug = normalize_slug(slug)?;
    store
        .by_slug(&slug)?
        .ok_or_else(|| Error::no_slug("area", &slug))
}

fn sub_areas(store: &Store<'_>, area: i64) -> Result<Vec<SubArea>> {
    store.rows("WHERE area_id = ? ORDER BY id", [area])
}

fn sub_area(store: &Store<'_>, id: i64) -> Result<SubArea> {
    let found = store.find(id)?;
    found.ok_or_else(|| Error::no_id("sub-area", id))
}

fn needed_name(name: &str) -> Result<String> {
    clean(Some(name)).ok_or_else(|| Error::invalid("an area needs a name"))
}

/// A new area is the last corner.
fn add(store: &Store<'_>, name: &str) -> Result<Area> {
    let name = needed_name(name)?;
    let slug = slug_from_name(&name)?;
    if store.by_slug::<Area>(&slug)?.is_some() {
        return Err(Error::exists("area", &slug));
    }
    check_count(store, 1)?;
    let last = life::areas(store)?.iter().map(|area| area.position).max();
    store.add(Area {
        id: 0,
        slug,
        name,
        position: last.map_or(0, |last| last + 1),
        archived_at: None,
        created_at: store.now(),
    })
}

fn check_count(store: &Store<'_>, more: isize) -> Result<()> {
    let areas = life::areas(store)?;
    let live = areas.iter().filter(|area| area.archived_at.is_none());
    match live.count().checked_add_signed(more) {
        Some(count) if (LEAST_AREAS..=MOST_AREAS).contains(&count) => Ok(()),
        _ => Err(Error::Conflict(format!(
            "keep {LEAST_AREAS} to {MOST_AREAS} areas"
        ))),
    }
}

/// Puts an area at a place in the order and counts the others again around it.
fn move_to(store: &Store<'_>, id: i64, position: i64) -> Result<()> {
    let mut areas = life::areas(store)?;
    let Some(at) = areas.iter().position(|area| area.id == id) else {
        return Ok(());
    };
    let moved = areas.remove(at);
    let to = usize::try_from(position).unwrap_or(0).min(areas.len());
    areas.insert(to, moved);
    for (position, area) in areas.iter_mut().enumerate() {
        area.position = position as i64;
        store.save(area)?;
    }
    Ok(())
}

fn check_sub_area(store: &Store<'_>, row: &mut SubArea) -> Result<()> {
    row.name = clean(Some(&row.name)).ok_or_else(|| Error::invalid("a sub-area needs a name"))?;
    let beside = sub_areas(store, row.area_id)?;
    let same = |other: &SubArea| other.id != row.id && other.name == row.name;
    match beside.iter().any(same) {
        true => Err(Error::exists("sub-area", &row.name)),
        false => Ok(()),
    }
}
