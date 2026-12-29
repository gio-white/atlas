//! HTTP: from a request to the route that answers it, and the web app's files for the rest.

mod guard;
mod once;
mod spa;

use std::collections::HashMap;
use std::net::SocketAddr;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::extract::{RawPathParams, Request as HttpRequest};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::{Next, from_fn};
use axum::response::Response;
use axum::routing::{MethodFilter, MethodRouter, on};
use http_body_util::BodyExt;
use serde_json::json as value;
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tower_http::compression::CompressionLayer;
use tower_http::compression::predicate::{NotForContentType, Predicate, SizeAbove};

use crate::app::{App, Call, Route, Takes};
use crate::base::{Clock, Error, Reply, Request, raw_json};
use crate::claude;
pub use spa::{Spa, find_built_app};

pub fn router(app: Arc<App>, routes: Vec<Route>, files: Option<PathBuf>) -> Router {
    let allowed = app.settings.allowed_hosts.clone();
    let spa = files.map(|folder| Arc::new(Spa::new(folder)));
    let mut router = Router::new()
        .route_service(claude::PATH, claude::service(app.clone()))
        // Only on the routes so far: Claude's door is open to this computer alone.
        .route_layer(from_fn(|request: HttpRequest, next: Next| async move {
            match guard::is_from_here(request.headers()) {
                true => next.run(request).await,
                false => failure(403, "Claude reaches Atlas only on Atlas's own computer."),
            }
        }));
    for route in routes {
        let path = route.path.clone();
        router = router.route(
            &path,
            answer_with(app.clone(), Arc::new(route), spa.clone()),
        );
    }
    let router = match spa {
        None => router.fallback(|| async { failure(404, "Not Found") }),
        Some(spa) => router.fallback(move |request: HttpRequest| {
            let spa = spa.clone();
            async move { spa.file(&request) }
        }),
    };
    let once = Arc::new(once::Once::default());
    router
        .layer(from_fn(move |request: HttpRequest, next: Next| {
            let once = once.clone();
            async move { once.answer(request, next).await }
        }))
        .method_not_allowed_fallback(|| async { failure(405, "Method Not Allowed") })
        // Text shrinks to about a quarter, which matters over Tailscale on a phone.
        .layer(
            CompressionLayer::new().gzip(true).compress_when(
                SizeAbove::new(1000)
                    .and(NotForContentType::IMAGES)
                    .and(NotForContentType::const_new("audio/"))
                    .and(NotForContentType::const_new("font/")),
            ),
        )
        // Added last, so it runs first: a refused request reaches nothing else.
        .layer(from_fn(move |request: HttpRequest, next: Next| {
            let refused = guard::refusal(request.method(), request.headers(), &allowed);
            async move {
                let mut response = match refused {
                    Some(why) => failure(403, why),
                    None => next.run(request).await,
                };
                guard::protect(response.headers_mut());
                response
            }
        }))
}

fn answer_with(app: Arc<App>, route: Arc<Route>, spa: Option<Arc<Spa>>) -> MethodRouter {
    let filter = match route.method {
        "GET" => MethodFilter::GET,
        "POST" => MethodFilter::POST,
        "PUT" => MethodFilter::PUT,
        "PATCH" => MethodFilter::PATCH,
        _ => MethodFilter::DELETE,
    };
    // Some pages of the web app share their address with a route.
    let page = spa.filter(|_| route.method == "GET" && spa::shares_a_page(&route.path));
    on(
        filter,
        move |params: RawPathParams, request: HttpRequest| async move {
            let page = page.as_ref().filter(|_| spa::is_page(request.uri().path()));
            if let Some(spa) = page
                && spa::wants_a_page(request.headers())
            {
                return spa.shared_page();
            }
            let shared = page.is_some();
            let mut response = answer(app, route, params, request).await;
            if shared {
                spa::mark_shared(response.headers_mut());
            }
            response
        },
    )
}

async fn answer(
    app: Arc<App>,
    route: Arc<Route>,
    params: RawPathParams,
    request: HttpRequest,
) -> Response {
    let (parts, body) = request.into_parts();
    let (body, file_body) = match read_body(body, route.takes).await {
        Ok(read) => read,
        Err(error) => return refusal(&error),
    };
    let request = Request {
        path: params
            .iter()
            .map(|(name, text)| (name.to_owned(), text.to_owned()))
            .collect(),
        query: read_query(parts.uri.query().unwrap_or("")),
        headers: read_headers(&parts.headers),
        body,
        file_body,
    };
    let done = tokio::task::spawn_blocking(move || {
        let call = Call {
            app: &app,
            clock: clock_for(&request),
            request: &request,
        };
        catch_unwind(AssertUnwindSafe(|| (route.answer)(&call)))
    })
    .await;
    match done {
        Ok(Ok(Ok(reply))) => response(reply),
        Ok(Ok(Err(error))) => refusal(&error),
        _ => failure(500, "Internal Server Error"),
    }
}

