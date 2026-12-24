//! Reading a page on the public web, and only there.
//!
//! A link is fetched by Atlas itself, from inside your home network. Without a check, a link (or
//! a page that redirects) could have Atlas read your router or another program on this computer.
//! Every address a name leads to is checked right where it is looked up for the connection, so a
//! name that changes between two look-ups cannot slip through.

use std::io::Read;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::time::Duration;

use ureq::Agent;
use ureq::config::Config;
use ureq::http::Uri;
use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::{DefaultConnector, NextTimeout};

use crate::base::*;

const PAGE_TIMEOUT: Duration = Duration::from_secs(8);
const PAGE_MAX_BYTES: u64 = 2 * 1024 * 1024;
const PRIVATE: &str = "the link leads to a private address";

#[derive(Debug)]
struct PublicOnly {
    resolver: DefaultResolver,
    allowed: fn(IpAddr) -> bool,
}

impl Resolver for PublicOnly {
    fn resolve(
        &self,
        uri: &Uri,
        config: &Config,
        timeout: NextTimeout,
    ) -> Result<ResolvedSocketAddrs, ureq::Error> {
        let found = self.resolver.resolve(uri, config, timeout)?;
        if found.iter().all(|address| (self.allowed)(address.ip())) {
            return Ok(found);
        }
        Err(std::io::Error::other(PRIVATE).into())
    }
}

/// The text at a public address, up to 2 MB of it.
pub fn read_public_page(url: &str) -> Result<String> {
    read_page(url, is_public)
}

fn read_page(url: &str, allowed: fn(IpAddr) -> bool) -> Result<String> {
    let config = Agent::config_builder()
        // Straight to the site: behind a proxy the check would only ever see the proxy.
        .proxy(None)
        .timeout_global(Some(PAGE_TIMEOUT))
        .user_agent("Mozilla/5.0 (compatible; Atlas/0.1; personal library link preview)")
        .build();
    let resolver = PublicOnly {
        resolver: DefaultResolver::default(),
        allowed,
    };
    let agent = Agent::with_parts(config, DefaultConnector::default(), resolver);
    let host = crate::library::host_of(url);
    let unreachable = |error: &dyn std::fmt::Display| {
        if error.to_string().contains(PRIVATE) {
            Error::Invalid(format!(
                "{host} is on your own network, so Atlas does not read it; \
                 add the title by hand"
            ))
        } else {
            Error::Upstream(format!("could not reach {host}: {error}"))
        }
    };
    let accept = "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5";
    let mut answer = agent
        .get(url)
        .header("Accept", accept)
        .header("Accept-Language", "en")
        .call()
        .map_err(|error| match error {
            ureq::Error::StatusCode(status) => Error::Upstream(format!("{host} answered {status}")),
            ureq::Error::Io(error) => unreachable(&error),
            error => unreachable(&error),
        })?;
    let encoding = answer
        .body()
        .charset()
        .and_then(|name| encoding_rs::Encoding::for_label(name.as_bytes()))
        .unwrap_or(encoding_rs::UTF_8);
    let mut bytes = Vec::new();
    answer
        .body_mut()
        .as_reader()
        .take(PAGE_MAX_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|error| unreachable(&error))?;
    Ok(encoding.decode(&bytes).0.into_owned())
}

/// Whether an address is on the public internet, and not this computer's, a home network's, or
/// one set aside for something else.
fn is_public(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => is_public_v4(address),
        IpAddr::V6(address) => match address.to_ipv4_mapped() {
            Some(address) => is_public_v4(address),
            None => is_public_v6(address),
        },
    }
}

fn is_public_v4(address: Ipv4Addr) -> bool {
    let [a, b, c, _] = address.octets();
    !(address.is_private()
        || address.is_loopback()
        || address.is_link_local()
        || address.is_documentation()
        || address.is_multicast()
        || a == 0
        || a >= 240
        // Shared with a provider's customers; Tailscale's addresses are here too.
        || (a == 100 && (64..128).contains(&b))
        || (a, b, c) == (192, 0, 0)
        || (a == 198 && (18..20).contains(&b)))
}

fn is_public_v6(address: Ipv6Addr) -> bool {
    let [a, b, ..] = address.segments();
    // Every public address handed out so far starts with 2 or 3. Of those, some carry an IPv4
    // address inside (6to4, Teredo) or are set aside (documentation, benchmarks).
    (0x2000..0x4000).contains(&a)
        && a != 0x2002
        && !(a == 0x2001 && (b < 0x200 || b == 0xdb8))
        && !(a == 0x3fff && b < 0x1000)
}

#[cfg(test)]
mod tests {
    use std::io::Write;
    use std::net::TcpListener;
    use std::sync::mpsc::{Receiver, channel};

    use super::*;

    /// A site on this computer that answers one request with `answer`, and says it was asked.
    fn site(answer: &'static str) -> (String, Receiver<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/page", listener.local_addr().unwrap());
        let (asked, was_asked) = channel();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            if stream.read(&mut [0; 1024]).unwrap_or(0) > 0 {
                let _ = asked.send(());
                let _ = stream.write_all(answer.as_bytes());
            }
        });
        (url, was_asked)
    }

    #[test]
    fn your_own_network_is_not_read() {
        let (url, asked) = site("");
        let refused = read_public_page(&url).unwrap_err();
        assert!(matches!(&refused, Error::Invalid(words) if words.contains("own network")));
        assert!(asked.try_recv().is_err());
    }

    #[test]
    fn odd_answers_are_reported() {
        for answer in [
            "HTTP/1.1 302 Found\r\nLocation: file:///etc/passwd\r\n\r\n",
            "this is not http\r\n\r\n",
        ] {
            let read = read_page(&site(answer).0, |_| true);
            assert!(matches!(read, Err(Error::Upstream(_))), "{read:?}");
        }
        let read = read_page("http://127.0.0.1/a page", |_| true);
        assert!(matches!(read, Err(Error::Upstream(_))), "{read:?}");
    }

    #[test]
    fn encodings() {
        let page = "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Type: text/html; charset=made-up\r\n\r\n<title>Caffè</title>";
        let read = read_page(&site(page).0, |_| true).unwrap();
        assert_eq!(read, "<title>Caffè</title>");
    }

    #[test]
    fn which_addresses_are_public() {
        for (address, public) in [
            ("93.184.215.14", true),
            ("2606:2800:21f:cb07:6820:80da:af6b:8b2c", true),
            ("127.0.0.1", false),
            ("192.168.1.1", false),
            ("100.101.102.103", false),
            ("169.254.169.254", false),
            ("::1", false),
            ("::ffff:127.0.0.1", false),
            ("fe80::1", false),
            ("fd7a:115c:a1e0::1", false),
        ] {
            assert_eq!(is_public(address.parse().unwrap()), public, "{address}");
        }
    }
}
