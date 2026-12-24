//! Splitting a capture with a language model on this machine: llama.cpp's `llama-server` or
//! Ollama, through their OpenAI-style `/v1/chat/completions` endpoint. The model only labels: a
//! short line per item with its kind, what it refers to on a list Atlas gives it, and your exact
//! words. Writing is what costs a small model time, so titles, dates, values, and places are read
//! from those words by `rules.rs`. docs/domain/capture.md

use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::local::post;
use super::pattern::patterns;
use super::rules::*;
use super::when::fold;
use crate::base::Day;
use crate::db::{ItemKind, PlaceKind};
use crate::settings::LocalServer;

const PATIENCE: Duration = Duration::from_secs(90);
const ITEMS_MOST: usize = 40;
const NAMED_MOST: usize = 25;
const PLACES_MOST: usize = 40;
const TASKS_MOST: usize = 20;

/// Kept identical between calls, with the list right after it in a fixed order, so the model
/// server can reuse what it already read: only your words are new each time.
const PROMPT: &str = include_str!("prompt.txt");

/// How the model writes each kind.
const KINDS: &[(&str, ItemKind)] = &[
    ("task", ItemKind::Task),
    ("note", ItemKind::Note),
    ("goal", ItemKind::Goal),
    ("side_quest", ItemKind::SideQuest),
    ("ambition", ItemKind::Ambition),
    ("habit", ItemKind::HabitTick),
    ("metric", ItemKind::MetricValue),
    ("done", ItemKind::CompleteTask),
];

patterns! {
    LINE = r"^\W*(?P<kind>[a-z_]+)\s+(?P<ref>\S+)\s*\|\s*(?P<text>.+)$";
    WORD = r"\w+";
}

/// The items `text` holds, and how many seconds the model took.
pub fn ask(
    model: &LocalServer,
    text: &str,
    catalog: &Catalog,
    today: Day,
) -> Result<(Vec<Proposal>, f64), String> {
    let list = List::of(text, catalog);
    let started = Instant::now();
    // Room for every word copied once, plus a kind and reference per item. A model that starts
    // repeating itself stops here instead of keeping the processor busy.
    let answer = list.send(model, text, 80 + text.chars().count())?;
    let seconds = started.elapsed().as_secs_f64();
    let choice = &answer["choices"][0];
    let words = match choice["message"].get("content") {
        Some(Value::String(words)) => words,
        Some(Value::Null) => "",
        _ => return Err("the model's answer was not in the expected form".into()),
    };
    if choice["finish_reason"] == "length" {
        // Half an answer would lose what you said last without a word; the rules read all of it.
        return Err("the model's answer ran too long".into());
    }
    Ok((list.read(words, text, catalog, today), seconds))
}

/// Has the server load the model and read the instructions and the list, so that only your words
/// are left to read when they arrive.
pub fn warm(model: &LocalServer, catalog: &Catalog) {
    let _ = List::of("", catalog).send(model, "-", 1);
}

/// What the model may refer to, each with the short name it goes by.
struct List<'a>(Vec<(String, &'a Known)>);

impl<'a> List<'a> {
    /// The order never depends on the text, and what changes most (open tasks) comes last. Only
    /// a list over its limit is narrowed, to the closest to the text.
    fn of(text: &str, catalog: &'a Catalog) -> Self {
        let habits = catalog.habits.iter().take(NAMED_MOST);
        let metrics = catalog.metrics.iter().take(NAMED_MOST);
        let chosen = habits
            .chain(metrics)
            .chain(closest(text, &catalog.places, PLACES_MOST))
            .chain(closest(text, &catalog.tasks, TASKS_MOST));
        let named = chosen.map(|known| (format!("{}{}", describe(known.kind).0, known.key), known));
        Self(named.collect())
    }

    fn written(&self) -> String {
        let lines: Vec<String> = self
            .0
            .iter()
            .map(|(name, known)| {
                let label: Vec<&str> = known.label.split_whitespace().collect();
                format!("{name} {}: {}", describe(known.kind).1, label.join(" "))
            })
            .collect();
        if lines.is_empty() {
            "(empty)".into()
        } else {
            lines.join("\n")
        }
    }

