//! What counts toward your areas, read from the rest of Atlas and turned into plain values for
//! `score`. One reading of it answers every figure of a view.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use super::score::{
    Ended, Fact, Facts, NORMAL_FOCUS, REACH, Rhythm, Score, Stretch, Thing, focus_on, index,
    stretches, together,
};
use crate::base::*;
use crate::db::*;
use crate::habits::{DayReason, DayStatus, Habits, Today, USUAL_SLEEP_GOAL, sleep_goal};
use crate::health::by_day;
use crate::quests::{Key, Kind, Quests};
use crate::screen::spells;
use crate::sleep::nights;

impl AreaReading {
    /// So much in so many days when you set nothing else.
    pub fn usual(self) -> (f64, i32) {
        match self {
            // Until a habit of yours says otherwise.
            Self::AsleepMinutes => (USUAL_SLEEP_GOAL, 1),
            Self::BadAppMinutes => (60.0, 1),
            Self::Steps => (8000.0, 1),
            Self::WorkoutMinutes => (150.0, 7),
        }
    }

    /// Whether the target is a limit.
    pub fn is_limit(self) -> bool {
        self == Self::BadAppMinutes
    }
}

/// Session minutes a goal asks for in a week when you set nothing else.
pub const GOAL_USUAL: (f64, i32) = (120.0, 7);

pub struct Life {
    /// By position, archived ones too.
    pub areas: Vec<Area>,
    pub links: Vec<AreaLink>,
    /// Per link, unless there is nothing to judge it by yet.
    pub things: HashMap<i64, Thing>,
    pub stretches: Vec<Stretch>,
    /// The day each archived area stopped counting.
    archived: HashMap<i64, Day>,
}

impl Life {
    /// Everything the scores of the days from `since` to `today` depend on.
    pub fn load(store: &Store<'_>, today: Today, since: Day) -> Result<Self> {
        let areas = areas(store)?;
        let links: Vec<AreaLink> = store.rows("ORDER BY importance DESC, id", [])?;
        let reader = Reader {
            store,
            today,
            real: store.today(),
            first: since - REACH,
        };
        let mut things = HashMap::new();
        reader.habits(&links, &mut things)?;
        reader.goals(&links, &mut things)?;
        reader.readings(&links, &mut things)?;
        let seasons = seasons(store)?;
        let planned = seasons.iter().map(|(season, focus)| {
            let focus = focus.iter().map(|(area, focus)| (*area, *focus as f64));
            (season.starts_on, season.days as i32, focus.collect())
        });
        Ok(Self {
            stretches: stretches(planned.collect()),
            archived: areas
                .iter()
                .filter_map(|area| Some((area.id, store.day_of(area.archived_at?))))
                .collect(),
            areas,
            links,
            things,
        })
    }

    pub fn focus(&self, area: i64, day: Day) -> f64 {
        focus_on(&self.stretches, area, day)
    }

    /// The areas that had not been archived by the end of a day.
    pub fn areas_on(&self, day: Day) -> impl Iterator<Item = &Area> {
        self.areas
            .iter()
            .filter(move |area| self.archived.get(&area.id).is_none_or(|end| *end > day))
    }

    /// An area's share of the index on a day.
    pub fn share(&self, area: i64, day: Day) -> f64 {
        let all = sum(self.areas_on(day).map(|area| self.focus(area.id, day)));
        match all > 0.0 {
            true => self.focus(area, day) / all,
            false => 0.0,
        }
    }

    pub fn thing(&self, link: i64, day: Day) -> Option<Score> {
        let thing = self.things.get(&link)?;
        thing.score(day, self.focus(thing.area, day))
    }

    /// The score of an area, or of the things in one of its sub-areas.
    pub fn area(&self, area: i64, sub_area: Option<i64>, day: Day) -> Option<Score> {
        let focus = self.focus(area, day);
        let things = self.links.iter().filter_map(|link| {
            let thing = self.things.get(&link.id)?;
            let wanted = thing.area == area && (sub_area.is_none() || thing.sub_area == sub_area);
            wanted.then(|| Some((thing.importance, thing.score(day, focus)?)))?
        });
        together(things)
    }

    pub fn day(&self, day: Day) -> DayScores {
        let scores: BTreeMap<i64, Option<f64>> = self
            .areas_on(day)
            .map(|area| (area.id, self.area(area.id, None, day).map(Score::total)))
            .collect();
        let weighed = scores
            .iter()
            .map(|(area, score)| (self.focus(*area, day), *score));
        DayScores {
            day,
            index: index(weighed),
            areas: scores,
        }
    }
}

pub struct DayScores {
    pub day: Day,
    pub index: Option<f64>,
    pub areas: BTreeMap<i64, Option<f64>>,
}

