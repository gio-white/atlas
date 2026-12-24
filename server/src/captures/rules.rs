//! From what you said to proposed items: cleaning the text, splitting it, telling what each
//! part is, and ranking where it could go. A local language model can do the splitting and
//! telling instead (`model.rs`); these rules always work, and both end in `read_item`, so the
//! same words always give the same title, date, value, and places. docs/domain/capture.md

use std::collections::HashSet;

use super::pattern::{Pattern, patterns};
use super::when::{When, fold, read_when, strip_when};
use crate::base::*;
use crate::db::{ItemKind, PlaceKind, TaskPriority};

const TITLE_MOST: usize = 80;
const PLACES_MOST: usize = 3;

/// Something in Atlas that an item could go under or act on.
#[derive(Clone, Debug, PartialEq)]
pub struct Known {
    pub kind: Thing,
    /// The id of a quest item or task, the slug of a habit or metric.
    pub key: String,
    pub label: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Thing {
    Place(PlaceKind),
    Metric,
}

/// What exists, for the splitting to refer to.
#[derive(Default)]
pub struct Catalog {
    pub places: Vec<Known>,
    pub habits: Vec<Known>,
    pub metrics: Vec<Known>,
    pub tasks: Vec<Known>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Guess {
    pub kind: PlaceKind,
    pub key: String,
    pub label: String,
    pub score: f64,
}

/// One item a capture proposes, before you see it.
#[derive(Clone, Debug)]
pub struct Proposal {
    pub kind: ItemKind,
    pub title: String,
    pub body: Option<String>,
    /// Your exact words.
    pub span: String,
    pub when: When,
    pub priority: Option<TaskPriority>,
    /// What it acts on.
    pub target: Option<String>,
    pub value: Option<f64>,
    pub places: Vec<Guess>,
    /// False when the words never name what the item acts on, or a model skipped them, so it
    /// waits for you even if its kind is usually filed at once.
    pub sure: bool,
}

impl ItemKind {
    /// What an item of this kind can go under.
    pub fn places(self) -> &'static [PlaceKind] {
        use PlaceKind::*;
        match self {
            Self::Task => &[Ambition, Goal, Milestone, Chapter, SideQuest],
            Self::Note => PlaceKind::ALL,
            Self::Goal => &[Ambition],
            _ => &[],
        }
    }

    /// What an item of this kind acts on.
    pub fn acts_on(self) -> Option<Thing> {
        match self {
            Self::HabitTick => Some(Thing::Place(PlaceKind::Habit)),
            Self::CompleteTask => Some(Thing::Place(PlaceKind::Task)),
            Self::MetricValue => Some(Thing::Metric),
            _ => None,
        }
    }

    /// Filed at once, with an undo. Everything else waits for your approval.
    pub fn files_itself(self) -> bool {
        matches!(self, Self::Note | Self::HabitTick)
    }

    /// The words that announce an item of this kind ("remember to", "nuovo obiettivo").
    fn lead(self) -> Option<&'static Pattern> {
        match self {
            Self::Note => Some(&NOTE_LEAD),
            Self::Ambition => Some(&AMBITION_LEAD),
            Self::SideQuest => Some(&SIDE_QUEST_LEAD),
            Self::Goal => Some(&GOAL_LEAD),
            Self::Task => Some(&TASK_LEAD),
            _ => None,
        }
    }
}

