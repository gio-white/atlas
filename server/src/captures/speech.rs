//! A recording into text, by a speech server on this machine: `tools/speech_server.py`, or any
//! other with the OpenAI-style `/v1/audio/transcriptions` endpoint. docs/domain/capture.md

use std::time::Duration;

use super::local::post;
use crate::settings::LocalServer;

const PATIENCE: Duration = Duration::from_secs(120);
const WARM_PATIENCE: Duration = Duration::from_secs(30);

pub struct Heard {
    pub text: String,
    pub language: Option<String>,
}

pub fn transcribe(server: &LocalServer, audio: &[u8], kind: &str) -> Result<Heard, String> {
    let (boundary, form) = form(&server.name, audio, kind);
    let answer = post(
        "speech",
        &format!("{}/v1/audio/transcriptions", server.url),
        &format!("multipart/form-data; boundary={boundary}"),
        &form,
        PATIENCE,
    )?;
    let words = |field: &str| {
        let text = answer[field].as_str().unwrap_or_default();
        text.split_whitespace().collect::<Vec<_>>().join(" ")
    };
    let text = words("text");
    if text.is_empty() {
        return Err("the speech server heard nothing in this recording".into());
    }
    let language = Some(words("language")).filter(|language| !language.is_empty());
    Ok(Heard { text, language })
}

/// The recording as a form, and the line that separates its parts.
fn form(model: &str, audio: &[u8], kind: &str) -> (String, Vec<u8>) {
    // A line the recording does not contain.
    let boundary = (0..)
        .map(|number| format!("atlas-recording-{number}"))
        .find(|line| {
            !audio
                .windows(line.len())
                .any(|part| part == line.as_bytes())
        })
        .unwrap_or_default();
    let ending = if kind.contains("wav") { "wav" } else { "bin" };
    let field = |name: &str, value: &str| {
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n"
        )
    };
    let mut body = field("model", model) + &field("response_format", "json");
    body += &format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; \
         filename=\"capture.{ending}\"\r\nContent-Type: {kind}\r\n\r\n"
    );
    let end = format!("\r\n--{boundary}--\r\n");
    let form = [body.as_bytes(), audio, end.as_bytes()].concat();
    (boundary, form)
}

/// Has the server load its model before the recording arrives. Only `tools/speech_server.py`
/// knows this; whatever another server answers is fine.
pub fn warm(server: &LocalServer) {
    let url = format!("{}/warm", server.url);
    let _ = post("speech", &url, "text/plain", b"", WARM_PATIENCE);
}
