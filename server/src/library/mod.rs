//! The library: things to read, watch, and listen to, on four shelves, with topics.
//! docs/domain/library.md

mod link;

pub use link::host_of;

use std::cmp::Reverse;
use std::collections::{BTreeSet, HashMap};

use rusqlite::params;
use serde::Serialize;

use crate::app::{Route, delete, get, outside, patch, post, put};
use crate::base::*;
use crate::db::*;

const IMAGE_MAX_BYTES: usize = 2 * 1024 * 1024;
const RECENTLY_FINISHED: usize = 8;

pub fn routes() -> Vec<Route> {
    vec![
        get("/library/dashboard", |store, ask| {
            let as_of = ask.query("as_of")?.unwrap_or_else(|| store.today());
            let period = ask.query("period")?.unwrap_or(Period::Week);
            json(dashboard(store, as_of, period)?)
        }),
        get("/library/topics", |store, ask| {
            json(store.rows::<LibraryTopic>(
                "WHERE ? OR archived_at IS NULL ORDER BY slug",
                [ask.flag("include_archived")?],
            )?)
        }),
        post("/library/topics", |store, ask| {
            let (slug, name) =
                ask.body(|body| Ok((body.need::<String>("slug")?, body.get("name")?)))?;
            let slug = normalize_slug(&slug)?;
            store.free_slug::<LibraryTopic>(&slug)?;
            created(add_topic(store, slug, name)?)
        }),
        get("/library/topics/{slug}", |store, ask| {
            json(topic(store, ask.slug())?)
        }),
        patch("/library/topics/{slug}", |store, ask| {
            let name = ask.body(|body| body.get::<String>("name"))?;
            let mut topic = topic(store, ask.slug())?;
            if let Some(name) = name {
                if name.trim().is_empty() {
                    return Err(Error::invalid("name must be a non-empty string"));
                }
                topic.name = name;
                store.save(&topic)?;
            }
            json(topic)
        }),
        get("/library/titles", list_titles),
        post("/library/titles", |store, ask| {
            let (slug, new) = ask.body(|body| Ok((body.need("slug")?, read_new(body)?)))?;
            created(shown(store, &add_title(store, slug, new)?.slug)?)
        }),
        outside("POST", "/library/lookup", |call| {
            let url = call.request.body(|body| body.need::<String>("url"))?;
            let found = link::look_up(&link::require_link(&url)?, &read_public_page)?;
            let existing = call.store(|store| saved_link(store, &found.link))?;
            json(LookupOut { found, existing })
        }),
        outside("POST", "/library/titles/from-link", |call| {
            let (url, kind, status, topics, note) = call.request.body(|body| {
                Ok((
                    body.need::<String>("url")?,
                    body.get("kind")?,
                    body.or("status", LibraryStatus::Queued)?,
                    body.or("topics", Vec::new())?,
                    body.get("note")?,
                ))
            })?;
            let link = link::require_link(&url)?;
            let new_link = |store: &Store<'_>| match saved_link(store, &link)? {
                Some(slug) => Err(Error::exists(LibraryTitle::NAME, &slug)),
                None => Ok(()),
            };
            call.store(new_link)?;
            let found = link::look_up(&link, &read_public_page)?;
            let Some(name) = found.name else {
                return Err(Error::invalid(
                    "could not find a title at that link; add it by hand",
                ));
            };
            let kind = kind.or(found.kind).unwrap_or(LibraryKind::Other);
            call.store(|store| {
                new_link(store)?;
                let new = NewTitle {
                    creator: found.creator,
                    status,
                    note,
                    topics,
                    link: Some(found.link),
                    image_url: found.image_url,
                    ..NewTitle::named(kind, &name)
                };
                created(shown(
                    store,
                    &add_title(store, free_title_slug(store, &name, kind)?, new)?.slug,
                )?)
            })
        }),
        get("/library/titles/{slug}", |store, ask| {
            json(shown(store, &title(store, ask.slug())?.slug)?)
        }),
        patch("/library/titles/{slug}", update_title),
        delete("/library/titles/{slug}", |store, ask| {
            let title = title(store, ask.slug())?;
            store.run(
                "DELETE FROM library_title_topic WHERE title_id = ?",
                [title.id],
            )?;
            store.delete::<LibraryTitle>(title.id)?;
            empty()
        }),
        put("/library/titles/{slug}/image", |store, ask| {
            let file = ask.file("file")?;
            let mut title = title(store, ask.slug())?;
            let kind = picture_type(&file.kind, file.name.as_deref().unwrap_or_default())?;
            if file.bytes.is_empty() {
                return Err(Error::invalid("image must not be empty"));
            }
            if file.bytes.len() > IMAGE_MAX_BYTES {
                return Err(Error::invalid("image must be at most 2 MiB"));
            }
            title.image_bytes = Some(Blob(file.bytes));
            title.image_media_type = Some(kind.into());
            title.image_url = None;
            store.save(&title)?;
            json(shown(store, &title.slug)?)
        }),
        delete("/library/titles/{slug}/image", |store, ask| {
            let mut title = title(store, ask.slug())?;
            set_image_url(&mut title, None)?;
            store.save(&title)?;
            json(shown(store, &title.slug)?)
        }),
        get("/library/titles/{slug}/image", |store, ask| {
            let title = title(store, ask.slug())?;
            match (title.image_media_type, title.image_bytes) {
                (Some(kind), Some(Blob(bytes))) if !bytes.is_empty() => {
                    Ok(Reply::bytes(kind, bytes))
                }
                _ => Err(Error::no_slug("library_title_image", ask.slug())),
            }
        }),
    ]
}

