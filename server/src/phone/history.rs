//! Your past from the Health app: its "Export All Health Data" file, read once.
//!
//! The file is a zip holding one XML document that can pass a gigabyte, so it is read as a
//! stream and nothing but the totals and the sleep pieces is held in memory.

use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{BufRead, BufReader};

use quick_xml::XmlVersion;
use quick_xml::events::{BytesStart, Event};
use zip::ZipArchive;

use super::nights::{Piece, PieceKind};
use super::read::{Reader, activity_name};
use crate::base::*;
use crate::db::*;
use crate::health::{Figure, Workout};

pub const NOT_HEALTH_EXPORT: &str =
    "This isn't a Health export. Choose the zip file the Health app made.";

const SLEEP: &str = "HKCategoryTypeIdentifierSleepAnalysis";
const SLEEP_VALUE: &str = "HKCategoryValueSleepAnalysis";
const ENERGY: &str = "HKQuantityTypeIdentifierActiveEnergyBurned";
const DISTANCE: &str = "HKQuantityTypeIdentifierDistance";
const ENERGY_UNITS: [(&str, f64); 3] = [("kcal", 1.0), ("Cal", 1.0), ("kJ", 1.0 / 4.184)];
const DISTANCE_UNITS: [(&str, f64); 3] = [("km", 1.0), ("mi", 1.609_344), ("m", 0.001)];

#[derive(Debug, Default)]
pub struct History {
    pub pieces: Vec<Piece>,
    pub figures: Vec<Figure>,
    pub workouts: Vec<Workout>,
    /// Records Atlas wanted but could not read.
    pub skipped: usize,
}

type Broken = Box<dyn std::error::Error>;

pub fn read(file: &File, reader: &Reader<'_>) -> Result<History> {
    match read_archive(file, reader) {
        Ok(Some(history)) => Ok(history),
        Ok(None) | Err(_) => Err(Error::invalid(NOT_HEALTH_EXPORT)),
    }
}

/// The export's name depends on the phone's language, so it is found by its first element (a
/// second XML file, for doctors, sits beside it).
fn read_archive(file: &File, reader: &Reader<'_>) -> std::result::Result<Option<History>, Broken> {
    let mut archive = ZipArchive::new(BufReader::new(file))?;
    let mut documents = Vec::new();
    for index in 0..archive.len() {
        let entry = archive.by_index_raw(index)?;
        if entry.name()?.to_lowercase().ends_with(".xml") {
            documents.push((Reverse(entry.size()), index));
        }
    }
    documents.sort_unstable();
    for (_, index) in documents {
        let document = BufReader::with_capacity(1 << 16, archive.by_index(index)?);
        if let Some(history) = read_document(document, reader)? {
            return Ok(Some(history));
        }
    }
    Ok(None)
}

/// None when the document is about something else.
fn read_document(
    document: impl BufRead,
    reader: &Reader<'_>,
) -> std::result::Result<Option<History>, Broken> {
    let mut xml = quick_xml::Reader::from_reader(document);
    let mut buffer = Vec::new();
    let mut found = Found::default();
    let mut depth = 0;
    loop {
        buffer.clear();
        let event = xml.read_event_into(&mut buffer)?;
        let (element, closed) = match &event {
            Event::Start(element) => (element, false),
            Event::Empty(element) => (element, true),
            Event::End(_) => {
                depth -= 1;
                match depth {
                    0 => return Ok(Some(found.finish())),
                    1 => found.end_workout(),
                    _ => {}
                }
                continue;
            }
            Event::Eof => return Err("the document is cut short".into()),
            _ => continue,
        };
        let element = Element(element);
        match (depth, element.0.name().as_ref()) {
            (0, b"HealthData") => {}
            (0, _) => return Ok(None),
            (1, b"Record") => found.record(&element, reader),
            (1, b"Workout") => {
                found.workout = Some(workout(&element, reader));
                if closed {
                    found.end_workout();
                }
            }
            (_, b"WorkoutStatistics") => found.statistics(&element),
            _ => {}
        }
        if !closed {
            depth += 1;
        }
    }
}

struct Element<'a>(&'a BytesStart<'a>);

/// What is wrong with a record. Only that something is matters: it is counted.
type Read<T> = std::result::Result<T, String>;

impl Element<'_> {
    fn get(&self, name: &str) -> Read<Option<String>> {
        let wrong = |error: &dyn std::fmt::Display| error.to_string();
        let found = self
            .0
            .try_get_attribute(name)
            .map_err(|error| wrong(&error))?;
        found
            .map(|found| {
                found
                    .normalized_value(XmlVersion::Implicit1_0)
                    .map(|text| text.into_owned())
                    .map_err(|error| wrong(&error))
            })
            .transpose()
    }

    fn text(&self, name: &str) -> Read<String> {
        self.get(name).map(Option::unwrap_or_default)
    }

    fn interval(&self, reader: &Reader<'_>) -> Read<(Instant, Instant)> {
        reader.interval(&self.text("startDate")?, &self.text("endDate")?)
    }

    /// `value` in Atlas's unit: none when it is zero, not there, or in an unknown unit.
    fn amount(&self, value: &str, unit: &str, units: &[(&str, f64)]) -> Read<Option<f64>> {
        let unit = self.text(unit)?;
        let factor = units.iter().find(|(known, _)| *known == unit);
        let (Some(value), Some((_, factor))) = (self.get(value)?, factor) else {
            return Ok(None);
        };
        Ok(Some(number(&value)? * factor).filter(|amount| *amount != 0.0))
    }
}

