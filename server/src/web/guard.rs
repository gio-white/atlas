//! Who may talk to Atlas. There is no login: what keeps your data yours is that only this
//! computer (and your own private network) can reach the server. A web page you visit runs on
//! this computer too, so every request is checked before anything else sees it:
//!
//! - `Host` must be a name Atlas goes by. A page can point its own name at 127.0.0.1 and then
//!   read Atlas as if it were its own site; the name in `Host` gives it away.
//! - A request that changes something must come from Atlas's own page (or from a program, which
//!   sends no `Origin`). Browsers let any page send some writes without asking first.

use std::net::IpAddr;

use axum::http::{HeaderMap, HeaderValue, Method};

/// Pages of the development server (`pnpm dev`), which passes requests on to Atlas.
const DEV_PAGES: [&str; 2] = ["http://127.0.0.1:5173", "http://localhost:5173"];

/// Sent with every answer that does not set its own.
const HEADERS: [(&str, &str); 5] = [
    ("x-content-type-options", "nosniff"),
    ("x-frame-options", "DENY"),
    ("referrer-policy", "same-origin"),
    ("cross-origin-resource-policy", "same-origin"),
    ("cross-origin-opener-policy", "same-origin"),
];

/// What a program that passes requests on adds to them.
const PASSED_ON: [&str; 4] = [
    "forwarded",
    "x-forwarded-for",
    "x-forwarded-host",
    "tailscale-user-login",
];

pub fn protect(headers: &mut HeaderMap) {
    for (name, text) in HEADERS {
        headers
            .entry(name)
            .or_insert(HeaderValue::from_static(text));
    }
}

/// Why a request is refused, None when it is not.
pub fn refusal(method: &Method, headers: &HeaderMap, allowed: &[String]) -> Option<&'static str> {
    let text = |name| headers.get(name).and_then(|text| text.to_str().ok());
    let host = text("host").and_then(Address::parse);
    let Some(host) = host.filter(|host| host.is_atlas(allowed)) else {
        return Some(
            "Atlas does not answer to this address. If it is yours, add its name to \
             ATLAS_ALLOWED_HOSTS and restart Atlas.",
        );
    };
    if [Method::GET, Method::HEAD, Method::OPTIONS].contains(method) {
        return None;
    }
    let from_elsewhere = match headers.get("origin") {
        None => matches!(text("sec-fetch-site"), Some("cross-site" | "same-site")),
        Some(origin) => origin.to_str().map_or(true, |origin| {
            !DEV_PAGES.contains(&origin) && !host.serves(origin)
        }),
    };
    from_elsewhere.then_some("Only Atlas's own page can change your data.")
}

/// Whether a request was made on this computer: to its own address, and not passed on by
/// something in between, as `tailscale serve` does for your other devices.
pub fn is_from_here(headers: &HeaderMap) -> bool {
    let passed_on = PASSED_ON.iter().any(|name| headers.contains_key(*name));
    let host = headers.get("host").and_then(|text| text.to_str().ok());
    !passed_on
        && host
            .and_then(Address::parse)
            .is_some_and(|host| host.is_here())
}

struct Address {
    name: String,
    port: Option<u16>,
}

impl Address {
    /// `name`, `name:port`, or `[ipv6]:port`.
    fn parse(text: &str) -> Option<Self> {
        let (name, port) = match text.strip_prefix('[') {
            Some(rest) => {
                let (name, port) = rest.split_once(']')?;
                name.parse::<IpAddr>().ok()?;
                (name, port)
            }
            None => text.split_at(text.find(':').unwrap_or(text.len())),
        };
        let port = match port {
            "" | ":" => None,
            port => Some(port.strip_prefix(':')?.parse().ok()?),
        };
        Some(Self {
            name: name.to_ascii_lowercase(),
            port,
        })
    }