fn read_public_page(url: &str) -> Result<String> {
    crate::internet::read_public_page(url)
}

// --- Topics ----------------------------------------------------------------------------------

fn topic(store: &Store<'_>, slug: &str) -> Result<LibraryTopic> {
    store.need_slug(&normalize_slug(slug)?)
}

fn add_topic(store: &Store<'_>, slug: String, name: Option<String>) -> Result<LibraryTopic> {
    store.add(LibraryTopic {
        id: 0,
        name: name.unwrap_or_else(|| display_name(&slug)),
        slug,
        archived_at: None,
    })
}

/// Gives a title these topics and no others, making the ones that do not exist yet.
fn tag(store: &Store<'_>, title: i64, slugs: &[String]) -> Result<()> {
    let mut topics = Vec::new();
    for slug in slugs {
        let slug = normalize_slug(slug)?;
        let topic = match store.by_slug::<LibraryTopic>(&slug)? {
            Some(topic) => topic,
            None => add_topic(store, slug, None)?,
        };
        if topic.archived_at.is_some() {
            return Err(Error::Invalid(format!(
                "library_topic {} is archived",
                quoted(&topic.slug)
            )));
        }
        topics.push(topic.id);
    }
    set_topics(store, title, &topics)
}

/// Tags a title with these topics and no others.
pub fn set_topics(store: &Store<'_>, title: i64, topics: &[i64]) -> Result<()> {
    store.run(
        "DELETE FROM library_title_topic WHERE title_id = ?",
        [title],
    )?;
    for topic in topics {
        store.run(
            "INSERT OR IGNORE INTO library_title_topic (title_id, topic_id) VALUES (?, ?)",
            [title, *topic],
        )?;
    }
    Ok(())
}

// --- Titles ----------------------------------------------------------------------------------

#[derive(Clone, Serialize)]
struct TopicRef {
    slug: String,
    name: String,
}

#[derive(Clone, Serialize)]
struct TitleOut {
    slug: String,
    name: String,
    kind: LibraryKind,
    creator: Option<String>,
    recommended_by: Option<String>,
    status: LibraryStatus,
    started_on: Option<Day>,
    finished_on: Option<Day>,
    progress: Option<String>,
    note: Option<String>,
    rating: Option<i64>,
    link: Option<String>,
    topics: Vec<TopicRef>,
    /// Where its poster is: here when it was uploaded, else on the site it was found at.
    image: Option<String>,
    created_at: Instant,
}