patterns! {
    FILLERS = concat!(
        r"(?i)(?<![\w'])(?:u+m+|u+h+|e+h*m+|hmm+|mmm+|er+m*|ah+|like,|you know,|tipo,|cioè,|",
        r"insomma,)(?![\w'])[,]?",
    );
    SPACES = r"\s+";
    SPACE_BEFORE_MARK = r"\s+([,.;:!?])";
    TIGHT_MARK = r"([,.;:!?])(?=[^\s\d,.;:!?])";
    TWO_COMMAS = r",\s*,";

    SPLIT = concat!(
        r"(?i)(?<=[.!?;])\s+|\n+",
        r"|,?\s+(?:and then|and also|also|then|plus|e poi|poi|inoltre|e anche)\s+",
        r"|,\s+(?:and|e)\s+",
    );
    NOTE_LEAD = concat!(
        r"(?i)^(?:note(?:\s+to\s+self)?|nota|idea|thought|pensiero|remember that|ricorda che|",
        r"i think|i feel|i noticed|penso che|mi sembra|ho notato)\b[:,.]?\s*",
    );
    GOAL_LEAD = concat!(
        r"(?i)^(?:new goal|goal|my goal is|i want to|obiettivo|nuovo obiettivo|voglio)\b[:,.]?\s*",
        r"(?:to\s+)?",
    );
    SIDE_QUEST_LEAD = concat!(
        r"(?i)^(?:new side quest|side quest|new project|project|progetto|nuovo progetto)\b",
        r"[:,.]?\s*",
    );
    AMBITION_LEAD = concat!(
        r"(?i)^(?:new ambition|ambition|ambizione|i want to become|voglio diventare)\b[:,.]?\s*",
    );
    DONE_LEAD = concat!(
        r"(?i)^(?:i\s+)?(?:did|done|finished|completed|just did|i've done|ho fatto|fatto|",
        r"ho finito|finito|completato|ho completato)\b[:,.]?\s*",
        r"(?:my\s+|the\s+|il\s+|la\s+|lo\s+|i\s+|le\s+)?",
    );
    TASK_LEAD = concat!(
        r"(?i)^(?:i\s+(?:need|have|must|should|want)\s+to|i've got to|i gotta|remember to|",
        r"don't forget to|remind me to|need to|have to|todo|to do|",
        r"devo|dovrei|ricordami di|ricordarmi di|non dimenticare di|bisogna)\b[:,.]?\s*",
    );
    HIGH = concat!(
        r"(?i)\b(?:urgent|urgently|asap|important|high priority|top priority|",
        r"urgente|importante|priorit[aà] alta|alta priorit[aà])\b[,.:]?",
    );
    LOW = concat!(
        r"(?i)\b(?:low priority|no rush|whenever|bassa priorit[aà]|priorit[aà] bassa|",
        r"senza fretta)\b[,.:]?",
    );
    OPENING = concat!(
        r"(?i)^(?:(?:so|ok|okay|well|also|and|then|right|allora|quindi|poi|anche|e|ecco)\b",
        r"[,]?\s*)+",
    );
    /// A cue said on its own. Speech to text often ends it with a full stop ("Idea. Look for
    /// flats"), so it is joined back to the sentence it introduces.
    LONE_CUE = concat!(
        r"(?i)^(?:(?:so|ok|okay|and|also|then|allora|poi|e)[,]?\s+)?",
        r"(?:note(?:\s+to\s+self)?|nota|idea|thought|pensiero|(?:new\s+)?(?:goal|side quest|",
        r"project|ambition)|(?:nuovo\s+)?(?:obiettivo|progetto)|ambizione|todo|to do|",
        r"urgent|important|high priority|low priority|no rush|urgente|importante|",
        r"alta priorit[aà]|bassa priorit[aà]|senza fretta)[.:,!;]*$",
    );
    NUMBER = r"\b\d+(?:[.,]\d+)?\b";
    PLAIN_WORD = r"[a-z0-9]+";
}

const SMALL_WORDS: &str = "a an the and or of to in on at for with my me i is it be do this that \
    il lo la le gli un una uno di da del della dei delle per con su e o che mi mio mia devo \
    voglio fare";

fn is_small(word: &str) -> bool {
    word.len() < 3 || SMALL_WORDS.split(' ').any(|small| small == word)
}

// --- Cleaning and splitting --------------------------------------------------------------------

/// Filler words out, spaces and punctuation tidied, a capital first. Your own wording stays.
pub fn clean_transcript(said: &str) -> String {
    let text = FILLERS.swap(said, " ");
    let text = SPACES.swap(&text, " ");
    let text = SPACE_BEFORE_MARK.swap(text.trim(), "$1");
    let text = TIGHT_MARK.swap(&text, "$1 ");
    let text = TWO_COMMAS.swap(&text, ",");
    sentence(text.trim_matches([' ', ',']))
}

fn capital(text: &str) -> String {
    let mut letters = text.chars();
    let first = letters.next().into_iter().flat_map(char::to_uppercase);
    first.chain(letters).collect()
}

/// A capital first and a full stop at the end.
fn sentence(text: &str) -> String {
    let mut text = capital(text.trim());
    if !text.is_empty() && !text.ends_with(['.', '!', '?']) {
        text.push('.');
    }
    text
}

fn title(words: &str) -> String {
    let whole = capital(words.trim_matches([' ', ',', ';', ':', '.', '-']));
    if whole.chars().count() <= TITLE_MOST {
        return whole;
    }
    let cut: String = whole.chars().take(TITLE_MOST - 1).collect();
    format!(
        "{}…",
        cut.rsplit_once(' ').map_or(cut.as_str(), |(kept, _)| kept)
    )
}

