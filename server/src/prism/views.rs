//! What the Prism screens show: every figure is worked out here, from one reading of your life.

use std::collections::BTreeMap;

use serde::Serialize;

use super::energy::{Body, Energy};
use super::life::Life;
use super::links::{LinkView, suggestions, view};
use super::seasons::{SeasonState, SeasonView, all};
use super::{area, sub_areas};
use crate::app::{Route, get};
use crate::base::*;
use crate::db::*;
use crate::habits::Today;

/// A change is against this many days before: a score moves too slowly for a week to say much.
const CHANGE_DAYS: i32 = 30;
const TREND_DAYS: i64 = 90;
/// The seasons compared with each other.
const SEASONS_SHOWN: usize = 8;

pub fn routes() -> Vec<Route> {
    vec![
        get("/views/prism", |store, ask| {
            let today = Today::on(store, ask.query("as_of")?);
            json(prism(store, today, trend_days(ask)?)?)
        }),
        get("/views/prism/areas/{slug}", |store, ask| {
            let today = Today::on(store, ask.query("as_of")?);
            let area = area(store, ask.slug())?;
            json(area_view(store, area, today, trend_days(ask)?)?)
        }),
        get("/views/prism/seasons", |store, ask| {
            json(compared(store, Today::on(store, ask.query("as_of")?))?)
        }),
        get("/views/energy", |store, ask| {
            let day = ask.query("as_of")?.unwrap_or_else(|| store.today());
            let days = ask.count("days", 28, 1, 366)? as i32;
            json(energy_view(store, day, days)?)
        }),
    ]
}

fn trend_days(ask: &Request) -> Result<i32> {
    Ok(ask.count("days", TREND_DAYS, 7, 366)? as i32)
}

fn shown(score: Option<f64>) -> Option<f64> {
    score.map(|score| fixed(score, 1))
}

fn change(now: Option<f64>, before: Option<f64>) -> Option<f64> {
    shown(now.zip(before).map(|(now, before)| now - before))
}

#[derive(Serialize)]
struct AreaScore {
    slug: String,
    name: String,
    /// 0 to 5; between whole steps while a new season's focus arrives.
    focus: f64,
    /// Its share of the index, 0 to 1.
    share: f64,
    /// `base` and `extra` together. None without data.
    score: Option<f64>,
    base: Option<f64>,
    extra: Option<f64>,
    /// Against 30 days before.
    change: Option<f64>,
}

fn area_score(life: &Life, area: &Area, day: Day) -> AreaScore {
    let now = life.area(area.id, None, day);
    let before = life.area(area.id, None, day - CHANGE_DAYS);
    AreaScore {
        slug: area.slug.clone(),
        name: area.name.clone(),
        focus: fixed(life.focus(area.id, day), 2),
        share: fixed(life.share(area.id, day), 3),
        score: shown(now.map(|score| score.total())),
        base: shown(now.map(|score| score.base)),
        extra: shown(now.map(|score| score.extra)),
        change: change(
            now.map(|score| score.total()),
            before.map(|score| score.total()),
        ),
    }
}

#[derive(Serialize)]
struct Point {
    day: Day,
    index: Option<f64>,
    /// By slug.
    areas: BTreeMap<String, Option<f64>>,
}

fn point(life: &Life, day: Day) -> Point {
    let scores = life.day(day);
    let slug = |id: &i64| {
        let area = life.areas.iter().find(|area| area.id == *id);
        area.map(|area| area.slug.clone()).unwrap_or_default()
    };
    Point {
        day: scores.day,
        index: shown(scores.index),
        areas: scores
            .areas
            .iter()
            .map(|(id, score)| (slug(id), shown(*score)))
            .collect(),
    }
}

#[derive(Serialize)]
pub struct Prism {
    as_of: Day,
    /// The one `as_of` is in.
    season: Option<SeasonView>,
    /// Around 0 to 100; above when an area in focus gets more than you asked for.
    index: Option<f64>,
    change: Option<f64>,
    areas: Vec<AreaScore>,
    /// Slug of the area with the lowest score, of those that count.
    lowest: Option<String>,
    trend: Vec<Point>,
    energy: Energy,
    /// Habits, goals, and readings that count toward no area yet.
    unlinked: usize,
}