/// Titles by slug, without their pictures, which can be 2 MB each.
fn titles(store: &Store<'_>, which: &str, params: impl rusqlite::Params) -> Result<Vec<TitleOut>> {
    let mut topics: HashMap<i64, Vec<TopicRef>> = HashMap::new();
    let tagged = store.query(
        "SELECT title_id, slug, name FROM library_title_topic
         JOIN library_topic ON id = topic_id ORDER BY slug",
        [],
        |row| {
            let topic = TopicRef {
                slug: row.get(1)?,
                name: row.get(2)?,
            };
            Ok((row.get(0)?, topic))
        },
    )?;
    for (title, topic) in tagged {
        topics.entry(title).or_default().push(topic);
    }
    store.query(
        &format!(
            "SELECT id, slug, name, kind, creator, recommended_by, status, started_on,
                    finished_on, progress, note, rating, link, image_url, image_media_type,
                    created_at
             FROM library_title WHERE {which} ORDER BY slug"
        ),
        params,
        |row| {
            let slug: String = row.get(1)?;
            let uploaded: Option<String> = row.get(14)?;
            Ok(TitleOut {
                image: match uploaded {
                    Some(_) => Some(format!("/library/titles/{slug}/image")),
                    None => row.get(13)?,
                },
                slug,
                name: row.get(2)?,
                kind: row.get(3)?,
                creator: row.get(4)?,
                recommended_by: row.get(5)?,
                status: row.get(6)?,
                started_on: row.get(7)?,
                finished_on: row.get(8)?,
                progress: row.get(9)?,
                note: row.get(10)?,
                rating: row.get(11)?,
                link: row.get(12)?,
                topics: topics.remove(&row.get(0)?).unwrap_or_default(),
                created_at: row.get(15)?,
            })
        },
    )
}

fn list_titles(store: &Store<'_>, ask: &Request) -> Result<Reply> {
    let kind: Option<LibraryKind> = ask.query("kind")?;
    let status: Option<LibraryStatus> = ask.query("status")?;
    let include_archived = ask.flag("include_archived")?;
    let wanted: Option<String> = ask.query("topic")?;
    let wanted = wanted.map(|slug| topic(store, &slug)).transpose()?;
    json(titles(
        store,
        "(?1 OR archived_at IS NULL) AND (?2 IS NULL OR kind = ?2)
             AND (?3 IS NULL OR status = ?3)
             AND (?4 IS NULL OR id IN
                 (SELECT title_id FROM library_title_topic WHERE topic_id = ?4))",
        params![include_archived, kind, status, wanted.map(|topic| topic.id)],
    )?)
}

fn title(store: &Store<'_>, slug: &str) -> Result<LibraryTitle> {
    store.need_slug(&normalize_slug(slug)?)
}

fn shown(store: &Store<'_>, slug: &str) -> Result<TitleOut> {
    let found = titles(store, "slug = ?", [slug])?;
    found
        .into_iter()
        .next()
        .ok_or_else(|| Error::no_slug(LibraryTitle::NAME, slug))
}

pub struct NewTitle {
    pub kind: LibraryKind,
    pub name: Option<String>,
    pub creator: Option<String>,
    pub recommended_by: Option<String>,
    pub status: LibraryStatus,
    pub started_on: Option<Day>,
    pub finished_on: Option<Day>,
    pub progress: Option<String>,
    pub note: Option<String>,
    pub rating: Option<i64>,
    pub link: Option<String>,
    pub topics: Vec<String>,
    pub image_url: Option<String>,
}

impl NewTitle {
    pub fn named(kind: LibraryKind, name: &str) -> Self {
        Self {
            kind,
            name: Some(name.into()),
            creator: None,
            recommended_by: None,
            status: LibraryStatus::Queued,
            started_on: None,
            finished_on: None,
            progress: None,
            note: None,
            rating: None,
            link: None,
            topics: Vec::new(),
            image_url: None,
        }
    }
}

