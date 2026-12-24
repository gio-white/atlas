//! Sleep from the phone: pieces joined into nights, and nights joined with the stored ones.

use std::cmp::Reverse;
use std::collections::HashMap;

use rusqlite::params;

use super::read::split_words;
use crate::base::*;
use crate::db::*;
use crate::sleep::{Stage, delete_night, delete_stages, read_stage};

/// Pieces of sleep further apart than this belong to different sleeps (a night and a nap).
const GAP_MINUTES: i64 = 120;

/// Apple's names for a piece of sleep.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PieceKind {
    Stage(SleepStage),
    /// Asleep, without a known stage.
    Asleep,
    InBed,
}

impl PieceKind {
    /// "Core", "REM", "In Bed", or "Asleep Deep". Apple's "core" sleep is Atlas's "light".
    pub fn read(text: &str) -> Result<Self, String> {
        let words = text.to_lowercase();
        let words: Vec<&str> = words
            .split(|letter: char| letter.is_whitespace() || letter == '_' || letter == '-')
            .filter(|word| !word.is_empty())
            .collect();
        Ok(match words[..] {
            ["awake"] => Self::Stage(SleepStage::Awake),
            ["rem"] | ["asleep", "rem"] => Self::Stage(SleepStage::Rem),
            ["core"] | ["asleep", "core"] => Self::Stage(SleepStage::Light),
            ["deep"] | ["asleep", "deep"] => Self::Stage(SleepStage::Deep),
            ["asleep"] | ["unspecified"] | ["asleep", "unspecified"] => Self::Asleep,
            ["in", "bed"] | ["inbed"] => Self::InBed,
            _ => return Err(format!("unknown sleep stage {}", quoted(text))),
        })
    }

    /// The end of Apple's code for it, such as `AsleepCore`.
    pub fn read_code(code: &str) -> Result<Self, String> {
        Self::read(&split_words(code))
    }
}

#[derive(Clone, Debug)]
pub struct Piece {
    pub kind: PieceKind,
    pub started_at: Instant,
    pub ended_at: Instant,
    pub device: String,
}

/// One sleep as Atlas stores it. Without `stages` only its start and end are known.
#[derive(Clone, Debug)]
pub struct Night {
    pub started_at: Instant,
    pub ended_at: Instant,
    pub stages: Vec<Stage>,
    pub device: String,
    /// False when the phone only knew you were in bed.
    pub asleep: bool,
}

impl Night {
    fn overlaps(&self, other: &Self) -> bool {
        self.started_at < other.ended_at && other.started_at < self.ended_at
    }

    fn same_facts(&self, other: &Self) -> bool {
        self.started_at == other.started_at
            && self.ended_at == other.ended_at
            && self.stages == other.stages
            && self.device == other.device
    }

    /// How much is known about it: stages beat plain sleep, which beats time in bed; then the
    /// longer one wins.
    fn detail(&self) -> (bool, bool, i64) {
        let long = |start: Instant, end: Instant| end.0 - start.0;
        let slept = if self.stages.is_empty() {
            long(self.started_at, self.ended_at)
        } else {
            let sleeping = self
                .stages
                .iter()
                .filter(|span| span.stage != SleepStage::Awake);
            sleeping
                .map(|span| long(span.started_at, span.ended_at))
                .sum()
        };
        (!self.stages.is_empty(), self.asleep, slept)
    }
}

// --- Rules -----------------------------------------------------------------------------------