    /// The lines the model may write (llama.cpp's GBNF): known kinds, only listed names.
    fn grammar(&self) -> String {
        let one_of = |fits: &dyn Fn(Thing) -> bool| {
            let names = self.0.iter().filter(|(_, known)| fits(known.kind));
            let names: Vec<String> = names.map(|(name, _)| format!("\"{name}\"")).collect();
            names.join(" | ")
        };
        let mut items: Vec<String> = ["note", "goal", "side_quest", "ambition"]
            .map(|kind| format!("\"{kind} -\""))
            .into();
        let places = one_of(
            &|thing| matches!(thing, Thing::Place(place) if ItemKind::Task.places().contains(&place)),
        );
        items.push(if places.is_empty() {
            "\"task -\"".into()
        } else {
            format!("\"task \" (\"-\" | {places})")
        });
        for (word, kind) in KINDS {
            if let Some(target) = kind.acts_on() {
                let targets = one_of(&|thing| thing == target);
                if !targets.is_empty() {
                    items.push(format!("\"{word} \" ({targets})"));
                }
            }
        }
        format!(
            "root ::= line{{1,{ITEMS_MOST}}} \"end\"\n\
             line ::= item \" | \" [^\\n|]{{2,400}} \"\\n\"\n\
             item ::= {}\n",
            items.join(" | ")
        )
    }

    fn send(&self, model: &LocalServer, text: &str, most: usize) -> Result<Value, String> {
        let list = self.written();
        let asked = json!({
            "model": model.name,
            "temperature": 0,
            "max_tokens": most,
            "messages": [
                {"role": "system", "content": format!("{PROMPT}\nReal list:\n{list}")},
                {"role": "user", "content": text},
            ],
            // llama.cpp only; servers that do not know these two ignore them.
            "grammar": self.grammar(),
            "chat_template_kwargs": {"enable_thinking": false},
        });
        let url = format!("{}/v1/chat/completions", model.url);
        let body = asked.to_string();
        post("model", &url, "application/json", body.as_bytes(), PATIENCE)
    }

    /// The items in the model's lines. A line whose words you never said is dropped, and so is a
    /// second task, note, or goal made from words that already became one. What the model skipped
    /// is added at the end.
    fn read(&self, answer: &str, text: &str, catalog: &Catalog, today: Day) -> Vec<Proposal> {
        let said = words(text);
        let mut found: Vec<(ItemKind, String, Option<&Known>, bool)> = Vec::new();
        let mut used: Vec<(Option<Thing>, String)> = Vec::new();
        for line in answer.lines() {
            let Some(line) = LINE.parts(line.trim()) else {
                continue;
            };
            let Some(&(_, mut kind)) = KINDS.iter().find(|(word, _)| *word == &line["kind"]) else {
                continue;
            };
            let span = line["text"].trim();
            let copied = words(span);
            let heard = |word: &String| said.iter().any(|other| same_word(word, other));
            if copied.is_empty() || !copied.iter().all(heard) {
                continue;
            }
            let named = self.0.iter().find(|(name, _)| *name == line["ref"]);
            let mut known = named.map(|(_, known)| *known);
            if let Some(target) = kind.acts_on()
                && known.is_none_or(|known| known.kind != target)
            {
                (kind, known) = (ItemKind::Note, None);
            }
            let sure = kind.acts_on().is_none() || known.is_none_or(|known| names(span, known));
            if !sure && says_to_do(span) {
                (kind, known) = (ItemKind::Task, None);
            }
            // One sentence can be both a tick and a value ("read 20 pages"), but not two new
            // items.
            let phrase = format!(" {} ", copied.join(" "));
            let target = kind.acts_on();
            let again =
                |(other, earlier): &(_, String)| *other == target && earlier.contains(&phrase);
            if used.iter().any(again) {
                continue;
            }
            used.push((target, phrase));
            found.push((kind, span.to_owned(), known, sure));
        }
        let spans: Vec<String> = found.iter().map(|(_, span, ..)| span.clone()).collect();
        let mut items: Vec<Proposal> = found
            .into_iter()
            .map(|(kind, span, known, sure)| {
                let span = whole_span(&span, text, &spans, today);
                let item = read_item(kind, &span, catalog, today, known);
                Proposal { sure, ..item }
            })
            .collect();
        items.extend(left_out(text, &items, catalog, today));
        // A tick the words never name, read from words that already became something else, is a
        // guess.
        let certain = items.iter().filter(|item| item.sure);
        let certain: Vec<String> = certain.map(|item| item.span.clone()).collect();
        items.retain(|item| item.sure || !certain.iter().any(|span| span.contains(&item.span)));
        items
    }
}

/// How something is named on the list: what its short name starts with, and what it is.
fn describe(thing: Thing) -> (&'static str, &'static str) {
    match thing {
        Thing::Place(PlaceKind::Ambition) => ("a", "Ambition"),
        Thing::Place(PlaceKind::Goal) => ("g", "Goal"),
        Thing::Place(PlaceKind::Milestone) => ("ms", "Milestone"),
        Thing::Place(PlaceKind::Chapter) => ("c", "Chapter"),
        Thing::Place(PlaceKind::SideQuest) => ("s", "Side quest"),
        Thing::Place(PlaceKind::Task) => ("t", "Open task"),
        Thing::Place(PlaceKind::Habit) => ("h:", "Habit"),
        Thing::Metric => ("m:", "Metric"),
    }
}

