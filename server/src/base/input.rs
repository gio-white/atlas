//! Reading a request: its path, its query, and the fields of its JSON body. A value that does
//! not fit is a 422 naming where it is.

use std::collections::HashMap;

use serde_json::Map;

use super::{Error, Result};

pub type Value = serde_json::Value;

/// Why a value could not be read, and where it is (`body`, `rule`, `times`).
#[derive(Debug)]
pub struct Issue {
    pub at: Vec<String>,
    pub kind: &'static str,
    pub words: String,
}

impl Issue {
    pub fn new(kind: &'static str, words: impl Into<String>) -> Self {
        Self {
            at: Vec::new(),
            kind,
            words: words.into(),
        }
    }

    pub fn inside(mut self, place: impl Into<String>) -> Self {
        self.at.insert(0, place.into());
        self
    }
}

/// A type a request can carry.
pub trait Field: Sized {
    fn read(value: &Value) -> Result<Self, Issue>;
}

impl Field for String {
    fn read(value: &Value) -> Result<Self, Issue> {
        value
            .as_str()
            .map(str::to_owned)
            .ok_or_else(|| Issue::new("string_type", "Input should be a valid string"))
    }
}

/// Numbers may come as text ("3"), as they do in a query.
impl Field for i64 {
    fn read(value: &Value) -> Result<Self, Issue> {
        let found = match value {
            Value::Number(number) => number.as_i64().or_else(|| {
                number
                    .as_f64()
                    .filter(|float| float.fract() == 0.0 && float.abs() < 9e15)
                    .map(|float| float as i64)
            }),
            Value::String(text) => text.trim().parse().ok(),
            Value::Bool(on) => Some((*on).into()),
            _ => None,
        };
        found.ok_or_else(|| Issue::new("int_parsing", "Input should be a valid integer"))
    }
}

impl Field for f64 {
    fn read(value: &Value) -> Result<Self, Issue> {
        let found = match value {
            Value::Number(number) => number.as_f64(),
            Value::String(text) => text.trim().parse().ok(),
            Value::Bool(on) => Some(if *on { 1.0 } else { 0.0 }),
            _ => None,
        };
        found
            .filter(|number| number.is_finite())
            .ok_or_else(|| Issue::new("float_parsing", "Input should be a valid number"))
    }
}

impl Field for bool {
    fn read(value: &Value) -> Result<Self, Issue> {
        let found = match value {
            Value::Bool(on) => Some(*on),
            Value::Number(number) => match number.as_f64() {
                Some(1.0) => Some(true),
                Some(0.0) => Some(false),
                _ => None,
            },
            Value::String(text) => match text.to_ascii_lowercase().as_str() {
                "true" | "t" | "yes" | "y" | "on" | "1" => Some(true),
                "false" | "f" | "no" | "n" | "off" | "0" => Some(false),
                _ => None,
            },
            _ => None,
        };
        found.ok_or_else(|| Issue::new("bool_parsing", "Input should be a valid boolean"))
    }
}

impl Field for Value {
    fn read(value: &Value) -> Result<Self, Issue> {
        Ok(value.clone())
    }
}

impl<T: Field> Field for Vec<T> {
    fn read(value: &Value) -> Result<Self, Issue> {
        let Value::Array(items) = value else {
            return Err(Issue::new("list_type", "Input should be a valid list"));
        };
        items
            .iter()
            .enumerate()
            .map(|(index, item)| T::read(item).map_err(|issue| issue.inside(index.to_string())))
            .collect()
    }
}

impl<T: Field> Field for Option<T> {
    fn read(value: &Value) -> Result<Self, Issue> {
        match value {
            Value::Null => Ok(None),
            value => T::read(value).map(Some),
        }
    }
}

/// One column of a row given by names. Empty text is no value, unless the column holds text and
/// can be empty.
pub fn column<T: Field>(fields: &Map<String, Value>, name: &str) -> Result<T, Issue> {
    let missing = || Issue::new("missing", "Field required").inside(name);
    let blank = || T::read(&Value::Null).map_err(|_| missing());
    match fields.get(name) {
        None | Some(Value::Null) => blank(),
        Some(value) if value == "" => blank().map(|none| T::read(value).unwrap_or(none)),
        Some(value) => T::read(value).map_err(|issue| issue.inside(name)),
    }
}

/// A JSON object's fields, each taken once. `done` refuses the ones nothing asked for.
#[derive(Debug)]
pub struct Fields(Map<String, Value>);