/// The sleeps in `pieces`, oldest first. Each device's pieces are joined on their own; where two
/// devices saw the same sleep, the one that knows more about it is kept.
pub fn build(pieces: Vec<Piece>) -> Vec<Night> {
    let mut devices: Vec<Vec<Piece>> = Vec::new();
    let mut places: HashMap<String, usize> = HashMap::new();
    for piece in pieces {
        let place = *places.entry(piece.device.clone()).or_insert(devices.len());
        if place == devices.len() {
            devices.push(Vec::new());
        }
        devices[place].push(piece);
    }
    let sleeps = devices.into_iter().flat_map(clusters);
    let mut nights: Vec<Night> = sleeps.filter_map(|pieces| night(&pieces)).collect();
    nights.sort_by_key(|night| Reverse(night.detail()));
    // By their start: none of the kept overlap, so only the ones beside a night can.
    let mut kept: std::collections::BTreeMap<Instant, Night> = std::collections::BTreeMap::new();
    for night in nights {
        let before = kept.range(..night.ended_at).next_back();
        if !before.is_some_and(|(_, other)| other.overlaps(&night)) {
            kept.insert(night.started_at, night);
        }
    }
    kept.into_values().collect()
}

fn clusters(mut pieces: Vec<Piece>) -> Vec<Vec<Piece>> {
    pieces.sort_by_key(|piece| (piece.started_at, piece.ended_at));
    let mut clusters: Vec<Vec<Piece>> = Vec::new();
    let mut end = None;
    for piece in pieces {
        let last = end.unwrap_or(piece.ended_at).max(piece.ended_at);
        match (clusters.last_mut(), end) {
            (Some(cluster), Some(end)) if piece.started_at <= after_gap(end) => {
                cluster.push(piece);
            }
            _ => clusters.push(vec![piece]),
        }
        end = Some(last);
    }
    clusters
}

fn after_gap(end: Instant) -> Instant {
    end.plus_minutes(GAP_MINUTES)
}

/// One device's pieces of one sleep as a night.
fn night(pieces: &[Piece]) -> Option<Night> {
    let device = pieces.first()?.device.clone();
    let stages: Vec<Stage> = pieces
        .iter()
        .filter_map(|piece| match piece.kind {
            PieceKind::Stage(stage) => Some(Stage {
                stage,
                started_at: piece.started_at,
                ended_at: piece.ended_at,
            }),
            _ => None,
        })
        .collect();
    if stages.iter().any(|span| span.stage != SleepStage::Awake) {
        let stages = without_overlaps(stages);
        return Some(Night {
            started_at: stages.first()?.started_at,
            ended_at: stages.last()?.ended_at,
            stages,
            device,
            asleep: true,
        });
    }
    let asleep = pieces.iter().any(|piece| piece.kind == PieceKind::Asleep);
    let known = || {
        let known = pieces.iter();
        known.filter(move |piece| !asleep || piece.kind == PieceKind::Asleep)
    };
    Some(Night {
        started_at: known().map(|piece| piece.started_at).min()?,
        ended_at: known().map(|piece| piece.ended_at).max()?,
        stages: Vec::new(),
        device,
        asleep,
    })
}

/// In order, each stage starting no earlier than the one before it ended.
fn without_overlaps(mut stages: Vec<Stage>) -> Vec<Stage> {
    stages.sort_by_key(|span| (span.started_at, span.ended_at));
    let mut end = None;
    stages.retain_mut(|span| {
        span.started_at = span.started_at.max(end.unwrap_or(span.started_at));
        let left = span.ended_at > span.started_at;
        if left {
            end = Some(span.ended_at);
        }
        left
    });
    stages
}

fn same_sleep(one: &Night, other: &Night) -> bool {
    if one.device != other.device {
        return one.overlaps(other);
    }
    one.started_at <= after_gap(other.ended_at) && other.started_at <= after_gap(one.ended_at)
}

