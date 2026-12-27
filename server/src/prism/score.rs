//! How what you do becomes scores (docs/domain/prism.md). Pure: everything is worked out from
//! one value per thing and day, the links, and the seasons.
//!
//! An effect lasts and fades. What you do often is an average in which older days weigh less and
//! less; what you do rarely slips slowly from the last time; a finished goal weighs less every
//! day. So a score never jumps because a week or a season ends.

use std::collections::HashMap;

use crate::base::*;

/// The focus of an area nobody chose anything for.
pub const NORMAL_FOCUS: f64 = 3.0;
/// Things done less often than this are judged by the last time, not by an average.
pub const REGULAR_DAYS: i32 = 30;
/// The days a new season's focus takes to arrive.
const GLIDE_DAYS: f64 = 30.0;
/// How long a finished goal, or something you stopped, takes to count half.
const ENDED_HALF_LIFE: f64 = 30.0;
/// Under this share of its weight, something that ended no longer counts at all.
const GONE: f64 = 0.01;
/// Half-lives after which a day no longer matters.
const HALF_LIVES: i32 = 6;
/// The most that extra effort adds, by focus from 0 to 5.
const EXTRA: [f64; 6] = [0.0, 4.0, 8.0, 15.0, 30.0, 50.0];

/// Days until a result counts half: two turns of its rhythm, at least 30.
fn half_life(every: i32) -> i32 {
    (2 * every).max(30)
}

/// How far back a score of one day can depend on.
pub const REACH: i32 = 2 * 365;

/// One day of a thing. A closed one asks for nothing: it is frozen, off, or not known.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Fact {
    pub open: bool,
    pub value: f64,
}

impl Fact {
    pub fn open(value: f64) -> Self {
        Self { open: true, value }
    }
}

/// A thing's days from `first` on. A day outside them is closed.
#[derive(Clone, Debug)]
pub struct Facts {
    pub first: Day,
    pub days: Vec<Fact>,
}

impl Facts {
    fn on(&self, day: Day) -> Fact {
        usize::try_from(day - self.first)
            .ok()
            .and_then(|at| self.days.get(at).copied())
            .unwrap_or_default()
    }
}

/// So much in so many days, from a day on.
#[derive(Clone, Copy, Debug)]
pub struct Rhythm {
    pub from: Day,
    pub target: f64,
    pub every: i32,
    /// How many of a turn's days can count: fewer than `every` when it is due on chosen weekdays.
    pub slots: i32,
}

