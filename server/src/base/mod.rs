//! The small tools every feature is written with: dates and instants, names stored and sent as
//! words, reading requests, writing answers, and rows. Nothing here knows what Atlas tracks.

mod error;
mod input;
mod instant;
mod json_text;
mod names;
mod numbers;
mod reply;
mod store;
mod text;

pub use error::{Error, Result};
pub use input::{Field, Fields, Issue, Request, Value, column};
pub use instant::{Day, Instant, MINUTES_A_DAY, Period, TimeText, minutes_between};
pub use json_text::{Blob, Json, pretty};
pub(crate) use names::names;
pub use numbers::{fixed, mean, rounded, sum};
pub use reply::{Reply, created, empty, json, raw_json};
pub(crate) use store::table;
pub use store::{Clock, Row, Store, Table, local_day, local_instant};
pub use text::{clean, display_name, normalize_slug, quoted, random, slug_from_name, spaced};