fn words(text: &str) -> Vec<String> {
    WORD.words(&fold(text)).map(str::to_owned).collect()
}

/// The `most` entries closest to the text, in the order they came.
fn closest<'a>(text: &str, entries: &'a [Known], most: usize) -> Vec<&'a Known> {
    let mut ranked: Vec<(usize, &Known)> = entries.iter().enumerate().collect();
    if ranked.len() > most {
        let far = |(_, known): &(usize, &Known)| -similarity(text, &known.label);
        ranked.sort_by(|a, b| far(a).total_cmp(&far(b)));
        ranked.truncate(most);
        ranked.sort_by_key(|(place, _)| *place);
    }
    ranked.into_iter().map(|(_, known)| known).collect()
}

#[cfg(test)]
mod tests {
    use super::super::rules::tests::{catalog, today};
    use super::*;

    /// The items read from a model's answer: kind, title, and whether it is sure.
    fn read(text: &str, answer: &str) -> Vec<(ItemKind, String, bool)> {
        let known = catalog();
        let items = List::of(text, &known).read(answer, text, &known, today());
        let items = items.into_iter();
        items
            .map(|item| (item.kind, item.title, item.sure))
            .collect()
    }

    fn item(kind: ItemKind, title: &str, sure: bool) -> (ItemKind, String, bool) {
        (kind, title.to_owned(), sure)
    }

    #[test]
    fn the_list_is_the_same_whatever_you_say() {
        // The model server reuses what it read last time only if nothing before the text moves.
        let known = catalog();
        let list = List::of("Copenhagen", &known);
        assert_eq!(
            list.written(),
            List::of("tax declaration", &known).written()
        );
        assert!(list.written().contains("s1 Side quest: Tax declaration"));
        assert!(list.grammar().contains(r#""habit " ("h:pushups")"#));
    }

    #[test]
    fn the_model_labels_and_atlas_reads_the_fields() {
        let found = read(
            "Urgente, devo mandare i documenti venerdì, ho fatto i pushups e ho fatto yoga",
            "task s1 | Urgente, devo mandare i documenti venerdì\n\
             habit h:pushups | ho fatto i pushups\nhabit h:yoga | ho fatto yoga\nend",
        );
        let expected = [
            item(ItemKind::Task, "Mandare i documenti", true),
            item(ItemKind::HabitTick, "Pushups", true),
            item(ItemKind::Note, "Ho fatto yoga", true),
        ];
        assert_eq!(found, expected);
    }

    #[test]
    fn words_you_never_said_and_repeats_are_dropped() {
        let found = read(
            "Idea. Look for flats. Buy milk",
            "note - | Idea. Look for flats\ntask - | Look for flats\ntask - | Buy milk\n\
             task - | Buy milk\ntask - | Call the plumber\nend",
        );
        let expected = [
            item(ItemKind::Note, "Look for flats", true),
            item(ItemKind::Task, "Buy milk", true),
        ];
        assert_eq!(found, expected);
    }

    #[test]
    fn what_the_model_skips_is_added_back_and_waits() {
        let found = read(
            "Buy milk. I had an idea. The light was nice today. Remind me to call Marco tomorrow",
            "task - | Buy milk\nend",
        );
        let expected = [
            item(ItemKind::Task, "Buy milk", true),
            item(ItemKind::Note, "The light was nice today", false),
            item(ItemKind::Task, "Call Marco", false),
        ];
        assert_eq!(found, expected);
    }

    #[test]
    fn a_date_the_model_leaves_out_is_read_from_the_clause() {
        let text = "Domani dalle 9 alle 11 lavoro sulla tesi";
        let known = catalog();
        let answer = "task - | lavoro sulla tesi\nend";
        let items = List::of(text, &known).read(answer, text, &known, today());
        assert_eq!(items[0].when.day, Some(today() + 1));
        assert!(items[0].when.start.is_some());
    }

    #[test]
    fn a_tick_the_words_do_not_name_waits() {
        let said = "Ho fatto le flessioni";
        let tick = [item(ItemKind::HabitTick, "Pushups", false)];
        assert_eq!(read(said, &format!("habit h:pushups | {said}\nend")), tick);
        let todo = "Remember to water plants";
        let task = [item(ItemKind::Task, "Water plants", false)];
        assert_eq!(read(todo, &format!("habit h:pushups | {todo}\nend")), task);
    }

    #[test]
    fn one_sentence_can_be_a_value_and_a_tick() {
        let said = "Read 20 pages after my pushups";
        let answer = format!("habit h:pushups | {said}\nmetric m:reading | {said}\nend");
        let kinds: Vec<_> = read(said, &answer)
            .into_iter()
            .map(|found| found.0)
            .collect();
        assert_eq!(kinds, [ItemKind::HabitTick, ItemKind::MetricValue]);
    }
}