impl Rhythm {
    pub fn new(target: f64, every: i32) -> Self {
        Self {
            from: Day(i32::MIN),
            target,
            every,
            slots: every,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Ended {
    pub day: Day,
    /// Finished counts as fully done; anything else keeps the score it had.
    pub finished: bool,
}

/// Something that counts toward an area.
#[derive(Clone, Debug)]
pub struct Thing {
    pub area: i64,
    pub sub_area: Option<i64>,
    pub importance: f64,
    pub start: Day,
    pub facts: Facts,
    /// At least one, by `from`.
    pub rhythms: Vec<Rhythm>,
    /// The target is a limit: less is better.
    pub at_most: bool,
    /// More than the target helps.
    pub extra: bool,
    pub ended: Option<Ended>,
}

/// `base` is 0 to 100, `extra` what comes on top.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Score {
    pub base: f64,
    pub extra: f64,
    /// The share of its weight that is left, below 1 once it has ended.
    pub kept: f64,
}

impl Score {
    pub fn total(self) -> f64 {
        self.base + self.extra
    }
}

fn fade(days: i32, half_life: f64) -> f64 {
    0.5_f64.powf(f64::from(days) / half_life)
}

/// The most that extra effort adds at a focus between whole steps.
fn most_extra(focus: f64) -> f64 {
    let low = focus.clamp(0.0, 5.0).floor();
    let at = |step: f64| EXTRA.get(step as usize).copied().unwrap_or(EXTRA[5]);
    at(low) + (at(low + 1.0) - at(low)) * (focus.clamp(0.0, 5.0) - low)
}

impl Thing {
    fn rhythm_on(&self, day: Day) -> Option<&Rhythm> {
        let known = self.rhythms.iter().rev().find(|rhythm| rhythm.from <= day);
        known.or(self.rhythms.first())
    }

    /// None before it starts, long after it ended, and when nothing is known.
    pub fn score(&self, day: Day, focus: f64) -> Option<Score> {
        match self.ended.filter(|ended| ended.day <= day) {
            None => self.live(day, focus),
            Some(ended) => {
                let kept = fade(day - ended.day, ENDED_HALF_LIFE);
                if kept < GONE {
                    return None;
                }
                if ended.finished {
                    return Some(Score {
                        base: 100.0,
                        extra: 0.0,
                        kept,
                    });
                }
                self.live(ended.day, focus)
                    .map(|last| Score { kept, ..last })
            }
        }
    }

    fn live(&self, day: Day, focus: f64) -> Option<Score> {
        if day < self.start {
            return None;
        }
        let every = self.rhythm_on(day)?.every;
        if every > REGULAR_DAYS {
            self.rare(day, every)
        } else {
            self.regular(day, focus)
        }
    }

    /// 100 on the day, 94 half a turn later, 75 when it is due again, 0 after two turns.
    fn rare(&self, day: Day, every: i32) -> Option<Score> {
        let span = 2 * every;
        let last = (day - span)
            .max(self.start)
            .to(day)
            .rev()
            .find(|day| self.facts.on(*day).value > 0.0);
        let base = match last {
            Some(last) => 100.0 * (1.0 - (f64::from(day - last) / f64::from(span)).powi(2)),
            // It has one turn to happen before not having happened counts.
            None if day - self.start < every => return None,
            None => 0.0,
        };
        Some(Score {
            base,
            extra: 0.0,
            kept: 1.0,
        })
    }

    fn regular(&self, day: Day, focus: f64) -> Option<Score> {
        // Its first turn has to end before it says anything.
        if day - self.start < self.rhythm_on(day)?.every - 1 {
            return None;
        }
        let (mut base, mut over, mut weight) = (0.0, 0.0, 0.0);
        let mut end = day;
        while end >= self.start {
            let rhythm = self.rhythm_on(end)?;
            let half_life = half_life(rhythm.every);
            if day - end >= HALF_LIVES * half_life {
                break;
            }
            let (mut open, mut done) = (0, 0.0);
            for day in (end - (rhythm.every - 1)).max(self.start).to(end) {
                let fact = self.facts.on(day);
                open += i32::from(fact.open);
                done += fact.value;
            }
            if open > 0 {
                // A turn with half its days open asks for half, and counts half.
                let part = f64::from(open) / f64::from(rhythm.slots);
                let target = rhythm.target * part;
                let share = fade(day - end, f64::from(half_life)) * part;
                weight += share;
                base += share
                    * match self.at_most {
                        true if done <= target => 1.0,
                        true => target / done,
                        false => (done / target).min(1.0),
                    };
                if self.extra && !self.at_most {
                    over += share * (done / rhythm.target - 1.0).max(0.0);
                }
            }
            end = end - rhythm.every;
        }
        if weight == 0.0 {
            return None;
        }
        let base = base / weight;
        // The first bit of extra adds the most.
        let extra = most_extra(focus) * (1.0 - (-2.0 * over / weight).exp());
        Some(Score {
            base: 100.0 * base,
            extra: extra * base,
            kept: 1.0,
        })
    }
}

/// The scores of an area's things as one, each by its importance. None when none has a score.
pub fn together(scores: impl IntoIterator<Item = (f64, Score)>) -> Option<Score> {
    let (mut base, mut extra, mut weight, mut full) = (0.0, 0.0, 0.0, 0.0);
    let mut live = false;
    for (importance, score) in scores {
        let share = importance * score.kept;
        base += share * score.base;
        extra += share * score.extra;
        weight += share;
        full += importance;
        live |= score.kept == 1.0;
    }
    // With only ended things left there is nothing for them to fade into, so the score fades.
    let by = if live { weight } else { full };
    (weight > 0.0).then(|| Score {
        base: base / by,
        extra: extra / by,
        kept: 1.0,
    })
}

/// Days with one focus. `None` for an area is the normal one.
#[derive(Clone, Debug)]
pub struct Stretch {
    pub from: Day,
    pub to: Day,
    /// By area.
    pub focus: HashMap<i64, f64>,
}

/// Seasons as they came: each from a day, for so many days, and its focus by area.
pub type Planned = (Day, i32, HashMap<i64, f64>);

/// The seasons in order, each cut short by the next, with the days between them balanced.
pub fn stretches(mut seasons: Vec<Planned>) -> Vec<Stretch> {
    seasons.sort_by_key(|(from, ..)| *from);
    let starts: Vec<Day> = seasons.iter().skip(1).map(|(from, ..)| *from).collect();
    let mut found = Vec::new();
    for (at, (from, days, focus)) in seasons.into_iter().enumerate() {
        let next = starts.get(at).copied();
        let last = from + (days - 1);
        let to = next.map_or(last, |next| last.min(next - 1));
        found.push(Stretch { from, to, focus });
        if next.is_none_or(|next| next > to + 1) {
            found.push(Stretch {
                from: to + 1,
                to: next.map_or(Day(i32::MAX), |next| next - 1),
                focus: HashMap::new(),
            });
        }
    }
    found
}

/// An area's focus on a day. A new one arrives over its first 30 days, so the index does not jump
/// when a season changes.
pub fn focus_on(stretches: &[Stretch], area: i64, day: Day) -> f64 {
    let passed = stretches.iter().take_while(|stretch| stretch.from <= day);
    passed.fold(NORMAL_FOCUS, |before, stretch| {
        let aim = stretch.focus.get(&area).copied().unwrap_or(NORMAL_FOCUS);
        let gone = day.min(stretch.to) - stretch.from + 1;
        let arrived = (f64::from(gone) / GLIDE_DAYS).min(1.0);
        before + (aim - before) * arrived
    })
}

/// The average of the areas' scores by their focus: `(focus, score)`. None when no area that
/// counts has one.
pub fn index(areas: impl IntoIterator<Item = (f64, Option<f64>)>) -> Option<f64> {
    let (mut total, mut weight) = (0.0, 0.0);
    for (focus, score) in areas {
        if let Some(score) = score {
            total += focus * score;
            weight += focus;
        }
    }
    (weight > 0.0).then(|| total / weight)
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: Day = Day(20_000);

    /// A thing with a value on each of its days.
    fn thing(target: f64, every: i32, days: impl IntoIterator<Item = f64>) -> Thing {
        Thing {
            area: 1,
            sub_area: None,
            importance: 3.0,
            start: START,
            facts: Facts {
                first: START,
                days: days.into_iter().map(Fact::open).collect(),
            },
            rhythms: vec![Rhythm::new(target, every)],
            at_most: false,
            extra: true,
            ended: None,
        }
    }

    /// Done on day 0 of every `every`, `times` over.
    fn once_every(every: usize, days: usize) -> impl Iterator<Item = f64> {
        (0..days).map(move |day| if day % every == 0 { 1.0 } else { 0.0 })
    }

    fn close(is: f64, wanted: f64) {
        assert!((is - wanted).abs() < 0.05, "{is} is not {wanted}");
    }

    #[test]
    fn kept_is_100_and_never_done_is_0() {
        let kept = thing(1.0, 7, once_every(7, 140));
        let score = kept.score(START + 139, 3.0).unwrap();
        close(score.base, 100.0);
        close(score.extra, 0.0);
        let never = thing(1.0, 7, [0.0; 140]);
        assert_eq!(never.score(START + 139, 5.0).unwrap().total(), 0.0);
        assert_eq!(never.score(START - 1, 5.0), None);
        assert_eq!(never.score(START + 5, 5.0), None);
    }

    #[test]
    fn a_result_fades_by_half_in_a_month() {
        // A month kept after a month missed: the kept one weighs twice the other.
        let days = [vec![0.0; 180], vec![1.0; 30]].concat();
        let score = thing(1.0, 1, days).score(START + 209, 3.0).unwrap();
        close(score.base, 50.8);
    }

    #[test]
    fn closed_days_neither_help_nor_hurt() {
        let mut habit = thing(1.0, 1, [1.0; 60]);
        habit.facts.days[20..40].fill(Fact::default());
        close(habit.score(START + 59, 3.0).unwrap().base, 100.0);
        let unknown = Thing {
            facts: Facts {
                first: START,
                days: vec![],
            },
            ..habit
        };
        assert_eq!(unknown.score(START + 59, 3.0), None);
    }

    #[test]
    fn extra_goes_past_100_and_most_where_the_focus_is() {
        let more = thing(1.0, 1, [2.0; 60]);
        let at = |focus| more.score(START + 59, focus).unwrap().total();
        close(at(5.0), 100.0 + 50.0 * (1.0 - (-2.0_f64).exp()));
        assert!(at(5.0) > at(4.0) && at(4.0) > at(3.0) && at(1.0) < 104.0);
        close(at(0.0), 100.0);
        // Twice as much again adds less than the first time.
        let most = thing(1.0, 1, [4.0; 60]).score(START + 59, 5.0).unwrap();
        assert!(most.total() - at(5.0) < at(5.0) - 100.0);
    }

    #[test]
    fn a_limit_is_kept_below_and_lost_above() {
        let limit = |minutes| Thing {
            at_most: true,
            ..thing(60.0, 1, [minutes; 40])
        };
        let at = |minutes| limit(minutes).score(START + 39, 5.0).unwrap().total();
        close(at(0.0), 100.0);
        close(at(60.0), 100.0);
        close(at(120.0), 50.0);
    }

    #[test]
    fn chosen_weekdays_ask_only_for_those_days() {
        // Five days on, two off, one of the five missed.
        let mut habit = thing(5.0, 7, [1.0; 70]);
        habit.rhythms[0].slots = 5;
        for (at, fact) in habit.facts.days.iter_mut().enumerate() {
            match at % 7 {
                0 => fact.value = 0.0,
                5 | 6 => *fact = Fact::default(),
                _ => {}
            }
        }
        close(habit.score(START + 69, 3.0).unwrap().total(), 80.0);
    }

    #[test]
    fn a_rare_thing_slips_slowly_and_comes_back_at_once() {
        let mut days = vec![0.0; 300];
        days[0] = 1.0;
        days[200] = 1.0;
        let trip = thing(1.0, 90, days);
        let at = |day| trip.score(START + day, 5.0).unwrap().total();
        close(at(0), 100.0);
        close(at(45), 93.75);
        close(at(90), 75.0);
        close(at(180), 0.0);
        close(at(199), 0.0);
        close(at(200), 100.0);
        // One that never happened has a turn to happen first.
        let never = thing(1.0, 90, [0.0; 100]);
        assert_eq!(never.score(START + 89, 5.0), None);
        close(never.score(START + 90, 5.0).unwrap().total(), 0.0);
    }

    #[test]
    fn a_finished_goal_lifts_its_area_and_fades() {
        let half = thing(2.0, 1, [1.0; 400]);
        let goal = Thing {
            ended: Some(Ended {
                day: START + 100,
                finished: true,
            }),
            ..thing(1.0, 7, [0.0; 101])
        };
        let area = |day| {
            let of = |thing: &Thing| Some((thing.importance, thing.score(START + day, 3.0)?));
            together([of(&half), of(&goal)].into_iter().flatten()).unwrap()
        };
        close(area(99).base, 25.0);
        close(area(100).base, 75.0);
        close(area(130).base, 66.7);
        close(area(399).base, 50.0);
        // Alone, the score itself fades instead of staying at 100.
        let alone = |day| {
            goal.score(START + day, 3.0)
                .and_then(|score| together([(3.0, score)]))
        };
        close(alone(130).unwrap().base, 50.0);
        assert_eq!(alone(399), None);
    }

    #[test]
    fn a_season_arrives_without_a_jump_and_leaves_the_same_way() {
        let focus = |area, value| HashMap::from([(area, value)]);
        let seasons = stretches(vec![
            (START, 90, focus(1, 5.0)),
            (START + 60, 90, focus(2, 5.0)),
        ]);
        let at = |area, day| focus_on(&seasons, area, START + day);
        close(at(1, -1), 3.0);
        close(at(1, 14), 4.0);
        close(at(1, 59), 5.0);
        // The next season cuts the first one short.
        close(at(1, 74), 4.0);
        close(at(2, 89), 5.0);
        close(at(2, 149), 5.0);
        close(at(2, 164), 4.0);
        close(at(2, 400), 3.0);
        assert!(at(1, 60) > 4.9);
    }

    #[test]
    fn the_index_weighs_by_focus_and_leaves_out_what_is_not_known() {
        assert_eq!(index([(5.0, Some(100.0)), (0.0, Some(0.0))]), Some(100.0));
        assert_eq!(index([(3.0, Some(80.0)), (1.0, Some(40.0))]), Some(70.0));
        assert_eq!(index([(5.0, None), (1.0, Some(40.0))]), Some(40.0));
        assert_eq!(index([(5.0, None)]), None);
    }
}
