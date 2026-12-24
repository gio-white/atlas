//! What can go wrong while answering, and the status each one is sent with.

use std::fmt::{self, Display};

use super::{Issue, quoted};

pub type Result<T, E = Error> = std::result::Result<T, E>;

#[derive(Debug)]
pub enum Error {
    /// 404: nothing has this id or slug.
    NotFound(String),
    /// 409: valid, but it clashes with what is there now.
    Conflict(String),
    /// 400: a rule of Atlas's was broken.
    Invalid(String),
    /// 502: a service Atlas depends on (a link preview, Google) could not be read.
    Upstream(String),
    /// 422: the request itself could not be read.
    Request(Issue),
    /// 500: the database refused.
    Database(rusqlite::Error),
    /// Any other status, with its words.
    Status(u16, String),
}

impl Error {
    pub fn invalid(words: impl Into<String>) -> Self {
        Self::Invalid(words.into())
    }

    pub fn conflict(words: impl Into<String>) -> Self {
        Self::Conflict(words.into())
    }

    pub fn no_id(entity: &str, id: i64) -> Self {
        Self::NotFound(format!("{entity} {id} not found"))
    }

    pub fn no_slug(entity: &str, slug: &str) -> Self {
        Self::NotFound(format!("{entity} {} not found", quoted(slug)))
    }

    pub fn exists(entity: &str, slug: &str) -> Self {
        Self::Conflict(format!("{entity} {} already exists", quoted(slug)))
    }

    pub fn status(&self) -> u16 {
        match self {
            Self::NotFound(_) => 404,
            Self::Conflict(_) => 409,
            Self::Invalid(_) => 400,
            Self::Upstream(_) => 502,
            Self::Request(_) => 422,
            Self::Database(error) if changed_meanwhile(error) => 409,
            Self::Database(_) => 500,
            Self::Status(status, _) => *status,
        }
    }
}

/// The rules checked first and the database still refused: something it needs is gone, or what
/// it adds is there already.
fn changed_meanwhile(error: &rusqlite::Error) -> bool {
    error.sqlite_error_code() == Some(rusqlite::ErrorCode::ConstraintViolation)
}

impl Display for Error {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound(words)
            | Self::Conflict(words)
            | Self::Invalid(words)
            | Self::Upstream(words)
            | Self::Status(_, words) => out.write_str(words),
            Self::Request(issue) => write!(out, "{}: {}", issue.at.join("."), issue.words),
            Self::Database(error) if changed_meanwhile(error) => {
                out.write_str("this changed somewhere else in the meantime; reload and try again")
            }
            Self::Database(error) => write!(out, "database: {error}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        Self::Database(error)
    }
}

impl From<Issue> for Error {
    fn from(issue: Issue) -> Self {
        Self::Request(issue)
    }
}