fn number(text: &str) -> Read<f64> {
    let number: Option<f64> = text.trim().parse().ok();
    number.ok_or_else(|| format!("{} is not a number", quoted(text)))
}

fn workout(element: &Element<'_>, reader: &Reader<'_>) -> Read<Workout> {
    let (started_at, ended_at) = element.interval(reader)?;
    let (energy, distance) = ("totalEnergyBurned", "totalDistance");
    Ok(Workout {
        activity: activity_name(&element.text("workoutActivityType")?)?,
        started_at,
        ended_at,
        energy_kcal: element.amount(energy, "totalEnergyBurnedUnit", &ENERGY_UNITS)?,
        distance_km: element.amount(distance, "totalDistanceUnit", &DISTANCE_UNITS)?,
    })
}

#[derive(Default)]
struct Found {
    history: History,
    /// What is counted through a day (steps, active minutes), from each source.
    counts: BTreeMap<(HealthKind, Day), BTreeMap<String, f64>>,
    /// The other figures, each reading with the moment it was taken, as text.
    readings: BTreeMap<(HealthKind, Day), Vec<(String, f64)>>,
    /// The one being read, until its element ends.
    workout: Option<Read<Workout>>,
}

impl Found {
    fn record(&mut self, element: &Element<'_>, reader: &Reader<'_>) {
        let kind = element.text("type").unwrap_or_default();
        let figure = match kind.as_str() {
            SLEEP => None,
            "HKQuantityTypeIdentifierStepCount" => Some(HealthKind::Steps),
            "HKQuantityTypeIdentifierRestingHeartRate" => Some(HealthKind::RestingHeartRate),
            "HKQuantityTypeIdentifierHeartRateVariabilitySDNN" => {
                Some(HealthKind::HeartRateVariability)
            }
            "HKQuantityTypeIdentifierBodyMass" => Some(HealthKind::Weight),
            "HKQuantityTypeIdentifierAppleExerciseTime" => Some(HealthKind::ActiveMinutes),
            "HKQuantityTypeIdentifierRespiratoryRate" => Some(HealthKind::BreathingRate),
            "HKQuantityTypeIdentifierOxygenSaturation" => Some(HealthKind::BloodOxygen),
            "HKQuantityTypeIdentifierAppleSleepingWristTemperature" => {
                Some(HealthKind::SkinTemperature)
            }
            _ => return,
        };
        let read = match figure {
            None => self.sleep(element, reader),
            Some(figure) => self.figure(element, figure),
        };
        if read.is_err() {
            self.history.skipped += 1;
        }
    }

    fn sleep(&mut self, element: &Element<'_>, reader: &Reader<'_>) -> Read<()> {
        let (started_at, ended_at) = element.interval(reader)?;
        let value = element.text("value")?;
        self.history.pieces.push(Piece {
            kind: PieceKind::read_code(value.strip_prefix(SLEEP_VALUE).unwrap_or(&value))?,
            started_at,
            ended_at,
            device: element.text("sourceName")?,
        });
        Ok(())
    }

    fn figure(&mut self, element: &Element<'_>, kind: HealthKind) -> Read<()> {
        // The wrist's temperature covers a whole night, which belongs to the day you woke up on.
        let moment = element.text(match kind {
            HealthKind::SkinTemperature => "endDate",
            _ => "startDate",
        })?;
        // The file writes the phone's local time, so its first ten letters are the day.
        let day = moment.get(..10).and_then(Day::parse).ok_or("no day")?;
        let unit = element.get("unit")?.filter(|unit| !unit.is_empty());
        let value = kind.convert(number(&element.text("value")?)?, unit.as_deref())?;
        if kind.is_counted() {
            let sources = self.counts.entry((kind, day)).or_default();
            *sources.entry(element.text("sourceName")?).or_default() += value;
        } else {
            let readings = self.readings.entry((kind, day)).or_default();
            readings.push((moment, value));
        }
        Ok(())
    }

    /// Newer files write a workout's energy and distance in elements inside it.
    fn statistics(&mut self, element: &Element<'_>) {
        let Some(Ok(workout)) = &mut self.workout else {
            return;
        };
        let mut read = || {
            let kind = element.text("type")?;
            if kind == ENERGY {
                workout.energy_kcal = element.amount("sum", "unit", &ENERGY_UNITS)?;
            } else if kind.starts_with(DISTANCE) {
                workout.distance_km = element.amount("sum", "unit", &DISTANCE_UNITS)?;
            }
            Ok(())
        };
        if let Err(why) = read() {
            self.workout = Some(Err(why));
        }
    }

    fn end_workout(&mut self) {
        match self.workout.take() {
            Some(Ok(workout)) => self.history.workouts.push(workout),
            Some(Err(_)) => self.history.skipped += 1,
            None => {}
        }
    }

    fn finish(self) -> History {
        let mut history = self.history;
        for ((kind, day), sources) in self.counts {
            // The watch and the phone both count the same walk, so the higher of the two is it.
            history.figures.push(Figure {
                kind,
                day,
                value: sources.into_values().fold(0.0, f64::max),
            });
        }
        for ((kind, day), readings) in self.readings {
            let last = readings
                .iter()
                .max_by(|one, other| one.0.cmp(&other.0).then(one.1.total_cmp(&other.1)));
            let value = match kind {
                HealthKind::Weight => last.map(|(_, value)| *value),
                _ => mean(&readings.iter().map(|(_, value)| *value).collect::<Vec<_>>()),
            };
            let figure = value.map(|value| Figure { kind, day, value });
            history.figures.extend(figure);
        }
        history
    }
}
