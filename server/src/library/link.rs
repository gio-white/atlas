//! From a pasted link to a title: what the site says about it, through oEmbed where it has it
//! and the page's own tags where it does not.

use std::collections::HashMap;

use serde::Serialize;
use url::Url;

use crate::base::*;
use crate::db::LibraryKind;

#[derive(Debug, Serialize)]
pub struct Suggestion {
    pub link: String,
    pub name: Option<String>,
    pub kind: Option<LibraryKind>,
    pub creator: Option<String>,
    pub image_url: Option<String>,
}

pub fn require_link(url: &str) -> Result<String> {
    let link = url.trim();
    if !is_http(link) || host_of(link).is_empty() {
        return Err(Error::invalid("link must be an http or https URL"));
    }
    Ok(link.to_owned())
}

/// Reads the oEmbed answer first; the page only when that leaves something out.
pub fn look_up(link: &str, read: &dyn Fn(&str) -> Result<String>) -> Result<Suggestion> {
    let oembed: Option<HashMap<String, Value>> = oembed_url(link)
        .and_then(|endpoint| read(&endpoint).ok())
        .and_then(|text| serde_json::from_str(&text).ok());
    let said = |name: &str| {
        let text = oembed.as_ref()?.get(name)?.as_str()?;
        tidy(text)
    };
    let complete = ["title", "author_name", "thumbnail_url"]
        .iter()
        .all(|name| said(name).is_some());
    let meta = match read_meta(link, complete, read) {
        Err(error) if oembed.is_none() => return Err(error),
        meta => meta.unwrap_or_default(),
    };
    let tag = |name: &str| meta.get(name).and_then(|text| tidy(text));
    let author = |name: &str| tag(name).filter(|text| !is_http(text));

    let site = tag("og:site_name").or_else(|| said("provider_name"));
    let name = said("title")
        .or_else(|| tag("og:title"))
        .or_else(|| tag("twitter:title"))
        .or_else(|| tag("title"));
    let image = said("thumbnail_url")
        .or_else(|| tag("og:image:secure_url"))
        .or_else(|| tag("og:image"))
        .or_else(|| tag("twitter:image"));
    Ok(Suggestion {
        link: link.to_owned(),
        name: name.map(|name| without_site(&name, site.as_deref())),
        kind: kind_of(link).or_else(|| kind_of_type(&tag("og:type")?.to_lowercase())),
        creator: said("author_name")
            .or_else(|| tag("music:musician_description"))
            .or_else(|| author("author"))
            .or_else(|| author("book:author"))
            .or_else(|| author("article:author")),
        image_url: image
            .and_then(|image| Url::parse(link).ok()?.join(&image).ok())
            .map(String::from)
            .filter(|image| is_http(image)),
    })
}

fn read_meta(
    link: &str,
    complete: bool,
    read: &dyn Fn(&str) -> Result<String>,
) -> Result<HashMap<String, String>> {
    if complete {
        return Ok(HashMap::new());
    }
    Ok(page_meta(&read(link)?))
}

fn is_http(text: &str) -> bool {
    text.starts_with("http://") || text.starts_with("https://")
}

/// Text with every run of spaces made one; None when nothing is left.
fn tidy(text: &str) -> Option<String> {
    let words: Vec<&str> = text.split_whitespace().collect();
    (!words.is_empty()).then(|| words.join(" "))
}

/// The site's name, without `www.` or `m.`; empty when there is none.
pub fn host_of(link: &str) -> String {
    let url = Url::parse(link).ok();
    let host = url.as_ref().and_then(Url::host_str).unwrap_or("");
    let host = host.strip_prefix("www.").unwrap_or(host);
    host.strip_prefix("m.").unwrap_or(host).to_owned()
}

fn on(host: &str, domain: &str) -> bool {
    host.strip_suffix(domain)
        .is_some_and(|rest| rest.is_empty() || rest.ends_with('.'))
}

fn oembed_url(link: &str) -> Option<String> {
    let host = host_of(link);
    let endpoint = [
        (
            "youtube.com",
            "https://www.youtube.com/oembed?format=json&url=",
        ),
        (
            "youtu.be",
            "https://www.youtube.com/oembed?format=json&url=",
        ),
        ("vimeo.com", "https://vimeo.com/api/oembed.json?url="),
        ("open.spotify.com", "https://open.spotify.com/oembed?url="),
        (
            "soundcloud.com",
            "https://soundcloud.com/oembed?format=json&url=",
        ),
    ]
    .iter()
    .find(|(domain, _)| on(&host, domain))?
    .1;
    let escaped: String = url::form_urlencoded::byte_serialize(link.as_bytes()).collect();
    Some(format!("{endpoint}{}", escaped.replace('+', "%20")))
}

