//! Answers.

use serde::Serialize;

use super::Result;

#[derive(Debug)]
pub struct Reply {
    pub status: u16,
    pub kind: Option<String>,
    pub headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
}

impl Reply {
    pub fn bytes(kind: impl Into<String>, body: Vec<u8>) -> Self {
        Self {
            status: 200,
            kind: Some(kind.into()),
            headers: Vec::new(),
            body,
        }
    }

    pub fn status(mut self, status: u16) -> Self {
        self.status = status;
        self
    }

    pub fn header(mut self, name: &'static str, value: impl Into<String>) -> Self {
        self.headers.push((name, value.into()));
        self
    }
}

pub fn raw_json(body: Vec<u8>) -> Reply {
    Reply::bytes("application/json", body)
}

/// 200 with the value as JSON.
pub fn json(value: impl Serialize) -> Result<Reply> {
    Ok(raw_json(
        serde_json::to_vec(&value).expect("plain values always serialize"),
    ))
}

/// 201 with what was made.
pub fn created(value: impl Serialize) -> Result<Reply> {
    json(value).map(|reply| reply.status(201))
}

/// 204.
pub fn empty() -> Result<Reply> {
    Ok(Reply {
        status: 204,
        kind: None,
        headers: Vec::new(),
        body: Vec::new(),
    })
}
