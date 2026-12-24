//! Daily figures and workouts from Apple Health. They arrive from your iPhone (`phone`) or in
//! an import. docs/domain/phone.md

use std::collections::HashMap;
use std::hash::Hash;

use crate::base::*;
use crate::db::*;

#[derive(Clone, Debug)]
pub struct Figure {
    pub kind: HealthKind,
    pub day: Day,
    pub value: f64,
}

#[derive(Clone, Debug)]
pub struct Workout {
    pub activity: String,
    pub started_at: Instant,
    pub ended_at: Instant,
    pub energy_kcal: Option<f64>,
    pub distance_km: Option<f64>,
}

impl HealthKind {
    /// The unit Atlas keeps it in.
    pub fn unit(self) -> &'static str {
        self.units()[0].0
    }

    /// The units it may arrive in, and what each is worth in Atlas's own, which is the first.
    fn units(self) -> &'static [(&'static str, f64)] {
        match self {
            Self::Steps => &[("count", 1.0), ("steps", 1.0)],
            Self::RestingHeartRate => &[("bpm", 1.0), ("count/min", 1.0)],
            Self::HeartRateVariability => &[("ms", 1.0), ("s", 1000.0)],
            Self::Weight => &[
                ("kg", 1.0),
                ("g", 0.001),
                ("lb", 0.453_592_37),
                ("st", 6.350_293_18),
            ],
        }
    }

    /// `value` in Atlas's unit, or why it can't be.
    pub fn convert(self, value: f64, unit: Option<&str>) -> Result<f64, String> {
        let name = unit.unwrap_or(self.unit()).trim().to_lowercase();
        let known = self.units().iter().find(|(known, _)| *known == name);
        let Some((_, factor)) = known else {
            let unit = quoted(unit.unwrap_or_default());
            return Err(format!("unknown unit {unit} for {self}"));
        };
        if !value.is_finite() || value < 0.0 || (value == 0.0 && self != Self::Steps) {
            return Err(format!("{value:?} is not a possible value for {self}"));
        }
        Ok(value * factor)
    }
}

/// Each key once, where it first came, with the last value given for it.
pub fn last_of_each<K: Clone + Eq + Hash, V>(items: impl IntoIterator<Item = (K, V)>) -> Vec<V> {
    let mut places: HashMap<K, usize> = HashMap::new();
    let mut kept = Vec::new();
    for (key, value) in items {
        match places.get(&key) {
            Some(place) => kept[*place] = value,
            None => {
                places.insert(key, kept.len());
                kept.push(value);
            }
        }
    }
    kept
}

/// Keeps one value per kind and day: the newest to arrive, or the one already there unless
/// `overwrite`. Returns how many are new or changed.
pub fn keep_figures(store: &Store<'_>, figures: Vec<Figure>, overwrite: bool) -> Result<usize> {
    let mut changed = 0;
    for figure in last_of_each(
        figures
            .into_iter()
            .map(|figure| ((figure.kind, figure.day), figure)),
    ) {
        let known: Option<HealthDay> = store.first(
            "WHERE kind = ? AND day = ?",
            rusqlite::params![figure.kind, figure.day],
        )?;
        if let Some(known) = &known
            && (known.value == figure.value || !overwrite)
        {
            continue;
        }
        let row = HealthDay {
            id: known.as_ref().map_or(0, |known| known.id),
            kind: figure.kind,
            day: figure.day,
            value: figure.value,
            updated_at: store.now(),
        };
        match known {
            Some(_) => store.save(&row)?,
            None => {
                store.add(row)?;
            }
        }
        changed += 1;
    }
    Ok(changed)
}

/// Keeps each workout once, known by its start and activity. Returns how many are new or
/// changed.
pub fn keep_workouts(store: &Store<'_>, workouts: Vec<Workout>) -> Result<usize> {
    let mut changed = 0;
    for workout in last_of_each(
        workouts
            .into_iter()
            .map(|workout| ((workout.started_at, workout.activity.clone()), workout)),
    ) {
        let known: Option<HealthWorkout> = store.first(
            "WHERE started_at = ? AND activity = ?",
            rusqlite::params![workout.started_at, workout.activity],
        )?;
        if known.as_ref().is_some_and(|known| {
            known.ended_at == workout.ended_at
                && known.energy_kcal == workout.energy_kcal
                && known.distance_km == workout.distance_km
        }) {
            continue;
        }
        let row = HealthWorkout {
            id: known.as_ref().map_or(0, |known| known.id),
            occurred_on: store.day_of(workout.started_at),
            activity: workout.activity,
            started_at: workout.started_at,
            ended_at: workout.ended_at,
            energy_kcal: workout.energy_kcal,
            distance_km: workout.distance_km,
            updated_at: store.now(),
        };
        match known {
            Some(_) => store.save(&row)?,
            None => {
                store.add(row)?;
            }
        }
        changed += 1;
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_are_kept_in_one_unit() {
        let pounds = HealthKind::Weight.convert(100.0, Some(" LB ")).unwrap();
        assert!((pounds - 45.359).abs() < 0.001);
        assert_eq!(HealthKind::Steps.convert(0.0, None), Ok(0.0));
        for (kind, value, unit) in [
            (HealthKind::Weight, 0.0, Some("kg")),
            (HealthKind::Weight, 70.0, Some("bananas")),
            (HealthKind::Steps, f64::NAN, None),
            (HealthKind::Steps, -1.0, None),
        ] {
            assert!(kind.convert(value, unit).is_err(), "{kind} {value}");
        }
    }

    #[test]
    fn the_last_value_takes_the_first_place() {
        let kept = last_of_each([("a", 1), ("b", 2), ("a", 3)]);
        assert_eq!(kept, [3, 2]);
    }
}