/// Cleaned text as proposed items. There is at least one for any text, so nothing is lost.
pub fn propose(text: &str, catalog: &Catalog, today: Day) -> Vec<Proposal> {
    let clauses = split_clauses(text);
    let clauses = clauses.iter();
    clauses
        .map(|clause| label(clause, catalog, today))
        .collect()
}

fn split_clauses(text: &str) -> Vec<String> {
    let mut clauses = Vec::new();
    let mut cue = String::new();
    for part in SPLIT.split(text) {
        let part = part.trim_matches([' ', ',', ';']);
        if !part.chars().any(char::is_alphanumeric) {
            continue;
        }
        let joined = format!("{cue} {part}").trim().to_owned();
        if LONE_CUE.is_in(part) {
            cue = joined;
        } else {
            clauses.push(joined);
            cue.clear();
        }
    }
    if !cue.is_empty() {
        clauses.push(cue);
    }
    clauses
}

// --- What each part is -------------------------------------------------------------------------

/// Tells a clause's kind and what it acts on, then reads its fields.
fn label(clause: &str, catalog: &Catalog, today: Day) -> Proposal {
    let read = |kind, known| read_item(kind, clause, catalog, today, known);
    let (words, _) = bare(clause);
    if NOTE_LEAD.is_in(&words) {
        return read(ItemKind::Note, None);
    }
    if let Some(done) = DONE_LEAD.after(&words) {
        if let habit @ Some(_) = best_match(done, &catalog.habits) {
            return read(ItemKind::HabitTick, habit);
        }
        if let task @ Some(_) = best_match(done, &catalog.tasks) {
            return read(ItemKind::CompleteTask, task);
        }
    }
    if said_number(&words, today).is_some()
        && let metric @ Some(_) = best_match(&words, &catalog.metrics)
    {
        return read(ItemKind::MetricValue, metric);
    }
    let kind = [ItemKind::Ambition, ItemKind::SideQuest, ItemKind::Goal]
        .into_iter()
        .find(|kind| kind.lead().is_some_and(|lead| lead.is_in(&words)));
    read(kind.unwrap_or(ItemKind::Task), None)
}

/// The item your words describe, once its kind is known. `known` is what it acts on, or the
/// place it was matched to.
pub fn read_item(
    kind: ItemKind,
    span: &str,
    catalog: &Catalog,
    today: Day,
    known: Option<&Known>,
) -> Proposal {
    let span = span.trim();
    let (words, priority) = bare(span);
    let when = read_when(&words, today);
    let mut item = Proposal {
        kind,
        title: known.map_or_else(String::new, |known| known.label.clone()),
        body: None,
        span: span.to_owned(),
        when: When::default(),
        priority: None,
        target: known.map(|known| known.key.clone()),
        value: None,
        places: Vec::new(),
        sure: true,
    };
    let value = said_number(&words, today);
    match (kind, known) {
        (ItemKind::CompleteTask, Some(_)) => return item,
        (ItemKind::MetricValue, Some(_)) if value.is_none() => {}
        (ItemKind::HabitTick | ItemKind::MetricValue, Some(_)) => {
            // What you did is never in the future.
            let past = when.day.filter(|day| *day <= today);
            item.when = When {
                day: past.or(Some(today)),
                words: when.words,
                ..When::default()
            };
            item.value = value.filter(|_| kind == ItemKind::MetricValue);
            return item;
        }
        _ => {}
    }
    item.target = None;
    // A tick, value, or completion that names nothing Atlas knows is kept as a note.
    item.kind = if kind.acts_on().is_some() {
        ItemKind::Note
    } else {
        kind
    };
    let lead = item.kind.lead().and_then(|lead| lead.after(&words));
    let rest = lead.map(str::trim).filter(|rest| !rest.is_empty());
    let rest = rest.unwrap_or(&words);
    if item.kind == ItemKind::Note {
        let pool = catalog.places.iter().chain(&catalog.habits);
        item.title = title(rest);
        item.body = Some(sentence(rest));
        item.places = places(rest, pool, item.kind, known);
        return item;
    }
    item.when = match when.day {
        _ if item.kind == ItemKind::Task => when,
        None => When::default(),
        day => When {
            day,
            words: when.words,
            ..When::default()
        },
    };
    let stripped = strip_when(rest, &item.when);
    let name = if stripped.is_empty() { rest } else { &stripped };
    item.title = title(name);
    item.priority = priority;
    item.places = places(name, &catalog.places, item.kind, known);
    item
}

