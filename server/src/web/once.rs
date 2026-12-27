//! One thing done once, however often it is sent.
//!
//! A phone that lost the answer to a write can't tell whether the write arrived, so it sends it
//! again with the same `x-atlas-once`. The second time it gets the first answer. Kept in memory:
//! after a restart a repeat is done again, which needs the answer lost and Atlas restarted between
//! the two.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, PoisonError};

use axum::body::{Body, Bytes, to_bytes};
use axum::extract::Request;
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::Response;

const HEADER: &str = "x-atlas-once";
/// Names remembered, and the longest one taken.
const MOST: usize = 256;
const LONGEST: usize = 64;

/// The first answer to a name, once there is one. Whoever holds it is doing the work.
type Turn = Arc<tokio::sync::Mutex<Option<(StatusCode, HeaderMap, Bytes)>>>;

#[derive(Default)]
pub struct Once {
    turns: Mutex<VecDeque<(String, Turn)>>,
}

impl Once {
    fn turn(&self, name: &str) -> Turn {
        let mut turns = self.turns.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((_, turn)) = turns.iter().find(|(known, _)| known == name) {
            return turn.clone();
        }
        if turns.len() == MOST {
            turns.pop_front();
        }
        let turn = Turn::default();
        turns.push_back((name.to_owned(), turn.clone()));
        turn
    }

    /// Lets a request through, or gives the answer its name already got. A refused write changed
    /// nothing, so it is not remembered.
    pub async fn answer(&self, request: Request, next: Next) -> Response {
        let name = request.headers().get(HEADER);
        let name = name.and_then(|name| name.to_str().ok());
        let Some(name) = name.filter(|name| !name.is_empty() && name.len() <= LONGEST) else {
            return next.run(request).await;
        };
        let name = format!("{} {} {name}", request.method(), request.uri().path());
        let turn = self.turn(&name);
        // A repeat that comes while the first is still being done waits for it.
        let mut first = turn.lock().await;
        if let Some((status, headers, body)) = first.as_ref() {
            return build(*status, headers.clone(), body.clone());
        }
        let (parts, body) = next.run(request).await.into_parts();
        let Ok(body) = to_bytes(body, usize::MAX).await else {
            return super::failure(500, "Internal Server Error");
        };
        if parts.status.is_success() {
            *first = Some((parts.status, parts.headers.clone(), body.clone()));
        }
        build(parts.status, parts.headers, body)
    }
}

fn build(status: StatusCode, headers: HeaderMap, body: Bytes) -> Response {
    let mut response = Response::new(Body::from(body));
    *response.status_mut() = status;
    *response.headers_mut() = headers;
    response
}

#[cfg(test)]
mod tests {
    use axum::Router;
    use axum::routing::post;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tower::ServiceExt;

    use super::*;

    /// Sends each name in turn to a route that counts, and gives what came back.
    fn sent(names: &[&str], refuses: bool) -> Vec<(u16, String)> {
        let count = Arc::new(AtomicUsize::new(0));
        let once = Arc::new(Once::default());
        let router = Router::new()
            .route(
                "/things",
                post(move || {
                    let at = count.fetch_add(1, Ordering::SeqCst) + 1;
                    let status = if refuses { 400 } else { 201 };
                    async move { (StatusCode::from_u16(status).unwrap(), at.to_string()) }
                }),
            )
            .layer(axum::middleware::from_fn(move |request, next| {
                let once = once.clone();
                async move { once.answer(request, next).await }
            }));
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let send = |name: &&str| {
            let request = Request::post("/things").header(HEADER, *name);
            let request = request.body(Body::empty()).unwrap();
            runtime.block_on(async {
                let answer = router.clone().oneshot(request).await.unwrap();
                let status = answer.status().as_u16();
                let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
                (status, String::from_utf8(body.to_vec()).unwrap())
            })
        };
        names.iter().map(send).collect()
    }

    fn said(answers: Vec<(u16, String)>) -> Vec<String> {
        answers.into_iter().map(|(_, body)| body).collect()
    }

    #[test]
    fn a_repeat_gets_the_first_answer() {
        let answers = sent(&["a", "a", "b", "a"], false);
        assert!(answers.iter().all(|(status, _)| *status == 201));
        assert_eq!(said(answers), ["1", "1", "2", "1"]);
    }

    #[test]
    fn without_a_name_each_is_done() {
        assert_eq!(said(sent(&["", ""], false)), ["1", "2"]);
    }

    #[test]
    fn a_refused_write_can_be_tried_again() {
        assert_eq!(said(sent(&["a", "a"], true)), ["1", "2"]);
    }
}