fn read_new(body: &mut Fields) -> Result<NewTitle, Issue> {
    Ok(NewTitle {
        kind: body.need("kind")?,
        name: body.get("name")?,
        creator: body.get("creator")?,
        recommended_by: body.get("recommended_by")?,
        status: body.or("status", LibraryStatus::Queued)?,
        started_on: body.get("started_on")?,
        finished_on: body.get("finished_on")?,
        progress: body.get("progress")?,
        note: body.get("note")?,
        rating: body.get("rating")?,
        link: body.get("link")?,
        topics: body.or("topics", Vec::new())?,
        image_url: body.get("image_url")?,
    })
}

pub fn add_title(store: &Store<'_>, slug: String, new: NewTitle) -> Result<LibraryTitle> {
    let slug = normalize_slug(&slug)?;
    store.free_slug::<LibraryTitle>(&slug)?;
    let mut title = LibraryTitle {
        id: 0,
        name: match new.name {
            Some(name) => require_name(&name)?,
            None => display_name(&slug),
        },
        slug,
        kind: new.kind,
        creator: clean(new.creator.as_deref()),
        recommended_by: clean(new.recommended_by.as_deref()),
        status: new.status,
        started_on: new.started_on,
        finished_on: new.finished_on,
        progress: clean(new.progress.as_deref()),
        note: clean(new.note.as_deref()),
        rating: check_rating(new.rating)?,
        link: check_link(new.link)?,
        image_url: None,
        image_bytes: None,
        image_media_type: None,
        archived_at: None,
        created_at: store.now(),
    };
    set_image_url(&mut title, new.image_url)?;
    stamp_status(store, &mut title, new.status);
    store.insert(&mut title)?;
    tag(store, title.id, &new.topics)?;
    Ok(title)
}

fn update_title(store: &Store<'_>, ask: &Request) -> Result<Reply> {
    let sent = ask.body(|body| {
        Ok((
            body.get::<String>("name")?,
            body.get("kind")?,
            body.sent::<String>("creator")?,
            body.sent::<String>("recommended_by")?,
            body.get("status")?,
            body.sent("started_on")?,
            body.sent("finished_on")?,
            body.sent::<String>("progress")?,
            body.sent::<String>("note")?,
            body.sent("rating")?,
            body.sent("link")?,
            (body.get::<Vec<String>>("topics")?, body.sent("image_url")?),
        ))
    })?;
    let (
        name,
        kind,
        creator,
        recommended_by,
        status,
        started_on,
        finished_on,
        progress,
        note,
        rating,
        link,
        (topics, image_url),
    ) = sent;
    let mut title = title(store, ask.slug())?;
    if let Some(name) = name {
        title.name = require_name(&name)?;
    }
    title.kind = kind.unwrap_or(title.kind);
    let text = |sent: Option<Option<String>>, column: &mut Option<String>| {
        if let Some(text) = sent {
            *column = clean(text.as_deref());
        }
    };
    text(creator, &mut title.creator);
    text(recommended_by, &mut title.recommended_by);
    text(progress, &mut title.progress);
    text(note, &mut title.note);
    title.started_on = started_on.unwrap_or(title.started_on);
    title.finished_on = finished_on.unwrap_or(title.finished_on);
    if let Some(rating) = rating {
        title.rating = check_rating(rating)?;
    }
    if let Some(link) = link {
        title.link = check_link(link)?;
    }
    if let Some(status) = status {
        stamp_status(store, &mut title, status);
    }
    if let Some(topics) = topics {
        tag(store, title.id, &topics)?;
    }
    if let Some(url) = image_url {
        set_image_url(&mut title, url)?;
    }
    store.save(&title)?;
    json(shown(store, &title.slug)?)
}

/// Starting or finishing a title dates it today, unless it has a date.
fn stamp_status(store: &Store<'_>, title: &mut LibraryTitle, status: LibraryStatus) {
    title.status = status;
    match status {
        LibraryStatus::InProgress => title.started_on.get_or_insert(store.today()),
        LibraryStatus::Done => title.finished_on.get_or_insert(store.today()),
        _ => return,
    };
}