/// The clause without its full stop, priority words, and "so" or "allora"; and the priority.
fn bare(clause: &str) -> (String, Option<TaskPriority>) {
    let words = clause.trim().trim_end_matches(['.', '!', '?']);
    let (left, priority) = if HIGH.is_in(words) {
        (HIGH.swap(words, ""), Some(TaskPriority::High))
    } else if LOW.is_in(words) {
        (LOW.swap(words, ""), Some(TaskPriority::Low))
    } else {
        (words.to_owned(), None)
    };
    let left = super::when::one_space(&left);
    let left = left.trim_matches([' ', ',']);
    let opened = OPENING.swap(left, "");
    let found = [opened.as_str(), left, words];
    let found = found.into_iter().find(|text| !text.is_empty());
    (found.unwrap_or_default().to_owned(), priority)
}

/// The first number that is not part of a date or time.
fn said_number(words: &str, today: Day) -> Option<f64> {
    let words = strip_when(words, &read_when(words, today));
    NUMBER.find(&words)?.as_str().replace(',', ".").parse().ok()
}

/// Whether the words open like something still to do ("remember to", "devo").
pub fn says_to_do(span: &str) -> bool {
    TASK_LEAD.is_in(&bare(span).0)
}

// --- Checking a model's work -------------------------------------------------------------------

/// `span`, or the clause it came from when a model copied the words but left out their date
/// ("domani dalle 9 alle 11 lavoro sulla tesi" cut to "lavoro sulla tesi"). A clause that several
/// items share keeps its date where the model put it.
pub fn whole_span(span: &str, text: &str, spans: &[String], today: Day) -> String {
    let words = tokens(span);
    if words.is_empty() || !read_when(span, today).is_empty() {
        return span.to_owned();
    }
    let clause = split_clauses(text)
        .into_iter()
        .find(|clause| words.is_subset(&tokens(clause)) && !read_when(clause, today).is_empty());
    let Some(clause) = clause else {
        return span.to_owned();
    };
    let inside = tokens(&clause);
    let sharing = spans.iter().map(|span| tokens(span));
    let sharing = sharing.filter(|words| !words.is_empty() && words.is_subset(&inside));
    if sharing.count() == 1 {
        clause
    } else {
        span.to_owned()
    }
}

/// "I had an idea", "so that is a new goal": words about the item next to them, not an item.
const ANNOUNCING: &str = "had have idea thought note new goal task project side quest nota nuovo";

/// Items for the clauses that `items` do not cover, so nothing you said is lost when a model
/// skips it. A clause is covered when at least half of its words are in the items, leaving out
/// its date and cue words.
pub fn left_out(text: &str, items: &[Proposal], catalog: &Catalog, today: Day) -> Vec<Proposal> {
    let covered: HashSet<String> = items.iter().flat_map(|item| tokens(&item.span)).collect();
    let announcing = tokens(ANNOUNCING);
    let nothing = Catalog::default();
    let clauses = split_clauses(text).into_iter().filter(|clause| {
        let words = tokens(&label(clause, &nothing, today).title);
        !words.is_subset(&announcing) && words.intersection(&covered).count() * 2 < words.len()
    });
    clauses
        .map(|clause| left_over(&clause, catalog, today))
        .collect()
}

/// What the rules clearly read in a clause the model skipped, else a note. It waits for you
/// either way.
fn left_over(clause: &str, catalog: &Catalog, today: Day) -> Proposal {
    let mut item = label(clause, catalog, today);
    let planned = item.when.start.is_some() || item.when.day.is_some_and(|day| day > today);
    if item.kind == ItemKind::Task && !planned && !says_to_do(clause) {
        item = read_item(ItemKind::Note, clause, catalog, today, None);
    }
    item.sure = false;
    item
}

// --- Where it fits -----------------------------------------------------------------------------

/// The words that carry the meaning, without their endings.
fn tokens(text: &str) -> HashSet<String> {
    let folded = fold(text);
    let words = PLAIN_WORD.words(&folded).filter(|word| !is_small(word));
    words.map(|word| stem(word).to_owned()).collect()
}

fn stem(word: &str) -> &str {
    let endings = ["ing", "es", "s", "i", "e", "a", "o"];
    let mut stems = endings
        .iter()
        .filter_map(|ending| word.strip_suffix(ending));
    if word.len() > 4 {
        stems.next().unwrap_or(word)
    } else {
        word
    }
}