fn kind_of(link: &str) -> Option<LibraryKind> {
    use LibraryKind::*;
    let host = host_of(link);
    let path = Url::parse(link).ok()?.path().to_lowercase();
    if on(&host, "open.spotify.com") {
        let spoken = path.starts_with("/episode") || path.starts_with("/show");
        return Some(if spoken { Podcast } else { Music });
    }
    if on(&host, "imdb.com") && path.starts_with("/title") {
        return Some(Film);
    }
    if on(&host, "themoviedb.org") {
        return [("/tv", Series), ("/movie", Film)]
            .into_iter()
            .find(|(start, _)| path.starts_with(start))
            .map(|(_, kind)| kind);
    }
    [
        ("music.youtube.com", Music),
        ("youtube.com", Video),
        ("youtu.be", Video),
        ("vimeo.com", Video),
        ("twitch.tv", Video),
        ("podcasts.apple.com", Podcast),
        ("overcast.fm", Podcast),
        ("pca.st", Podcast),
        ("music.apple.com", Music),
        ("soundcloud.com", Music),
        ("bandcamp.com", Music),
        ("goodreads.com", Book),
        ("openlibrary.org", Book),
        ("books.google.com", Book),
        ("letterboxd.com", Film),
        ("myanimelist.net", Anime),
        ("anilist.co", Anime),
    ]
    .into_iter()
    .find(|(domain, _)| on(&host, domain))
    .map(|(_, kind)| kind)
}

/// The kind an Open Graph type stands for.
fn kind_of_type(word: &str) -> Option<LibraryKind> {
    Some(match word {
        "video.movie" => LibraryKind::Film,
        "video.tv_show" | "video.episode" => LibraryKind::Series,
        "video.other" | "video" => LibraryKind::Video,
        "music.song" | "music.album" | "music.playlist" | "music.radio_station" => {
            LibraryKind::Music
        }
        "book" | "books.book" => LibraryKind::Book,
        _ => return None,
    })
}

/// "Dune | Goodreads" as "Dune".
fn without_site(name: &str, site: Option<&str>) -> String {
    let known = [
        "YouTube",
        "Spotify",
        "Goodreads",
        "IMDb",
        "Letterboxd",
        "SoundCloud",
    ];
    for site in site.into_iter().chain(known) {
        for mark in ["-", "|", "·", "—", "–"] {
            let ending = format!(" {mark} {site}");
            let Some(at) = name.len().checked_sub(ending.len()).filter(|at| *at > 0) else {
                continue;
            };
            if name
                .get(at..)
                .is_some_and(|end| end.to_lowercase() == ending.to_lowercase())
            {
                return name[..at].trim().to_owned();
            }
        }
    }
    name.to_owned()
}

/// A page's Open Graph, Twitter, and author tags by lowercase name, and its `title`. The first
/// of a repeated tag counts.
fn page_meta(html: &str) -> HashMap<String, String> {
    let mut found: HashMap<String, String> = HashMap::new();
    let mut title = None;
    let mut rest = html;
    while let Some(at) = rest.find('<') {
        rest = &rest[at + 1..];
        if let Some(comment) = rest.strip_prefix("!--") {
            rest = comment.split_once("-->").map_or("", |(_, after)| after);
            continue;
        }
        let end = rest
            .find(|letter: char| !letter.is_ascii_alphanumeric())
            .unwrap_or(rest.len());
        let tag = rest[..end].to_ascii_lowercase();
        rest = &rest[end..];
        if tag.is_empty() {
            continue;
        }
        let attributes = read_attributes(&mut rest);
        rest = rest.strip_prefix('>').unwrap_or(rest);
        match tag.as_str() {
            // Their text is not HTML.
            "script" | "style" => {
                take_until(&mut rest, &format!("</{tag}"));
            }
            "title" if title.is_none() => {
                title = tidy(&unescaped(take_until(&mut rest, "</title")));
            }
            "meta" => {
                let value = |name: &str| attributes.get(name).map(|text| text.trim());
                let key = value("property")
                    .filter(|text| !text.is_empty())
                    .or_else(|| value("name"));
                if let (Some(key), Some(content)) = (key, value("content"))
                    && !key.is_empty()
                    && !content.is_empty()
                {
                    found
                        .entry(key.to_lowercase())
                        .or_insert_with(|| content.to_owned());
                }
            }
            _ => {}
        }
    }
    if let Some(title) = title {
        found.entry("title".into()).or_insert(title);
    }
    found
}

fn unescaped(text: &str) -> String {
    html_escape::decode_html_entities(text).into_owned()
}

/// The text before `mark`, whatever its case, leaving what starts with it.
fn take_until<'a>(rest: &mut &'a str, mark: &str) -> &'a str {
    let at = rest.to_ascii_lowercase().find(mark).unwrap_or(rest.len());
    let (text, after) = rest.split_at(at);
    *rest = after;
    text
}