impl Fields {
    pub fn of(value: &Value) -> Result<Self, Issue> {
        match value {
            Value::Object(map) => Ok(Self(map.clone())),
            _ => Err(Issue::new(
                "model_attributes_type",
                "Input should be a valid dictionary or object to extract fields from",
            )),
        }
    }

    /// The field, when it is there and not null.
    pub fn get<T: Field>(&mut self, name: &str) -> Result<Option<T>, Issue> {
        self.sent(name).map(Option::flatten)
    }

    /// Whether the field was sent, and its value: `Some(None)` is a null that was sent.
    pub fn sent<T: Field>(&mut self, name: &str) -> Result<Option<Option<T>>, Issue> {
        match self.0.shift_remove(name) {
            None => Ok(None),
            Some(Value::Null) => Ok(Some(None)),
            Some(value) => T::read(&value)
                .map(|found| Some(Some(found)))
                .map_err(|issue| issue.inside(name)),
        }
    }

    pub fn need<T: Field>(&mut self, name: &str) -> Result<T, Issue> {
        match self.0.shift_remove(name) {
            None => Err(Issue::new("missing", "Field required").inside(name)),
            Some(value) => T::read(&value).map_err(|issue| issue.inside(name)),
        }
    }

    /// The field, or `default` when it was not sent. A null does not count as not sent.
    pub fn or<T: Field>(&mut self, name: &str, default: T) -> Result<T, Issue> {
        match self.0.shift_remove(name) {
            None => Ok(default),
            Some(value) => T::read(&value).map_err(|issue| issue.inside(name)),
        }
    }

    /// Refuses fields nothing asked for: a misspelt one would otherwise be ignored in silence.
    pub fn done(self) -> Result<(), Issue> {
        match self.0.keys().next() {
            None => Ok(()),
            Some(name) => Err(
                Issue::new("extra_forbidden", "Extra inputs are not permitted")
                    .inside(name.clone()),
            ),
        }
    }
}

#[derive(Debug)]
pub struct SentFile {
    /// None for a plain value.
    pub name: Option<String>,
    pub kind: String,
    pub bytes: Vec<u8>,
}

fn position(bytes: &[u8], part: &[u8]) -> Option<usize> {
    bytes.windows(part.len()).position(|found| found == part)
}

/// The value of `name="value"` in a form header.
fn quoted_part<'a>(head: &'a str, name: &str) -> Option<&'a str> {
    let start = format!("; {name}=\"");
    let (_, rest) = head.split_once(&start)?;
    rest.split_once('"').map(|(value, _)| value)
}

#[derive(Debug, Default)]
pub struct Request {
    pub path: HashMap<String, String>,
    pub query: HashMap<String, String>,
    pub headers: HashMap<String, String>,
    pub body: Vec<u8>,
    /// A body that may be too large for memory, on the routes that ask for it.
    pub file_body: Option<std::fs::File>,
}

impl Request {
    /// A part of the path, `{slug}` in the route.
    pub fn part<T: Field>(&self, name: &str) -> Result<T> {
        let text = self.path.get(name).cloned().unwrap_or_default();
        T::read(&Value::String(text)).map_err(|issue| issue.inside(name).inside("path").into())
    }

    pub fn slug(&self) -> &str {
        self.path.get("slug").map_or("", String::as_str)
    }

    pub fn id(&self) -> Result<i64> {
        self.part("id")
    }

    /// A query parameter, None when it is not there.
    pub fn query<T: Field>(&self, name: &str) -> Result<Option<T>> {
        self.query
            .get(name)
            .map(|text| T::read(&Value::String(text.clone())))
            .transpose()
            .map_err(|issue| issue.inside(name).inside("query").into())
    }

    pub fn query_need<T: Field>(&self, name: &str) -> Result<T> {
        self.query(name)?.ok_or_else(|| {
            Issue::new("missing", "Field required")
                .inside(name)
                .inside("query")
                .into()
        })
    }

    /// A yes or no in the query, no when it is not there.
    pub fn flag(&self, name: &str) -> Result<bool> {
        Ok(self.query(name)?.unwrap_or(false))
    }

    /// A whole number in the query, within bounds.
    pub fn count(&self, name: &str, default: i64, least: i64, most: i64) -> Result<i64> {
        let found = self.query(name)?.unwrap_or(default);
        let words = if found < least {
            format!("Input should be greater than or equal to {least}")
        } else if found > most {
            format!("Input should be less than or equal to {most}")
        } else {
            return Ok(found);
        };
        Err(Issue::new("out_of_range", words)
            .inside(name)
            .inside("query")
            .into())
    }