/// Share of `name`'s words that are in `text`. One that only starts alike ("tax", "taxes")
/// counts a little less.
pub fn similarity(text: &str, name: &str) -> f64 {
    let (said, named) = (tokens(text), tokens(name));
    if said.is_empty() || named.is_empty() {
        return 0.0;
    }
    let alike = |word: &String| {
        said.iter().any(|other| {
            other.len() >= 4 && (other.starts_with(word.as_str()) || word.starts_with(other))
        })
    };
    let (same, other): (Vec<_>, Vec<_>) = named.iter().partition(|word| said.contains(*word));
    let close = other.into_iter().filter(|word| alike(word)).count();
    (same.len() as f64 + 0.6 * close as f64) / named.len() as f64
}

/// Whether `text` says the name: at least half of its words, in any form ("meditated" names
/// Meditation, "push-ups" names Pushups).
pub fn names(text: &str, known: &Known) -> bool {
    let (text, label) = (fold(text), fold(&known.label));
    let said: Vec<&str> = PLAIN_WORD.words(&text).collect();
    let joined = said.concat();
    let wanted: HashSet<&str> = PLAIN_WORD
        .words(&label)
        .filter(|word| !is_small(word))
        .collect();
    let found = wanted
        .iter()
        .filter(|word| joined.contains(**word) || said.iter().any(|other| same_word(word, other)));
    !wanted.is_empty() && found.count() * 2 >= wanted.len()
}

/// The same word in another form: alike in all but the ending ("chiamo", "chiama").
pub fn same_word(a: &str, b: &str) -> bool {
    let shorter = a.chars().count().min(b.chars().count());
    let stem = shorter.saturating_sub(3).max(4);
    a == b || (shorter >= 4 && a.chars().take(stem).eq(b.chars().take(stem)))
}

/// The best places for `text`, led by `known` when something already matched the item to it.
fn places<'a>(
    text: &str,
    pool: impl IntoIterator<Item = &'a Known>,
    kind: ItemKind,
    known: Option<&Known>,
) -> Vec<Guess> {
    let guess = |known: &Known, score: f64| match known.kind {
        Thing::Place(place) if score > 0.0 && kind.places().contains(&place) => Some(Guess {
            kind: place,
            key: known.key.clone(),
            label: known.label.clone(),
            score,
        }),
        _ => None,
    };
    let first = known.and_then(|known| guess(known, 1.0));
    let mut ranked: Vec<Guess> = pool
        .into_iter()
        .filter_map(|known| guess(known, similarity(text, &known.label)))
        .collect();
    ranked.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| a.label.cmp(&b.label))
    });
    ranked.truncate(PLACES_MOST);
    if let Some(first) = first {
        ranked.retain(|other| (other.kind, &other.key) != (first.kind, &first.key));
        ranked.insert(0, first);
        ranked.truncate(PLACES_MOST);
    }
    ranked
}