pub fn areas(store: &Store<'_>) -> Result<Vec<Area>> {
    store.rows("ORDER BY position, id", [])
}

/// Every season, the first one first, with its focus by area.
pub fn seasons(store: &Store<'_>) -> Result<Vec<(Season, HashMap<i64, i64>)>> {
    let mut focus: HashMap<i64, HashMap<i64, i64>> = HashMap::new();
    for row in store.rows::<SeasonFocus>("", [])? {
        let of_season = focus.entry(row.season_id).or_default();
        of_season.insert(row.area_id, row.focus);
    }
    let seasons: Vec<Season> = store.rows("ORDER BY starts_on", [])?;
    let with_focus = |season: Season| {
        let focus = focus.remove(&season.id).unwrap_or_default();
        (season, focus)
    };
    Ok(seasons.into_iter().map(with_focus).collect())
}

pub fn normal_focus() -> i64 {
    NORMAL_FOCUS as i64
}

struct Reader<'a> {
    store: &'a Store<'a>,
    today: Today,
    /// The day it really is, still going on.
    real: Day,
    first: Day,
}

impl Reader<'_> {
    /// Today, while more of it can still arrive.
    fn is_going_on(&self, day: Day) -> bool {
        day >= self.real
    }

    fn thing(&self, link: &AreaLink, start: Day, facts: Vec<Fact>, rhythms: Vec<Rhythm>) -> Thing {
        Thing {
            area: link.area_id,
            sub_area: link.sub_area_id,
            importance: link.importance as f64,
            start,
            facts: Facts {
                first: start.max(self.first),
                days: facts,
            },
            rhythms,
            at_most: false,
            extra: true,
            ended: None,
        }
    }

    fn habits(&self, links: &[AreaLink], things: &mut HashMap<i64, Thing>) -> Result<()> {
        let linked: BTreeSet<i64> = links.iter().filter_map(|link| link.habit_id).collect();
        let habits: Result<Vec<Habit>> = linked.iter().map(|id| self.store.need(*id)).collect();
        let habits = habits?;
        if habits.is_empty() {
            return Ok(());
        }
        let last = self.today.day;
        let habits = Habits::of(self.store, habits, last, Some(self.first))?;
        for (habit, judged) in habits.facts(self.today) {
            let start = habit.first_day;
            let fact = |day| {
                let result = judged.day(day);
                let unknown = matches!(
                    result.reason,
                    Some(DayReason::NoData | DayReason::DataIncomplete)
                );
                match result.status {
                    DayStatus::Done => Fact::open(1.0),
                    DayStatus::NotDone | DayStatus::Blank if !unknown => Fact::open(0.0),
                    // You did it all the same: it counts, though nothing was asked.
                    DayStatus::Frozen if judged.marks.get(&day) == Some(&MarkResult::Done) => {
                        Fact {
                            open: false,
                            value: 1.0,
                        }
                    }
                    _ => Fact::default(),
                }
            };
            let facts: Vec<Fact> = start.max(self.first).to(last).map(fact).collect();
            let own = judged.rules.iter().map(|rule| {
                let times = rule.times as f64;
                let (target, every, slots) = match (rule.period, &rule.weekdays) {
                    (Period::Day, Some(days)) => (days.len() as f64, 7, days.len() as i32),
                    (Period::Day, None) => (1.0, 1, 1),
                    (Period::Week, _) => (times, 7, 7),
                    (Period::Month, _) => (times, 30, 30),
                };
                Rhythm {
                    from: rule.starts_on,
                    target,
                    every,
                    slots,
                }
            });
            let own: Vec<Rhythm> = own.collect();
            for link in links.iter().filter(|link| link.habit_id == Some(habit.id)) {
                let rhythms = asked(link).map_or_else(|| own.clone(), |asked| vec![asked]);
                let mut thing = self.thing(link, start, facts.clone(), rhythms);
                thing.ended = habit.archived_at.map(|at| Ended {
                    day: self.store.day_of(at),
                    finished: false,
                });
                things.insert(link.id, thing);
            }
        }
        Ok(())
    }

    fn goals(&self, links: &[AreaLink], things: &mut HashMap<i64, Thing>) -> Result<()> {
        if links.iter().all(|link| link.goal_id.is_none()) {
            return Ok(());
        }
        let quests = Quests::load(self.store)?;
        let frozen: Vec<HabitFreeze> = self.store.rows("WHERE habit_id IS NULL", [])?;
        let is_frozen = |day: Day| {
            let holds = |freeze: &HabitFreeze| (freeze.start_on..=freeze.end_on).contains(&day);
            frozen.iter().any(holds)
        };
        for link in links {
            let Some(id) = link.goal_id else { continue };
            let goal: Goal = self.store.need(id)?;
            let mut minutes: HashMap<Day, f64> = HashMap::new();
            for Key(kind, id) in quests.at_or_under(Key(Kind::Goal, id)) {
                if kind != Kind::Task {
                    continue;
                }
                for session in quests.sessions(id) {
                    if session.status == BlockStatus::Completed {
                        let day = self.store.day_of(session.start_at);
                        *minutes.entry(day).or_default() += session.minutes();
                    }
                }
            }
            let made = self.store.day_of(goal.created_at);
            let start = minutes.keys().copied().min().unwrap_or(made).min(made);
            let fact = |day| {
                let value = minutes.get(&day).copied().unwrap_or(0.0);
                Fact {
                    open: !is_frozen(day) && (value > 0.0 || !self.is_going_on(day)),
                    value,
                }
            };
            let days = start.max(self.first).to(self.today.day);
            let (target, every) = GOAL_USUAL;
            let rhythm = asked(link).unwrap_or(Rhythm::new(target, every));
            let mut thing = self.thing(link, start, days.map(fact).collect(), vec![rhythm]);
            let ended = |at: Instant, finished| Ended {
                day: self.store.day_of(at),
                finished,
            };
            thing.ended = goal
                .completed_at
                .map(|at| ended(at, true))
                .or(goal.archived_at.map(|at| ended(at, false)));
            things.insert(link.id, thing);
        }
        Ok(())
    }

    fn readings(&self, links: &[AreaLink], things: &mut HashMap<i64, Thing>) -> Result<()> {
        for link in links {
            let Some(reading) = link.reading else {
                continue;
            };
            let known = self.reading(reading)?;
            let Some(start) = known.keys().next().copied() else {
                continue;
            };
            let fact = |day| known.get(&day).copied().map(Fact::open).unwrap_or_default();
            let days = start.to(self.today.day);
            let rhythms = match (asked(link), reading) {
                (Some(asked), _) => vec![asked],
                (None, AreaReading::AsleepMinutes) => sleep_goal(self.store)?
                    .since()
                    .map(|(from, minutes)| Rhythm {
                        from,
                        ..Rhythm::new(minutes, 1)
                    })
                    .collect(),
                (None, reading) => {
                    let (target, every) = reading.usual();
                    vec![Rhythm::new(target, every)]
                }
            };
            let mut thing = self.thing(link, start, days.map(fact).collect(), rhythms);
            thing.at_most = reading.is_limit();
            // Sleeping longer than you need is not an achievement.
            thing.extra = reading != AreaReading::AsleepMinutes;
            things.insert(link.id, thing);
        }
        Ok(())
    }

    /// The days a reading is known for, and its value on each.
    fn reading(&self, reading: AreaReading) -> Result<BTreeMap<Day, f64>> {
        let (first, last) = (self.first, self.today.day);
        let mut known: BTreeMap<Day, f64> = match reading {
            // A night is over by the time it arrives, so today's counts.
            AreaReading::AsleepMinutes => {
                let nights = nights(self.store, first, last)?;
                return Ok(nights
                    .into_iter()
                    .map(|(day, night)| (day, night.asleep_minutes))
                    .collect());
            }
            AreaReading::Steps => by_day(self.store, HealthKind::Steps, first, last)?,
            AreaReading::WorkoutMinutes => {
                let workouts: Vec<HealthWorkout> = self.store.rows(
                    "WHERE occurred_on BETWEEN ? AND ? ORDER BY started_at, id",
                    [first, last],
                )?;
                // From the first workout on, a day with steps and no workout had none.
                let since = workouts.first().map_or(last + 1, |first| first.occurred_on);
                let steps = by_day(self.store, HealthKind::Steps, since, last)?;
                let mut known: BTreeMap<Day, f64> =
                    steps.into_keys().map(|day| (day, 0.0)).collect();
                for workout in workouts {
                    let minutes = minutes_between(workout.started_at, workout.ended_at);
                    *known.entry(workout.occurred_on).or_default() += minutes;
                }
                known
            }
            AreaReading::BadAppMinutes => {
                let mut known = BTreeMap::new();
                for spell in spells(self.store, first, last)? {
                    let bad = spell.app.judgment == ScreenJudgment::Waste;
                    for (day, minutes) in &spell.days {
                        if (first..=last).contains(day) {
                            *known.entry(*day).or_default() += if bad { *minutes } else { 0.0 };
                        }
                    }
                }
                known
            }
        };
        known.retain(|day, _| !self.is_going_on(*day));
        Ok(known)
    }
}

/// The rhythm you set on a link, if you did.
fn asked(link: &AreaLink) -> Option<Rhythm> {
    let (target, every) = link.target.zip(link.every_days)?;
    Some(Rhythm::new(target, every as i32))
}