/// The body in memory, or in a file that is gone once nobody has it open.
async fn read_body(
    mut body: Body,
    takes: Takes,
) -> crate::base::Result<(Vec<u8>, Option<std::fs::File>)> {
    let not_kept = |error| Error::Status(500, format!("could not keep the file: {error}"));
    let mut memory = Vec::new();
    let mut file = match takes.to_disk {
        true => Some(tokio::fs::File::from_std(
            tempfile::tempfile().map_err(not_kept)?,
        )),
        false => None,
    };
    let mut size = 0;
    while let Some(frame) = body.frame().await {
        let frame = frame.map_err(|_| Error::invalid("the request broke off"))?;
        let Ok(chunk) = frame.into_data() else {
            continue;
        };
        size += chunk.len();
        if size > takes.most {
            return Err(Error::Status(413, takes.too_large.into()));
        }
        match &mut file {
            Some(file) => file.write_all(&chunk).await.map_err(not_kept)?,
            None => memory.extend_from_slice(&chunk),
        }
    }
    let file = match file {
        Some(mut file) => {
            file.flush().await.map_err(not_kept)?;
            file.rewind().await.map_err(not_kept)?;
            Some(file.into_std().await)
        }
        None => None,
    };
    Ok((memory, file))
}

/// A test build can be told what time it is, request by request.
fn clock_for(request: &Request) -> Clock {
    if cfg!(debug_assertions) {
        Clock(crate::base::Instant::parse(request.header("x-atlas-now")))
    } else {
        Clock::default()
    }
}

fn read_headers(headers: &HeaderMap) -> HashMap<String, String> {
    headers
        .iter()
        .filter_map(|(name, text)| Some((name.to_string(), text.to_str().ok()?.to_owned())))
        .collect()
}

/// `a=1&b=x%20y`; the last of a repeated name wins.
fn read_query(query: &str) -> HashMap<String, String> {
    query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .map(|pair| {
            let (name, text) = pair.split_once('=').unwrap_or((pair, ""));
            (unescape(name), unescape(text))
        })
        .collect()
}

fn unescape(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = |offset: usize| {
            let digit = *bytes.get(at + offset)? as char;
            digit.to_digit(16).map(|digit| digit as u8)
        };
        match bytes[at] {
            b'+' => out.push(b' '),
            b'%' => match (hex(1), hex(2)) {
                (Some(high), Some(low)) => {
                    out.push(high * 16 + low);
                    at += 2;
                }
                _ => out.push(b'%'),
            },
            byte => out.push(byte),
        }
        at += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn response(reply: Reply) -> Response {
    let mut response = Response::new(Body::from(reply.body));
    *response.status_mut() =
        StatusCode::from_u16(reply.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    let headers = response.headers_mut();
    if let Some(kind) = reply
        .kind
        .and_then(|kind| HeaderValue::from_str(&kind).ok())
    {
        headers.insert(header::CONTENT_TYPE, kind);
    }
    for (name, text) in reply.headers {
        if let Ok(text) = HeaderValue::from_str(&text) {
            headers.insert(name, text);
        }
    }
    response
}

fn refusal(error: &Error) -> Response {
    let detail = match error {
        Error::Request(issue) => value!([{
            "type": issue.kind,
            "loc": issue.at,
            "msg": issue.words,
        }]),
        Error::Database(problem) if error.status() == 500 => {
            eprintln!("database error: {problem}");
            value!("Internal Server Error")
        }
        other => value!(other.to_string()),
    };
    detailed(error.status(), &detail)
}

fn failure(status: u16, words: &str) -> Response {
    detailed(status, &value!(words))
}

fn detailed(status: u16, detail: &serde_json::Value) -> Response {
    response(raw_json(value!({ "detail": detail }).to_string().into_bytes()).status(status))
}

/// Serves until the program is told to stop, then lets answers under way finish.
pub async fn serve(router: Router, port: u16) -> std::io::Result<()> {
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], port))).await?;
    println!("Atlas is on http://{}", listener.local_addr()?);
    axum::serve(listener, router)
        .with_graceful_shutdown(stop_asked())
        .await
}

async fn stop_asked() {
    let interrupt = tokio::signal::ctrl_c();
    #[cfg(unix)]
    {
        let mut terminate =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                .expect("a signal handler can be set");
        tokio::select! {
            _ = interrupt => {}
            _ = terminate.recv() => {}
        }
    }
    #[cfg(not(unix))]
    let _ = interrupt.await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queries() {
        let query = read_query("a=1&b=x%20y+z&start=2026-12-24T00:00:00%2B01:00&c&bad=%zz");
        assert_eq!(query["b"], "x y z");
        assert_eq!(query["start"], "2026-12-24T00:00:00+01:00");
        assert_eq!(query["c"], "");
        assert_eq!(query["bad"], "%zz");
    }
}