/// The night to keep when `arrived` is the same sleep as `stored`.
///
/// A delivery may hold only part of a night (its first day starts at midnight, or the watch had
/// not finished sending), so what it doesn't cover stays as stored. Between two devices, or a
/// night with stages and one without, the one that knows more wins.
fn merge(stored: &Night, arrived: Night) -> Night {
    if stored.device != arrived.device || stored.stages.is_empty() != arrived.stages.is_empty() {
        return if arrived.detail() >= stored.detail() {
            arrived
        } else {
            stored.clone()
        };
    }
    let mut stages = Vec::new();
    for span in &stored.stages {
        stages.push(Stage {
            ended_at: span.ended_at.min(arrived.started_at),
            ..*span
        });
        stages.push(Stage {
            started_at: span.started_at.max(arrived.ended_at),
            ..*span
        });
    }
    stages.retain(|span| span.ended_at > span.started_at);
    stages.extend(arrived.stages);
    Night {
        started_at: stored.started_at.min(arrived.started_at),
        ended_at: stored.ended_at.max(arrived.ended_at),
        stages: without_overlaps(stages),
        ..arrived
    }
}

// --- Storing ---------------------------------------------------------------------------------

/// Stores nights, joining each with the stored one it is part of. Returns how many are new or
/// changed.
pub fn keep(store: &Store<'_>, nights: Vec<Night>) -> Result<usize> {
    let mut changed = 0;
    for arrived in nights {
        // Joined ones can reach further than the one that arrived, but no other night is near.
        let known: Vec<(i64, Night)> = near(store, &arrived)?
            .into_iter()
            .filter(|(_, night)| same_sleep(night, &arrived))
            .collect();
        let mut result = arrived;
        for (_, night) in &known {
            result = merge(night, result);
        }
        if let [(_, night)] = &known[..]
            && night.same_facts(&result)
        {
            continue;
        }
        let mut known = known.into_iter().map(|(id, _)| id);
        let first = known.next();
        for id in known {
            delete_night(store, id)?;
        }
        save(store, first, result)?;
        changed += 1;
    }
    Ok(changed)
}

/// The phone's stored nights that could be the same sleep.
fn near(store: &Store<'_>, night: &Night) -> Result<Vec<(i64, Night)>> {
    let rows: Vec<SleepSession> = store.rows(
        "WHERE source = ? AND ended_at >= ? AND started_at <= ? ORDER BY started_at",
        params![
            Source::Phone,
            night.started_at.plus_minutes(-GAP_MINUTES),
            after_gap(night.ended_at)
        ],
    )?;
    rows.into_iter()
        .map(|row| {
            let stages = store.query(
                "SELECT stage, started_at, ended_at FROM sleep_session_stage
                 WHERE session_id = ? ORDER BY started_at",
                [row.id],
                read_stage,
            )?;
            let night = Night {
                started_at: row.started_at,
                ended_at: row.ended_at,
                stages,
                device: row.device.unwrap_or_default(),
                asleep: true,
            };
            Ok((row.id, night))
        })
        .collect()
}

