//! The API tables under `docs/` and the server list the same routes.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

/// Plans and the changelog tell of routes that are gone, or never came.
const SKIPPED: [&str; 2] = ["plans", "changelog"];

fn pages(folder: &Path, found: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        if path.is_dir() && !SKIPPED.contains(&name.as_str()) {
            pages(&path, found);
        } else if name.ends_with(".md") {
            found.push(path);
        }
    }
}

/// `GET /habits/{slug}` as "GET /habits/{}", whatever the part is called.
fn plain(method: &str, path: &str) -> String {
    let parts = path.split('/').map(|part| match part.starts_with('{') {
        true => "{}",
        false => part,
    });
    format!("{method} {}", parts.collect::<Vec<_>>().join("/"))
}

/// The paths a row names. After the first, one part alone takes the place of its last:
/// `/habits/{slug}/archive` / `/unarchive`.
fn paths(cell: &str) -> Vec<String> {
    let mut named = cell.split('`').skip(1).step_by(2);
    let Some(first) = named.next().filter(|path| path.starts_with('/')) else {
        return Vec::new();
    };
    let folder = first.rsplit_once('/').unwrap().0;
    let rest = named.map(|path| match path.matches('/').count() {
        1 => format!("{folder}{path}"),
        _ => path.to_owned(),
    });
    std::iter::once(first.to_owned()).chain(rest).collect()
}

/// Every route in a table, and the page it is on.
fn documented() -> BTreeMap<String, String> {
    let docs = Path::new(env!("CARGO_MANIFEST_DIR")).join("../docs");
    let mut files = Vec::new();
    pages(&docs, &mut files);
    let mut found = BTreeMap::new();
    for file in files {
        for line in fs::read_to_string(&file).unwrap().lines() {
            let cells: Vec<&str> = line.split('|').map(str::trim).collect();
            let ["", method, path, ..] = cells[..] else {
                continue;
            };
            let method = method.trim_matches('`');
            if ["GET", "POST", "PUT", "PATCH", "DELETE"].contains(&method) {
                for path in paths(path) {
                    found.insert(plain(method, &path), file.display().to_string());
                }
            }
        }
    }
    found
}

#[test]
fn docs_and_server_have_the_same_routes() {
    let documented = documented();
    let served: Vec<String> = crate::routes()
        .iter()
        .map(|route| plain(route.method, &route.path))
        .collect();
    let missing: Vec<_> = served
        .iter()
        .filter(|route| !documented.contains_key(*route))
        .collect();
    assert!(
        missing.is_empty(),
        "add to the API table of their page in docs/domain/: {missing:#?}"
    );
    let stale: Vec<_> = documented
        .iter()
        .filter(|(route, _)| !served.contains(route))
        .collect();
    assert!(stale.is_empty(), "in the docs, but not served: {stale:#?}");
}

#[test]
fn a_row_can_name_two_routes() {
    assert_eq!(
        paths("`/habits/{slug}/archive` / `/unarchive`"),
        ["/habits/{slug}/archive", "/habits/{slug}/unarchive"]
    );
}
