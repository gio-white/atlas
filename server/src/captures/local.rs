//! Asking the two model servers on this machine, llama.cpp or Ollama for words and
//! `tools/speech_server.py` for sound. Both answer JSON over HTTP.

use std::time::{Duration, Instant};

use serde_json::Value;
use ureq::Agent;

/// How long a server that is still loading its model (503) is asked again.
const LOADING: Duration = Duration::from_secs(30);

/// Sends `body` and reads the JSON that comes back. The error says what `server` did, in words
/// that go on a capture.
pub fn post(
    server: &str,
    url: &str,
    kind: &str,
    body: &[u8],
    patience: Duration,
) -> Result<Value, String> {
    // These servers are on this machine, so never through a proxy.
    let config = Agent::config_builder()
        .timeout_global(Some(patience))
        .http_status_as_error(false)
        .proxy(None);
    let agent = config.build().new_agent();
    let lost = |error: ureq::Error| format!("could not reach the {server} server: {error}");
    let started = Instant::now();
    loop {
        let sent = agent.post(url).header("Content-Type", kind).send(body);
        let mut answer = sent.map_err(lost)?;
        let status = answer.status().as_u16();
        if status == 503 && started.elapsed() < LOADING {
            std::thread::sleep(Duration::from_millis(500));
            continue;
        }
        if status >= 400 {
            return Err(format!("the {server} server answered {status}"));
        }
        let text = answer.body_mut().read_to_string().map_err(lost)?;
        return serde_json::from_str(&text)
            .map_err(|_| format!("the {server} server's answer was not in the expected form"));
    }
}