pub fn prism(store: &Store<'_>, today: Today, days: i32) -> Result<Prism> {
    let day = today.day;
    let first = day - (days - 1);
    let life = Life::load(store, today, first.min(day - CHANGE_DAYS))?;
    let areas: Vec<AreaScore> = life
        .areas_on(day)
        .map(|area| area_score(&life, area, day))
        .collect();
    let now = life.day(day).index;
    let lowest = areas
        .iter()
        .filter(|area| area.focus > 0.0)
        .filter_map(|area| Some((area, area.score?)))
        .min_by(|(_, a), (_, b)| a.total_cmp(b));
    Ok(Prism {
        as_of: day,
        season: (all(store, day)?.into_iter()).find(|season| season.state == SeasonState::Running),
        index: shown(now),
        change: change(now, life.day(day - CHANGE_DAYS).index),
        lowest: lowest.map(|(area, _)| area.slug.clone()),
        areas,
        trend: first.to(day).map(|day| point(&life, day)).collect(),
        energy: Body::load(store, day, day)?.energy(day),
        unlinked: (suggestions(store)?.iter())
            .filter(|thing| !thing.left_out)
            .count(),
    })
}

#[derive(Serialize)]
struct LinkScore {
    #[serde(flatten)]
    link: LinkView,
    /// Its share of the area, 0 to 1, by importance and what is left of it once it has ended.
    share: f64,
    score: Option<f64>,
    /// Finished, or stopped: it still counts, less every day.
    fading: bool,
}

#[derive(Serialize)]
struct SubAreaScore {
    id: i64,
    name: String,
    score: Option<f64>,
}

#[derive(Serialize)]
struct AreaDay {
    day: Day,
    score: Option<f64>,
}

#[derive(Serialize)]
struct AreaView {
    as_of: Day,
    area: AreaScore,
    archived: bool,
    links: Vec<LinkScore>,
    sub_areas: Vec<SubAreaScore>,
    trend: Vec<AreaDay>,
}

fn area_view(store: &Store<'_>, area: Area, today: Today, days: i32) -> Result<AreaView> {
    let day = today.day;
    let first = day - (days - 1);
    let life = Life::load(store, today, first.min(day - CHANGE_DAYS))?;
    let own: Vec<&AreaLink> = life
        .links
        .iter()
        .filter(|link| link.area_id == area.id)
        .collect();
    let weight = |link: &AreaLink| {
        let score = life.thing(link.id, day)?;
        Some(link.importance as f64 * score.kept)
    };
    let all = sum(own.iter().filter_map(|link| weight(link)));
    let links: Result<Vec<LinkScore>> = own
        .iter()
        .map(|link| {
            let score = life.thing(link.id, day);
            Ok(LinkScore {
                link: view(store, link)?,
                share: fixed(weight(link).map_or(0.0, |weight| weight / all), 3),
                score: shown(score.map(|score| score.total())),
                fading: score.is_some_and(|score| score.kept < 1.0),
            })
        })
        .collect();
    Ok(AreaView {
        as_of: day,
        archived: area.archived_at.is_some(),
        links: links?,
        sub_areas: sub_areas(store, area.id)?
            .into_iter()
            .map(|sub_area| SubAreaScore {
                score: shown(
                    life.area(area.id, Some(sub_area.id), day)
                        .map(|score| score.total()),
                ),
                id: sub_area.id,
                name: sub_area.name,
            })
            .collect(),
        trend: first
            .to(day)
            .map(|day| AreaDay {
                day,
                score: shown(life.area(area.id, None, day).map(|score| score.total())),
            })
            .collect(),
        area: area_score(&life, &area, day),
    })
}

/// A season's scores, from its first day to its last or today.
#[derive(Serialize)]
struct Compared {
    season: SeasonView,
    start: Point,
    end: Point,
    /// The average of its days.
    average: Option<f64>,
}

fn compared(store: &Store<'_>, today: Today) -> Result<Vec<Compared>> {
    let mut seasons = all(store, today.day)?;
    seasons.retain(|season| season.state != SeasonState::Upcoming);
    seasons.truncate(SEASONS_SHOWN);
    let first = seasons.last().map_or(today.day, |season| season.starts_on);
    let life = Life::load(store, today, first)?;
    let compare = |season: SeasonView| {
        let last = season.ends_on.min(today.day);
        let days = season.starts_on.to(last);
        let known: Vec<f64> = days.filter_map(|day| life.day(day).index).collect();
        Compared {
            start: point(&life, season.starts_on),
            end: point(&life, last),
            average: shown(mean(&known)),
            season,
        }
    };
    Ok(seasons.into_iter().map(compare).collect())
}

#[derive(Serialize)]
struct EnergyDay {
    day: Day,
    level: Option<f64>,
}

#[derive(Serialize)]
pub struct EnergyView {
    #[serde(flatten)]
    today: Energy,
    trend: Vec<EnergyDay>,
}

pub fn energy_view(store: &Store<'_>, day: Day, days: i32) -> Result<EnergyView> {
    let first = day - (days - 1);
    let body = Body::load(store, first, day)?;
    Ok(EnergyView {
        today: body.energy(day),
        trend: first
            .to(day)
            .map(|day| EnergyDay {
                day,
                level: body.energy(day).level,
            })
            .collect(),
    })
}
