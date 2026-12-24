//! The built web app: its files, and its page for every address no route answers.

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use axum::body::Body;
use axum::extract::Request;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::Response;

use super::failure;

pub struct Spa {
    folder: PathBuf,
}

/// `web/dist` under the folder Atlas was started in, or in the checkout it was built from.
pub fn find_built_app() -> Option<PathBuf> {
    let here = std::env::current_dir().ok()?;
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).parent()?;
    [here.as_path(), source]
        .into_iter()
        .map(|root| root.join("web/dist"))
        .find(|folder| folder.join("index.html").is_file())
}

/// Routes whose address is also a page: a reload or a typed address must show the page, while
/// the page's own fetch of the same address gets the data.
pub fn shares_a_page(route: &str) -> bool {
    matches!(
        route,
        "/journal" | "/habits" | "/habits/{slug}" | "/side-quests" | "/side-quests/{id}"
    )
}

/// `/habits/{slug}` is a page only for the two tabs of the Habits page.
pub fn is_page(path: &str) -> bool {
    match path.trim_end_matches('/').split_once("/habits/") {
        Some((_, tab)) => matches!(tab, "week" | "challenges"),
        None => true,
    }
}

pub fn wants_a_page(headers: &HeaderMap) -> bool {
    let holds = |name, words: &str| {
        headers
            .get(name)
            .and_then(|text: &HeaderValue| text.to_str().ok())
            .is_some_and(|text| text.contains(words))
    };
    holds("sec-fetch-dest", "document") || holds("accept", "text/html")
}

/// Without these the browser can hand the saved page to the page's own fetch of that address,
/// and the data to a reload.
pub fn mark_shared(headers: &mut HeaderMap) {
    headers.insert(
        header::VARY,
        HeaderValue::from_static("Accept, Sec-Fetch-Dest"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
}

impl Spa {
    pub fn new(folder: PathBuf) -> Self {
        Self { folder }
    }

    pub fn shared_page(&self) -> Response {
        let mut response = send(&self.folder.join("index.html"), "no-cache", None);
        mark_shared(response.headers_mut());
        response
    }

    /// The file an address names, or the page. Files in `assets/` carry a hash of their content
    /// in their name, so a browser keeps them for good; anything else is checked on each load.
    pub fn file(&self, request: &Request) -> Response {
        if request.method() != Method::GET && request.method() != Method::HEAD {
            return failure(404, "Not Found");
        }
        let relative = Path::new(request.uri().path().trim_start_matches('/'));
        let known = request.headers().get(header::IF_NONE_MATCH);
        let inside = relative
            .components()
            .all(|part| matches!(part, Component::Normal(_)));
        let file = self.folder.join(relative);
        if inside && file.is_file() {
            let keep = if relative.starts_with("assets") {
                "public, max-age=31536000, immutable"
            } else {
                "no-cache"
            };
            return send(&file, keep, known);
        }
        send(&self.folder.join("index.html"), "no-cache", known)
    }
}

fn send(file: &Path, keep: &'static str, known: Option<&HeaderValue>) -> Response {
    let (Ok(about), Ok(content)) = (fs::metadata(file), fs::read(file)) else {
        return failure(404, "Not Found");
    };
    let changed = about
        .modified()
        .ok()
        .and_then(|at| at.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |at| at.as_nanos());
    let tag = format!("W/\"{changed:x}-{:x}\"", content.len());
    let same = known.is_some_and(|known| known.as_bytes() == tag.as_bytes());
    let mut response = Response::new(if same {
        Body::empty()
    } else {
        Body::from(content)
    });
    if same {
        *response.status_mut() = StatusCode::NOT_MODIFIED;
    }
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(kind_of(file)),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(keep));
    if let Ok(tag) = HeaderValue::from_str(&tag) {
        headers.insert(header::ETAG, tag);
    }
    response
}

fn kind_of(file: &Path) -> &'static str {
    match file.extension().and_then(|end| end.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json" | "map") => "application/json",
        Some("webmanifest") => "application/manifest+json",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("avif") => "image/avif",
        Some("gif") => "image/gif",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("mp3") => "audio/mpeg",
        Some("wasm") => "application/wasm",
        Some("txt") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}