/// The entry whose name best matches `text`, when at least half of the name is there.
fn best_match<'a>(text: &str, entries: &'a [Known]) -> Option<&'a Known> {
    let mut best: Option<(f64, &Known)> = None;
    for entry in entries {
        let by_key = similarity(text, &entry.key.replace('-', " "));
        let score = similarity(text, &entry.label).max(by_key);
        if score >= 0.5 && best.is_none_or(|(top, _)| score > top) {
            best = Some((score, entry));
        }
    }
    best.map(|(_, entry)| entry)
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub fn today() -> Day {
        Day::parse("2026-12-10").unwrap()
    }

    pub fn known(kind: Thing, key: &str, label: &str) -> Known {
        Known {
            kind,
            key: key.into(),
            label: label.into(),
        }
    }

    pub fn catalog() -> Catalog {
        let place = |kind, key, label| known(Thing::Place(kind), key, label);
        Catalog {
            places: vec![
                place(PlaceKind::SideQuest, "1", "Tax declaration"),
                place(PlaceKind::Goal, "2", "Move to Copenhagen"),
                place(PlaceKind::Ambition, "3", "Become a better engineer"),
            ],
            habits: vec![place(PlaceKind::Habit, "pushups", "Pushups")],
            metrics: vec![known(Thing::Metric, "reading", "Reading pages")],
            tasks: vec![place(PlaceKind::Task, "9", "Renew passport")],
        }
    }

    fn propose(text: &str) -> Vec<Proposal> {
        super::propose(text, &catalog(), today())
    }

    fn day(text: &str) -> Option<Day> {
        Day::parse(text)
    }

    #[test]
    fn cleaning() {
        assert_eq!(
            clean_transcript("um so  uh I need to call mum ,ehm tomorrow"),
            "So I need to call mum, tomorrow."
        );
        assert_eq!(clean_transcript("   "), "");
    }

    #[test]
    fn splitting() {
        let text = "Buy milk. Call the bank, and then fix the bike; poi chiama Marco";
        let parts = [
            "Buy milk.",
            "Call the bank",
            "fix the bike",
            "poi chiama Marco",
        ];
        assert_eq!(split_clauses(text), parts);
        assert_eq!(split_clauses("Buy milk. Idea."), ["Buy milk.", "Idea."]);
    }

    #[test]
    fn a_mixed_capture() {
        let items = propose(&clean_transcript(
            "So I need to send the tax documents by friday, and then I did my pushups. \
             Also read 20 pages today. Idea: flats in Copenhagen near the harbour. \
             Urgent call the bank tomorrow at 10",
        ));
        let [tax, pushups, reading, idea, bank] = items.as_slice() else {
            panic!("{items:?}");
        };
        assert_eq!(
            (tax.kind, tax.title.as_str()),
            (ItemKind::Task, "Send the tax documents")
        );
        assert_eq!(tax.when.day, day("2026-12-11"));
        assert_eq!(tax.places[0].label, "Tax declaration");
        assert_eq!(pushups.kind, ItemKind::HabitTick);
        assert_eq!(pushups.target.as_deref(), Some("pushups"));
        assert_eq!(pushups.when.day, Some(today()));
        assert_eq!(
            (reading.kind, reading.value),
            (ItemKind::MetricValue, Some(20.0))
        );
        assert_eq!(idea.kind, ItemKind::Note);
        assert_eq!(idea.places[0].label, "Move to Copenhagen");
        assert_eq!(bank.title, "Call the bank");
        assert_eq!(bank.priority, Some(TaskPriority::High));
        assert_eq!(bank.when.start, Some(TimeText::of(10, 0)));
    }

    #[test]
    fn kinds_and_titles() {
        for (text, kind, title) in [
            (
                "Finished renew passport.",
                ItemKind::CompleteTask,
                "Renew passport",
            ),
            (
                "New goal: run a marathon.",
                ItemKind::Goal,
                "Run a marathon",
            ),
            (
                "New goal. Run a marathon.",
                ItemKind::Goal,
                "Run a marathon",
            ),
            (
                "Side quest: fix the attic.",
                ItemKind::SideQuest,
                "Fix the attic",
            ),
            ("Ambition: be calm.", ItemKind::Ambition, "Be calm"),
            ("Idea. Look for flats.", ItemKind::Note, "Look for flats"),
            (
                "Chiamare Marco a mezzogiorno",
                ItemKind::Task,
                "Chiamare Marco",
            ),
        ] {
            let items = propose(text);
            assert_eq!(items.len(), 1, "{text}");
            assert_eq!((items[0].kind, items[0].title.as_str()), (kind, title));
        }
        let [passport] = &propose("Devo rinnovare il passaporto entro fine mese.")[..] else {
            panic!("one item");
        };
        assert_eq!(passport.title, "Rinnovare il passaporto");
        assert_eq!(passport.when.day, day("2026-12-31"));
    }

    #[test]
    fn places_fit_the_kind() {
        let known = catalog();
        let rank = |text, kind| {
            let pool = known.places.iter().chain(&known.habits);
            let found = places(text, pool, kind, None).into_iter();
            found.map(|guess| guess.kind).collect::<Vec<_>>()
        };
        assert_eq!(
            rank("engineer things", ItemKind::Goal),
            [PlaceKind::Ambition]
        );
        assert_eq!(rank("pushups", ItemKind::Task), []);
        assert_eq!(rank("pushups form", ItemKind::Note), [PlaceKind::Habit]);
    }

    #[test]
    fn naming_a_habit() {
        for (said, habit, named) in [
            ("I did my push-ups", "Pushups", true),
            ("Stamattina ho meditato", "Meditation", true),
            ("Went for a run", "Run", true),
            ("I called the bank", "Pushups", false),
            ("I drank 3 glasses of water", "Meditation", false),
        ] {
            let habit = known(Thing::Place(PlaceKind::Habit), "habit", habit);
            assert_eq!(names(said, &habit), named, "{said}");
        }
    }
}