    pub fn value(&self) -> Result<Value> {
        if self.body.is_empty() {
            return Err(Issue::new("missing", "Field required")
                .inside("body")
                .into());
        }
        serde_json::from_slice(&self.body).map_err(|_| {
            Issue::new("json_invalid", "JSON decode error")
                .inside("body")
                .into()
        })
    }

    /// Reads the JSON body with `read`, refusing fields it does not ask for.
    pub fn body<T>(&self, read: impl FnOnce(&mut Fields) -> Result<T, Issue>) -> Result<T> {
        self.body_with(read, true)
    }

    /// `body`, but fields nothing asks for are ignored.
    pub fn loose_body<T>(&self, read: impl FnOnce(&mut Fields) -> Result<T, Issue>) -> Result<T> {
        self.body_with(read, false)
    }

    fn body_with<T>(
        &self,
        read: impl FnOnce(&mut Fields) -> Result<T, Issue>,
        strict: bool,
    ) -> Result<T> {
        let value = self.value()?;
        let parse = || {
            let mut fields = Fields::of(&value)?;
            let found = read(&mut fields)?;
            if strict {
                fields.done()?;
            }
            Ok(found)
        };
        // `read` runs once: the closure is only there to share the `?`.
        parse().map_err(|issue: Issue| Error::Request(issue.inside("body")))
    }

    /// A file sent in a form (`multipart/form-data`) under `name`.
    pub fn file(&self, name: &str) -> Result<SentFile> {
        let file = self.form_part(name).filter(|part| part.name.is_some());
        file.ok_or_else(|| {
            Issue::new("missing", "Field required")
                .inside(name)
                .inside("body")
                .into()
        })
    }

    /// A value sent in a form next to a file, None when it is empty or not there.
    pub fn form<T: Field>(&self, name: &str) -> Result<Option<T>> {
        let sent = self.form_part(name).filter(|part| !part.bytes.is_empty());
        sent.map(|part| T::read(&Value::String(String::from_utf8_lossy(&part.bytes).into())))
            .transpose()
            .map_err(|issue| issue.inside(name).inside("body").into())
    }

    fn form_part(&self, name: &str) -> Option<SentFile> {
        let (_, boundary) = self.header("content-type").split_once("boundary=")?;
        let boundary = boundary.split(';').next()?.trim().trim_matches('"');
        let mark = format!("\r\n--{boundary}");
        // The first boundary has no line before it.
        let mut rest = self.body.strip_prefix(&mark.as_bytes()[2..])?;
        loop {
            rest = rest.strip_prefix(b"\r\n")?;
            let head_end = position(rest, b"\r\n\r\n")?;
            let head = String::from_utf8_lossy(&rest[..head_end]).into_owned();
            rest = &rest[head_end + 4..];
            let end = position(rest, mark.as_bytes())?;
            let line = |start: &str| {
                head.lines()
                    .find(|line| line.to_ascii_lowercase().starts_with(start))
                    .and_then(|line| line.split_once(':'))
                    .map_or("", |(_, text)| text.trim())
            };
            let about = line("content-disposition:");
            if quoted_part(about, "name") == Some(name) {
                return Some(SentFile {
                    name: quoted_part(about, "filename").map(str::to_owned),
                    kind: line("content-type:").to_owned(),
                    bytes: rest[..end].to_vec(),
                });
            }
            rest = &rest[end + mark.len()..];
        }
    }

    pub fn header(&self, name: &str) -> &str {
        self.headers.get(name).map_or("", String::as_str)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_in_a_form() {
        let body = b"--b1\r\nContent-Disposition: form-data; name=\"note\"\r\n\r\nhi\r\n--b1\r\n\
            content-disposition: form-data; name=\"file\"; filename=\"a.png\"\r\n\
            Content-Type: image/png\r\n\r\n\x89P\r\nNG\r\n--b1--\r\n";
        let mut request = Request {
            body: body.to_vec(),
            ..Request::default()
        };
        assert!(request.file("file").is_err());
        let kind = "multipart/form-data; boundary=b1".to_owned();
        request.headers.insert("content-type".into(), kind);
        let file = request.file("file").unwrap();
        assert_eq!(
            (file.name.as_deref(), file.kind.as_str()),
            (Some("a.png"), "image/png")
        );
        assert_eq!(file.bytes, b"\x89P\r\nNG");
        assert!(request.file("note").is_err() && request.file("other").is_err());
        let note: Option<String> = request.form("note").unwrap();
        assert_eq!(note.as_deref(), Some("hi"));
        assert!(request.form::<f64>("note").is_err());
    }
}