/// Reads `name="value"` pairs up to the tag's `>`.
fn read_attributes(rest: &mut &str) -> HashMap<String, String> {
    let mut found = HashMap::new();
    loop {
        *rest = rest.trim_start_matches(|letter: char| letter.is_whitespace() || letter == '/');
        if rest.is_empty() || rest.starts_with('>') {
            return found;
        }
        let ends_name = |letter: char| letter.is_whitespace() || "=>/".contains(letter);
        // A stray `=` counts as part of the name, so every round moves on.
        let first = rest.chars().next().map_or(0, char::len_utf8);
        let end = rest[first..]
            .find(ends_name)
            .map_or(rest.len(), |at| at + first);
        let name = rest[..end].to_lowercase();
        *rest = rest[end..].trim_start();
        let Some(value) = rest.strip_prefix('=') else {
            continue;
        };
        *rest = value.trim_start();
        let value = match rest.chars().next() {
            Some(mark @ ('"' | '\'')) => {
                let (value, after) = rest[1..].split_once(mark).unwrap_or((&rest[1..], ""));
                *rest = after;
                value
            }
            _ => {
                let end = rest
                    .find(|letter: char| letter.is_whitespace() || letter == '>')
                    .unwrap_or(rest.len());
                let (value, after) = rest.split_at(end);
                *rest = after;
                value
            }
        };
        found.entry(name).or_insert_with(|| unescaped(value));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pages(pages: &'static [(&str, &str)]) -> impl Fn(&str) -> Result<String> {
        move |url| {
            pages
                .iter()
                .find(|(start, _)| url.starts_with(start))
                .map(|(_, body)| (*body).to_owned())
                .ok_or_else(|| Error::Upstream(format!("no page for {url}")))
        }
    }

    #[test]
    fn oembed_only_for_known_sites() {
        let endpoint = oembed_url("https://open.spotify.com/album/x").unwrap();
        assert_eq!(
            endpoint,
            "https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2Falbum%2Fx"
        );
        assert!(oembed_url("https://youtu.be/abc").is_some());
        assert!(oembed_url("https://www.goodreads.com/book/show/234225").is_none());
        assert!(oembed_url("https://notyoutube.com/x").is_none());
    }

    #[test]
    fn kinds_from_the_address() {
        for (link, kind) in [
            (
                "https://www.youtube.com/watch?v=1",
                Some(LibraryKind::Video),
            ),
            (
                "https://music.youtube.com/watch?v=1",
                Some(LibraryKind::Music),
            ),
            (
                "https://open.spotify.com/episode/1",
                Some(LibraryKind::Podcast),
            ),
            ("https://open.spotify.com/album/1", Some(LibraryKind::Music)),
            (
                "https://www.themoviedb.org/tv/1399",
                Some(LibraryKind::Series),
            ),
            (
                "https://www.imdb.com/title/tt0816692/",
                Some(LibraryKind::Film),
            ),
            ("https://example.com/post", None),
        ] {
            assert_eq!(kind_of(link), kind, "{link}");
        }
    }

    #[test]
    fn a_page_says_what_it_is() {
        let read = pages(&[(
            "https://www.goodreads.com/book",
            r#"<html><head>
            <!-- <title>Not this</title> --><script>"<title>nor this</title>"</script>
            <title>Dune by Frank Herbert | Goodreads</title>
            <meta property="og:title" content="Dune &amp; more | Goodreads"><META property='og:type'
              content=books.book />
            <meta property="og:site_name" content="Goodreads">
            <meta property="og:image" content="/covers/dune.jpg">
            <meta property="og:image" content="/covers/other.jpg">
            <meta name="author" content="Frank   Herbert"></head><svg><title>Icon</title></svg>"#,
        )]);
        let found = look_up("https://www.goodreads.com/book/show/234225", &read).unwrap();
        assert_eq!(found.name.as_deref(), Some("Dune & more"));
        assert_eq!(found.kind, Some(LibraryKind::Book));
        assert_eq!(found.creator.as_deref(), Some("Frank Herbert"));
        let image = "https://www.goodreads.com/covers/dune.jpg";
        assert_eq!(found.image_url.as_deref(), Some(image));
    }

    #[test]
    fn a_complete_oembed_answer_is_enough() {
        let read = pages(&[(
            "https://www.youtube.com/oembed",
            r#"{"title": "But what is a neural network?", "author_name": "3Blue1Brown",
                "thumbnail_url": "https://i.ytimg.com/vi/abc/hqdefault.jpg"}"#,
        )]);
        let found = look_up("https://www.youtube.com/watch?v=abc", &read).unwrap();
        assert_eq!(found.name.as_deref(), Some("But what is a neural network?"));
        assert_eq!(found.creator.as_deref(), Some("3Blue1Brown"));
        assert_eq!(found.kind, Some(LibraryKind::Video));
    }

    #[test]
    fn bad_pages() {
        let read = pages(&[(
            "https://example.com/movie",
            r#"<title>Arrival - YouTube</title><meta property="og:type" content="video.movie">
               <meta property="article:author" content="https://example.com/people/villeneuve">
               <meta property="og:image" content="data:image/png;base64,AAAA"><meta = "#,
        )]);
        let found = look_up("https://example.com/movie", &read).unwrap();
        assert_eq!(found.name.as_deref(), Some("Arrival"));
        assert_eq!(found.kind, Some(LibraryKind::Film));
        assert_eq!((found.creator, found.image_url), (None, None));
        assert!(matches!(
            look_up("https://unreachable.example/", &read),
            Err(Error::Upstream(_))
        ));
        for bad in ["not a link", "ftp://a.b/c", "https://", ""] {
            assert!(require_link(bad).is_err(), "{bad}");
        }
    }
}
