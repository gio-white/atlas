//! Settings from the environment (docs/architecture/configuration.md).

use std::path::PathBuf;

use jiff::tz::TimeZone;

use crate::base::quoted;

#[derive(Clone, Debug)]
pub struct Settings {
    pub db_path: PathBuf,
    /// Where Atlas listens, on this machine only.
    pub port: u16,
    pub zone: TimeZone,
    /// Names besides localhost and Tailscale's that Atlas answers to (`web/guard.rs`).
    pub allowed_hosts: Vec<String>,
    pub google: Option<GoogleClient>,
    /// The language model server on this machine that splits what you said into items:
    /// llama.cpp's `llama-server` or Ollama, through their OpenAI-style chat endpoint.
    pub model: Option<LocalServer>,
    /// The server on this machine that turns recordings into text.
    pub speech: Option<LocalServer>,
}

/// The OAuth client, from your own Google Cloud project, that Google Calendar sign-in uses.
#[derive(Clone, Debug)]
pub struct GoogleClient {
    pub id: String,
    pub secret: String,
    /// None when Atlas works it out from the address the request came to.
    pub redirect_uri: Option<String>,
    /// Where a test build asks instead of Google.
    pub stand_in: Option<String>,
}

#[derive(Clone, Debug)]
pub struct LocalServer {
    pub url: String,
    pub name: String,
}

impl Settings {
    pub fn load() -> Result<Self, String> {
        Self::from(|name| std::env::var(name).ok())
    }

    pub fn from(env: impl Fn(&str) -> Option<String>) -> Result<Self, String> {
        let get = |name: &str| {
            env(name)
                .map(|text| text.trim().to_owned())
                .filter(|text| !text.is_empty())
        };
        let home = || PathBuf::from(env("HOME").unwrap_or_default());
        let db_path = match get("ATLAS_DB") {
            None => home().join(".local/share/atlas/atlas.db"),
            Some(path) => match path.strip_prefix("~/") {
                Some(rest) => home().join(rest),
                None => PathBuf::from(path),
            },
        };
        let zone = match get("ATLAS_TZ") {
            None => TimeZone::system(),
            Some(name) => TimeZone::get(&name)
                .map_err(|_| format!("ATLAS_TZ={} is not a known IANA time zone", quoted(&name)))?,
        };
        let server = |url: &str, name: &str, default: &str| {
            let Some(address) = get(url) else {
                return Ok(None);
            };
            if !address.starts_with("http://") && !address.starts_with("https://") {
                return Err(format!("{url} must start with http:// or https://"));
            }
            Ok(Some(LocalServer {
                url: address.trim_end_matches('/').to_owned(),
                name: get(name).unwrap_or_else(|| default.to_owned()),
            }))
        };
        let google = match (
            get("ATLAS_GOOGLE_CLIENT_ID"),
            get("ATLAS_GOOGLE_CLIENT_SECRET"),
        ) {
            (None, None) => None,
            (Some(id), Some(secret)) => Some(GoogleClient {
                id,
                secret,
                redirect_uri: get("ATLAS_GOOGLE_REDIRECT_URI"),
                stand_in: get("ATLAS_GOOGLE_STANDIN").filter(|_| cfg!(debug_assertions)),
            }),
            _ => {
                return Err(
                    "set both ATLAS_GOOGLE_CLIENT_ID and ATLAS_GOOGLE_CLIENT_SECRET, or neither"
                        .into(),
                );
            }
        };
        let port = match get("ATLAS_PORT") {
            None => 8000,
            Some(port) => port
                .parse()
                .map_err(|_| format!("ATLAS_PORT={} is not a port number", quoted(&port)))?,
        };
        let hosts = get("ATLAS_ALLOWED_HOSTS")
            .unwrap_or_default()
            .to_lowercase();
        let hosts = hosts
            .split(',')
            .map(str::trim)
            .filter(|name| !name.is_empty());
        let allowed_hosts: Vec<String> = hosts.map(str::to_owned).collect();
        // A whole address or a wildcard would look allowed and never match.
        if let Some(name) = allowed_hosts
            .iter()
            .find(|name| name.contains(['/', ':', '*', ' ']))
        {
            return Err(format!(
                "ATLAS_ALLOWED_HOSTS takes names such as atlas.home, without http://, a port, or \
                 *; got {}",
                quoted(name)
            ));
        }
        Ok(Self {
            db_path,
            port,
            zone,
            allowed_hosts,
            google,
            model: server("ATLAS_MODEL_URL", "ATLAS_MODEL_NAME", "local")?,
            speech: server("ATLAS_SPEECH_URL", "ATLAS_SPEECH_MODEL", "parakeet")?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(pairs: &[(&str, &str)]) -> Result<Settings, String> {
        Settings::from(|name| {
            pairs
                .iter()
                .find(|(known, _)| *known == name)
                .map(|(_, value)| (*value).to_owned())
        })
    }

    #[test]
    fn defaults_and_overrides() {
        let plain = with(&[("HOME", "/home/me")]).unwrap();
        assert_eq!(
            plain.db_path,
            PathBuf::from("/home/me/.local/share/atlas/atlas.db")
        );
        assert!(plain.google.is_none() && plain.model.is_none());
        let set = with(&[
            ("HOME", "/home/me"),
            ("ATLAS_DB", "~/a.db"),
            ("ATLAS_TZ", " Europe/Rome "),
            ("ATLAS_MODEL_URL", "http://127.0.0.1:8080/"),
        ])
        .unwrap();
        assert_eq!(set.db_path, PathBuf::from("/home/me/a.db"));
        assert_eq!(set.zone.iana_name(), Some("Europe/Rome"));
        assert_eq!(set.model.unwrap().url, "http://127.0.0.1:8080");
    }

    #[test]
    fn mistakes_are_named() {
        assert!(
            with(&[("ATLAS_TZ", "Rome")])
                .unwrap_err()
                .contains("ATLAS_TZ='Rome'")
        );
        assert!(with(&[("ATLAS_GOOGLE_CLIENT_ID", "x")]).is_err());
        assert!(with(&[("ATLAS_SPEECH_URL", "localhost")]).is_err());
        let hosts = |text| with(&[("ATLAS_ALLOWED_HOSTS", text)]).map(|set| set.allowed_hosts);
        assert_eq!(hosts(" Atlas.home, b ,").unwrap(), ["atlas.home", "b"]);
        assert!(hosts("http://atlas.home").is_err());
        assert!(hosts("*.home").unwrap_err().ends_with("got '*.home'"));
    }
}