fn require_name(name: &str) -> Result<String> {
    clean(Some(name)).ok_or_else(|| Error::invalid("name must be a non-empty string"))
}

pub fn check_rating(rating: Option<i64>) -> Result<Option<i64>> {
    match rating {
        Some(stars) if !(1..=5).contains(&stars) => {
            Err(Error::invalid("rating must be between 1 and 5"))
        }
        rating => Ok(rating),
    }
}

/// A web address, or none. Anything else could be code the page would run when you click it.
fn check_address(what: &str, url: Option<String>) -> Result<Option<String>> {
    match clean(url.as_deref()) {
        Some(url) if !url.starts_with("http://") && !url.starts_with("https://") => Err(
            Error::Invalid(format!("{what} must be an http or https URL")),
        ),
        url => Ok(url),
    }
}

pub fn check_link(link: Option<String>) -> Result<Option<String>> {
    check_address("link", link)
}

/// Points the poster at a web address, or at nothing. An uploaded picture goes either way.
fn set_image_url(title: &mut LibraryTitle, url: Option<String>) -> Result<()> {
    title.image_url = check_image_url(url)?;
    title.image_bytes = None;
    title.image_media_type = None;
    Ok(())
}

pub fn check_image_url(url: Option<String>) -> Result<Option<String>> {
    check_address("image_url", url)
}

/// The type a poster is served as: one of a few pictures, never what the sender claims.
pub fn picture_type(claimed: &str, file_name: &str) -> Result<&'static str> {
    let claimed = claimed
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_lowercase();
    let known = [
        ("image/jpeg", ".jpg"),
        ("image/jpeg", ".jpeg"),
        ("image/png", ".png"),
        ("image/webp", ".webp"),
        ("image/gif", ".gif"),
    ];
    if claimed == "image/jpg" {
        return Ok("image/jpeg");
    }
    let name = file_name.to_lowercase();
    known
        .iter()
        .find(|(kind, _)| *kind == claimed)
        .or_else(|| known.iter().find(|(_, ending)| name.ends_with(ending)))
        .map(|(kind, _)| *kind)
        .ok_or_else(|| Error::invalid("image must be jpeg, png, webp, or gif"))
}

// --- Titles from a link ----------------------------------------------------------------------

#[derive(Serialize)]
struct LookupOut {
    #[serde(flatten)]
    found: link::Suggestion,
    /// The slug of the title that already has this link.
    existing: Option<String>,
}

fn saved_link(store: &Store<'_>, link: &str) -> Result<Option<String>> {
    let found = store.query(
        "SELECT slug FROM library_title WHERE link = ? ORDER BY id LIMIT 1",
        [link],
        |row| row.get(0),
    )?;
    Ok(found.into_iter().next())
}

/// A slug from the name; one that is taken gets the kind, then a number.
fn free_title_slug(store: &Store<'_>, name: &str, kind: LibraryKind) -> Result<String> {
    let mut base = slug_from_name(name).unwrap_or_default();
    base.truncate(60);
    let base = match base.trim_end_matches('-') {
        "" => kind.word().replace('_', "-"),
        base => base.to_owned(),
    };
    let with_kind = format!("{base}-{kind}");
    let numbered = (2..).map(|number| format!("{with_kind}-{number}"));
    for slug in [base, with_kind.clone()].into_iter().chain(numbered) {
        if store.by_slug::<LibraryTitle>(&slug)?.is_none() {
            return Ok(slug);
        }
    }
    unreachable!("the numbers do not end")
}

// --- Dashboard -------------------------------------------------------------------------------

#[derive(Serialize)]
struct KindCount {
    kind: LibraryKind,
    count: usize,
    share: f64,
}

#[derive(Serialize)]
struct TopicCount {
    slug: String,
    name: String,
    count: usize,
    share: f64,
}

#[derive(Default, Serialize)]
struct Shelves {
    queued: Vec<TitleOut>,
    in_progress: Vec<TitleOut>,
    done: Vec<TitleOut>,
    dropped: Vec<TitleOut>,
}

