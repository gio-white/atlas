//! JSON as text: columns that hold a list, and the export file. Written with a space after each
//! comma and colon and with letters outside ASCII escaped, as the files Atlas already has.

use std::io;

use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use rusqlite::ToSql;
use rusqlite::types::{Assign, FromSql, FromSqlError, FromSqlResult, ValueRef};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::ser::{Formatter, PrettyFormatter, Serializer};

use super::{Field, Issue, Value};

pub fn compact(value: &impl Serialize) -> String {
    write(value, Style { pretty: None })
}

/// Indented by two spaces.
pub fn pretty(value: &impl Serialize) -> String {
    write(
        value,
        Style {
            pretty: Some(PrettyFormatter::with_indent(b"  ")),
        },
    )
}

fn write(value: &impl Serialize, style: Style) -> String {
    let mut out = Vec::new();
    value
        .serialize(&mut Serializer::with_formatter(&mut out, style))
        .expect("plain values always serialize");
    String::from_utf8(out).expect("JSON is UTF-8")
}

struct Style {
    pretty: Option<PrettyFormatter<'static>>,
}

impl Formatter for Style {
    fn write_string_fragment<W: ?Sized + io::Write>(
        &mut self,
        out: &mut W,
        fragment: &str,
    ) -> io::Result<()> {
        for letter in fragment.chars() {
            if letter.is_ascii() && letter != '\x7f' {
                out.write_all(&[letter as u8])?;
            } else if letter == '\x7f' {
                out.write_all(b"\x7f")?;
            } else {
                for unit in letter.encode_utf16(&mut [0; 2]) {
                    write!(out, "\\u{unit:04x}")?;
                }
            }
        }
        Ok(())
    }

    fn begin_array<W: ?Sized + io::Write>(&mut self, out: &mut W) -> io::Result<()> {
        match &mut self.pretty {
            Some(pretty) => pretty.begin_array(out),
            None => out.write_all(b"["),
        }
    }

    fn end_array<W: ?Sized + io::Write>(&mut self, out: &mut W) -> io::Result<()> {
        match &mut self.pretty {
            Some(pretty) => pretty.end_array(out),
            None => out.write_all(b"]"),
        }
    }

    fn begin_array_value<W: ?Sized + io::Write>(
        &mut self,
        out: &mut W,
        first: bool,
    ) -> io::Result<()> {
        match &mut self.pretty {
            Some(pretty) => pretty.begin_array_value(out, first),
            None if first => Ok(()),
            None => out.write_all(b", "),
        }
    }

    fn end_array_value<W: ?Sized + io::Write>(&mut self, out: &mut W) -> io::Result<()> {
        match &mut self.pretty {
            Some(pretty) => pretty.end_array_value(out),
            None => Ok(()),
        }
    }

    fn begin_object<W: ?Sized + io::Write>(&mut self, out: &mut W) -> io::Result<()> {
        match &mut self.pretty {
            Some(pretty) => pretty.begin_object(out),
            None => out.write_all(b"{"),
        }
    }

    fn end_object<W: ?Sized + io::Write>(&mut self, out: &mut W) -> io::Result<()> {
        match &mut self.pretty {
            Some(pretty) => pretty.end_object(out),
            None => out.write_all(b"}"),
        }
    }

    fn begin_object_key<W: ?Sized + io::Write>(
        &mut self,
        out: &mut W,
        first: bool,
    ) -> io::Result<()> {
        match &mut self.pretty {
            Some(pretty) => pretty.begin_object_key(out, first),
            None if first => Ok(()),
            None => out.write_all(b", "),
        }
    }

    fn begin_object_value<W: ?Sized + io::Write>(&mut self, out: &mut W) -> io::Result<()> {
        out.write_all(b": ")
    }

    fn end_object_value<W: ?Sized + io::Write>(&mut self, out: &mut W) -> io::Result<()> {
        match &mut self.pretty {
            Some(pretty) => pretty.end_object_value(out),
            None => Ok(()),
        }
    }
}

/// A column that holds JSON.
#[derive(Clone, Debug, PartialEq)]
pub struct Json<T>(pub T);

impl<T: Serialize> ToSql for Json<T> {
    fn to_sql(&self, to: Assign<'_>) -> rusqlite::Result<()> {
        to.assign_transient_text(compact(&self.0))
    }
}

impl<T: DeserializeOwned> FromSql for Json<T> {
    fn column_result(value: ValueRef<'_>) -> FromSqlResult<Self> {
        serde_json::from_str(value.as_str()?)
            .map(Self)
            .map_err(|error| FromSqlError::Other(error.into()))
    }
}

impl<T: Serialize> Serialize for Json<T> {
    fn serialize<S: serde::Serializer>(&self, out: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(out)
    }
}

impl<T: Field> Field for Json<T> {
    fn read(value: &Value) -> Result<Self, Issue> {
        T::read(value).map(Self)
    }
}

/// A file kept in a column, written as base64 in an export.
#[derive(Clone, Debug, PartialEq)]
pub struct Blob(pub Vec<u8>);

impl ToSql for Blob {
    fn to_sql(&self, to: Assign<'_>) -> rusqlite::Result<()> {
        self.0.to_sql(to)
    }
}

impl FromSql for Blob {
    fn column_result(value: ValueRef<'_>) -> FromSqlResult<Self> {
        Vec::column_result(value).map(Self)
    }
}

impl Serialize for Blob {
    fn serialize<S: serde::Serializer>(&self, out: S) -> Result<S::Ok, S::Error> {
        out.serialize_str(&BASE64_STANDARD.encode(&self.0))
    }
}

impl Field for Blob {
    fn read(value: &Value) -> Result<Self, Issue> {
        value
            .as_str()
            .and_then(|text| BASE64_STANDARD.decode(text).ok())
            .map(Self)
            .ok_or_else(|| Issue::new("bytes_parsing", "Input should be a file in base64"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn matches_the_files_already_written() {
        let value = json!({"a": [1, 2.0], "b": "è😀\n", "c": {}, "d": []});
        assert_eq!(
            compact(&value),
            r#"{"a": [1, 2.0], "b": "\u00e8\ud83d\ude00\n", "c": {}, "d": []}"#
        );
        assert_eq!(
            pretty(&json!({"a": [1], "c": {}})),
            "{\n  \"a\": [\n    1\n  ],\n  \"c\": {}\n}"
        );
    }
}