    fn is_atlas(&self, allowed: &[String]) -> bool {
        // Tailscale's names always lead to a device on a tailnet, never to 127.0.0.1. An address
        // typed as numbers cannot be pointed anywhere else.
        self.name == "localhost"
            || self.name.ends_with(".ts.net")
            || self.name.parse::<IpAddr>().is_ok()
            || allowed.contains(&self.name)
    }

    fn is_here(&self) -> bool {
        let number = self.name.parse::<IpAddr>();
        self.name == "localhost" || number.is_ok_and(|number| number.is_loopback())
    }

    /// Whether a page's origin is this address. The scheme is left out: `tailscale serve` takes
    /// https and passes plain http on.
    fn serves(&self, origin: &str) -> bool {
        let (default, rest) = match origin.split_once("://") {
            Some(("http", rest)) => (80, rest),
            Some(("https", rest)) => (443, rest),
            _ => return false,
        };
        Self::parse(rest).is_some_and(|page| {
            page.name == self.name && page.port.unwrap_or(default) == self.port.unwrap_or(default)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(method: Method, headers: &[(&'static str, &str)]) -> Option<&'static str> {
        let mut sent = HeaderMap::new();
        for (name, text) in headers {
            sent.insert(*name, HeaderValue::from_str(text).unwrap());
        }
        refusal(&method, &sent, &["atlas.home".to_owned()])
    }

    #[test]
    fn answers_only_to_its_own_names() {
        for host in [
            "localhost:8000",
            "LOCALHOST",
            "127.0.0.1:8000",
            "192.168.1.20:8000",
            "[::1]:8000",
            "[::1]",
            "laptop.tail1234.ts.net",
            "atlas.home",
        ] {
            assert_eq!(asked(Method::GET, &[("host", host)]), None, "{host}");
        }
        for host in [
            "evil.example",
            "localhost.evil.example",
            "ts.net.evil.example",
            "evil.example:8000",
            "localhost:notaport",
            "localhost:8000@evil.example",
            "[evil.example]",
            "",
        ] {
            assert!(asked(Method::GET, &[("host", host)]).is_some(), "{host}");
        }
        assert!(asked(Method::GET, &[]).is_some());
    }

    #[test]
    fn what_is_asked_on_this_computer() {
        let here = |headers: &[(&'static str, &str)]| {
            let mut sent = HeaderMap::new();
            for (name, text) in headers {
                sent.insert(*name, HeaderValue::from_str(text).unwrap());
            }
            is_from_here(&sent)
        };
        for host in ["localhost:8000", "127.0.0.1:8000", "[::1]:8000"] {
            assert!(here(&[("host", host)]), "{host}");
            assert!(!here(&[("host", host), ("x-forwarded-for", "100.64.0.2")]));
        }
        for host in ["laptop.tail1234.ts.net", "192.168.1.20:8000", "atlas.home"] {
            assert!(!here(&[("host", host)]), "{host}");
        }
        assert!(!here(&[]));
    }

    #[test]
    fn only_its_own_page_and_programs_change_things() {
        let from = |host, more: (&'static str, &str)| {
            asked(Method::POST, &[("host", host), more]).is_none()
        };
        assert!(asked(Method::POST, &[("host", "localhost:8000")]).is_none());
        assert!(from("localhost:8000", ("origin", "http://localhost:8000")));
        assert!(from("localhost:8000", ("origin", "http://localhost:5173")));
        assert!(from("a.ts.net", ("origin", "https://a.ts.net")));
        assert!(from("localhost:8000", ("sec-fetch-site", "same-origin")));
        for origin in [
            "https://evil.example",
            "http://localhost:3000",
            "http://127.0.0.1:8000",
            "null",
            "",
            "https://b.ts.net",
        ] {
            assert!(!from("localhost:8000", ("origin", origin)), "{origin}");
        }
        assert!(!from("localhost:8000", ("sec-fetch-site", "cross-site")));
        assert!(!from("localhost:8000", ("sec-fetch-site", "same-site")));
        let elsewhere = [("host", "localhost"), ("origin", "https://evil.example")];
        assert_eq!(asked(Method::GET, &elsewhere), None);
    }
}