#[derive(Serialize)]
struct LibraryDashboard {
    period: Period,
    as_of: Day,
    range_start: Day,
    range_end: Day,
    finished_in_range: usize,
    started_in_range: usize,
    queued: usize,
    in_progress: usize,
    done: usize,
    dropped: usize,
    by_kind: Vec<KindCount>,
    by_topic: Vec<TopicCount>,
    recently_finished: Vec<TitleOut>,
    library: Shelves,
}

/// The shelves as they are now, and what was started and finished in the period up to `as_of`.
fn dashboard(store: &Store<'_>, as_of: Day, period: Period) -> Result<LibraryDashboard> {
    let start = period.around(as_of).0;
    let inside = |day: Option<Day>| day.is_some_and(|day| (start..=as_of).contains(&day));

    let mut shelves = Shelves::default();
    let mut started = 0;
    for title in titles(store, "archived_at IS NULL", [])? {
        started += usize::from(inside(title.started_on));
        match title.status {
            LibraryStatus::Queued => &mut shelves.queued,
            LibraryStatus::InProgress => &mut shelves.in_progress,
            LibraryStatus::Done => &mut shelves.done,
            LibraryStatus::Dropped => &mut shelves.dropped,
        }
        .push(title);
    }
    let name = |title: &TitleOut| title.name.to_lowercase();
    shelves.queued.sort_by_key(name);
    shelves.dropped.sort_by_key(name);
    (shelves.in_progress).sort_by_key(|title| (Reverse(title.started_on), name(title)));
    (shelves.done).sort_by_key(|title| (Reverse(title.finished_on), name(title)));

    let finished: Vec<&TitleOut> = shelves
        .done
        .iter()
        .filter(|title| inside(title.finished_on))
        .collect();
    let share = |count: usize| count as f64 / finished.len() as f64;
    let mut by_kind: Vec<KindCount> = LibraryKind::ALL
        .iter()
        .map(|kind| {
            (
                kind,
                finished.iter().filter(|title| title.kind == *kind).count(),
            )
        })
        .filter(|(_, count)| *count > 0)
        .map(|(kind, count)| KindCount {
            kind: *kind,
            count,
            share: share(count),
        })
        .collect();
    by_kind.sort_by_key(|row| (Reverse(row.count), row.kind.word()));
    let topics: BTreeSet<(&str, &str)> = finished
        .iter()
        .flat_map(|title| &title.topics)
        .map(|topic| (topic.slug.as_str(), topic.name.as_str()))
        .collect();
    let mut by_topic: Vec<TopicCount> = topics
        .into_iter()
        .map(|(slug, name)| {
            let has = |title: &&&TitleOut| title.topics.iter().any(|topic| topic.slug == slug);
            let count = finished.iter().filter(has).count();
            TopicCount {
                slug: slug.into(),
                name: name.into(),
                count,
                share: share(count),
            }
        })
        .collect();
    by_topic.sort_by_key(|row| Reverse(row.count));

    Ok(LibraryDashboard {
        period,
        as_of,
        range_start: start,
        range_end: as_of,
        finished_in_range: finished.len(),
        started_in_range: started,
        queued: shelves.queued.len(),
        in_progress: shelves.in_progress.len(),
        done: shelves.done.len(),
        dropped: shelves.dropped.len(),
        by_kind,
        by_topic,
        recently_finished: shelves
            .done
            .iter()
            .filter(|title| title.finished_on.is_some_and(|day| day <= as_of))
            .take(RECENTLY_FINISHED)
            .cloned()
            .collect(),
        library: shelves,
    })
}

/// How many titles were finished on each day; days with none are left out.
pub fn finished_by_day(store: &Store<'_>, start: Day, end: Day) -> Result<HashMap<Day, i64>> {
    let days = store.query(
        "SELECT finished_on, count(*) FROM library_title
         WHERE status = 'DONE' AND finished_on BETWEEN ? AND ? GROUP BY finished_on",
        [start, end],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    Ok(days.into_iter().collect())
}