/// Writes a night over the one with this id, or as a new one.
fn save(store: &Store<'_>, id: Option<i64>, night: Night) -> Result<()> {
    let mut row = match id {
        Some(id) => store.need(id)?,
        None => SleepSession {
            id: 0,
            started_at: night.started_at,
            ended_at: night.ended_at,
            occurred_on: store.day_of(night.ended_at),
            note: None,
            source: Source::Phone,
            created_at: store.now(),
            device: None,
        },
    };
    row.started_at = night.started_at;
    row.ended_at = night.ended_at;
    row.occurred_on = store.day_of(night.ended_at);
    row.device = Some(night.device).filter(|device| !device.is_empty());
    row.created_at = store.now();
    if row.id == 0 {
        store.insert(&mut row)?;
    } else {
        store.save(&row)?;
        delete_stages(store, row.id)?;
    }
    for span in night.stages {
        store.add(SleepSessionStage {
            id: 0,
            session_id: row.id,
            stage: span.stage,
            started_at: span.started_at,
            ended_at: span.ended_at,
        })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `start` and `end` in hours after midnight.
    fn piece(kind: &str, start: f64, end: f64) -> Piece {
        piece_of("Watch", kind, start, end)
    }

    fn piece_of(device: &str, kind: &str, start: f64, end: f64) -> Piece {
        let at = |hours: f64| Instant((hours * 3600.0) as i64 * 1_000_000);
        Piece {
            kind: PieceKind::read(kind).unwrap(),
            started_at: at(start),
            ended_at: at(end),
            device: device.into(),
        }
    }

    fn spans(night: &Night) -> Vec<(&'static str, f64, f64)> {
        let hours = |at: Instant| at.0 as f64 / 3.6e9;
        let spans = night.stages.iter();
        spans
            .map(|span| {
                (
                    span.stage.word(),
                    hours(span.started_at),
                    hours(span.ended_at),
                )
            })
            .collect()
    }

    fn one(pieces: Vec<Piece>) -> Night {
        let mut nights = build(pieces);
        assert_eq!(nights.len(), 1);
        nights.remove(0)
    }

    #[test]
    fn apples_names() {
        let light = PieceKind::Stage(SleepStage::Light);
        for (text, kind) in [
            ("Core", light),
            ("REM", PieceKind::Stage(SleepStage::Rem)),
            ("In Bed", PieceKind::InBed),
            ("in_bed", PieceKind::InBed),
            ("Asleep Unspecified", PieceKind::Asleep),
        ] {
            assert_eq!(PieceKind::read(text), Ok(kind), "{text}");
        }
        assert_eq!(PieceKind::read_code("AsleepCore"), Ok(light));
        assert!(
            PieceKind::read("Principale")
                .unwrap_err()
                .contains("Principale")
        );
    }

    #[test]
    fn a_night_and_a_nap_stay_apart() {
        let nights = build(vec![
            piece("core", 0.0, 6.0),
            piece("rem", 6.0, 7.0),
            piece("core", 14.0, 15.0),
            piece("awake", 7.0, 7.5),
        ]);
        assert_eq!(nights.len(), 2);
        let night = [("light", 0.0, 6.0), ("rem", 6.0, 7.0), ("awake", 7.0, 7.5)];
        assert_eq!(spans(&nights[0]), night);
        assert_eq!(spans(&nights[1]), [("light", 14.0, 15.0)]);
    }

    #[test]
    fn the_watch_wins_over_the_phone() {
        let night = one(vec![
            piece_of("iPhone", "in bed", -1.0, 8.0),
            piece("core", 0.0, 4.0),
            piece("deep", 4.0, 7.0),
        ]);
        assert_eq!(night.device, "Watch");
        assert_eq!(spans(&night), [("light", 0.0, 4.0), ("deep", 4.0, 7.0)]);
    }

    #[test]
    fn time_in_bed_alone_is_a_night_without_stages() {
        let night = one(vec![piece("in bed", 0.0, 3.0), piece("in bed", 3.5, 7.0)]);
        assert!(night.stages.is_empty() && !night.asleep);
        assert_eq!(minutes_between(night.started_at, night.ended_at), 420.0);
    }

    #[test]
    fn overlapping_stages_are_trimmed() {
        let night = one(vec![
            piece("core", 0.0, 4.0),
            piece("deep", 3.0, 5.0),
            piece("rem", 4.0, 4.5),
        ]);
        assert_eq!(spans(&night), [("light", 0.0, 4.0), ("deep", 4.0, 5.0)]);
    }

    #[test]
    fn part_of_a_night_never_shortens_the_stored_one() {
        let stored = one(vec![piece("core", -1.0, 3.0), piece("deep", 3.0, 6.0)]);
        let arrived = one(vec![piece("core", 2.0, 3.0), piece("rem", 3.0, 7.0)]);
        let merged = [("light", -1.0, 2.0), ("light", 2.0, 3.0), ("rem", 3.0, 7.0)];
        assert_eq!(spans(&merge(&stored, arrived)), merged);
    }

    #[test]
    fn a_night_with_stages_is_not_replaced_by_one_without() {
        let stored = one(vec![piece("core", 0.0, 6.0)]);
        let arrived = one(vec![piece_of("iPhone", "in bed", -1.0, 8.0)]);
        assert!(merge(&stored, arrived).same_facts(&stored));
    }
}
