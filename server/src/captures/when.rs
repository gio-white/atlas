//! Dates and times out of what you said, in English or Italian. Whoever splits a capture (a
//! local model or the rules) only copies your words ("venerdì prossimo alle 15"); this turns them
//! into a day and times, so the same words always give the same answer. docs/domain/capture.md

use std::sync::LazyLock;

use unicode_normalization::UnicodeNormalization;

use super::pattern::{Captures, Pattern, patterns};
use crate::base::*;

/// How long a session is when you only say when it starts.
pub const SESSION_MINUTES: i64 = 60;

/// What a phrase says about time.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct When {
    pub day: Option<Day>,
    pub start: Option<TimeText>,
    pub end: Option<TimeText>,
    /// The exact words it was read from.
    pub words: String,
}

impl When {
    pub fn is_empty(&self) -> bool {
        self.day.is_none() && self.start.is_none()
    }
}

/// Words by what they mean: the place in the list, counting from `first`.
type Meanings = &'static [&'static [&'static str]];

const WEEKDAYS: Meanings = &[
    &["monday", "lunedi"],
    &["tuesday", "martedi"],
    &["wednesday", "mercoledi"],
    &["thursday", "giovedi"],
    &["friday", "venerdi"],
    &["saturday", "sabato"],
    &["sunday", "domenica"],
];
const MONTHS: Meanings = &[
    &["january", "jan", "gennaio"],
    &["february", "feb", "febbraio"],
    &["march", "mar", "marzo"],
    &["april", "apr", "aprile"],
    &["may", "maggio"],
    &["june", "jun", "giugno"],
    &["july", "jul", "luglio"],
    &["august", "aug", "agosto"],
    &["september", "sept", "sep", "settembre"],
    &["october", "oct", "ottobre"],
    &["november", "nov", "novembre"],
    &["december", "dec", "dicembre"],
];
const NUMBERS: Meanings = &[
    &["a", "an", "one", "un", "uno", "una"],
    &["two", "due"],
    &["three", "tre"],
    &["four", "quattro"],
    &["five", "cinque"],
    &["six", "sei"],
    &["seven", "sette"],
    &["eight", "otto"],
    &["nine", "nove"],
    &["ten", "dieci"],
];

/// 1 for the first list a word is in, 2 for the second.
fn meaning(of: Meanings, word: &str) -> Option<i32> {
    let place = of.iter().position(|words| words.contains(&word))?;
    Some(place as i32 + 1)
}

/// The words as choices of a pattern, longest first so that "sept" wins over "sep".
fn choices(of: Meanings) -> String {
    let mut words: Vec<_> = of.concat();
    words.sort_by_key(|word| std::cmp::Reverse(word.len()));
    words.join("|")
}

type ReadDay = fn(&Captures<'_>, Day) -> Option<Day>;

/// How a day is said, each with how to work it out from today. They run on folded text (small
/// letters, no accents). Of two that start at the same word the first here wins, so "day after
/// tomorrow" comes before "tomorrow".
static DAYS: LazyLock<Vec<(Pattern, ReadDay)>> = LazyLock::new(|| {
    let (weekday, month, number) = (choices(WEEKDAYS), choices(MONTHS), choices(NUMBERS));
    let ways: Vec<(String, ReadDay)> = vec![
        (
            r"\b(?P<y>\d{4})-(?P<m>\d{1,2})-(?P<d>\d{1,2})\b".into(),
            said_date,
        ),
        (
            r"\b(?P<d>\d{1,2})[/.](?P<m>\d{1,2})(?:[/.](?P<y>\d{2,4}))?\b".into(),
            said_date,
        ),
        (
            format!(
                r"\b(?:(?:on|il|the)\s+)?(?P<d>\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+|di\s+)?(?P<m>{month})\b(?:\s+(?P<y>\d{{4}}))?"
            ),
            said_date,
        ),
        (
            format!(
                r"\b(?:on\s+)?(?P<m>{month})\s+(?P<d>\d{{1,2}})(?:st|nd|rd|th)?\b(?:,?\s+(?P<y>\d{{4}}))?"
            ),
            said_date,
        ),
        (
            r"\b(?:the\s+)?day\s+after\s+tomorrow\b|\bdopodomani\b".into(),
            |_, today| Some(today + 2),
        ),
        (r"\btomorrow\b|\bdomani\b".into(), |_, today| {
            Some(today + 1)
        }),
        (
            r"\btoday\b|\btonight\b|\boggi\b|\bstasera\b|\bstamattina\b|\bstanotte\b".into(),
            |_, today| Some(today),
        ),
        (
            r"\b(?:by\s+|at\s+|entro\s+|a\s+)?(?:the\s+)?end\s+of\s+(?:the\s+)?month\b|\b(?:entro\s+|a\s+)?fine\s+(?:del\s+)?mese\b"
                .into(),
            |_, today| Some(Period::Month.around(today).1),
        ),
        (
            r"\bnext\s+week\b|\b(?:la\s+)?settimana\s+prossima\b|\b(?:la\s+)?prossima\s+settimana\b"
                .into(),
            |_, today| Some(Period::Week.around(today).1 + 1),
        ),
        (
            format!(
                r"\b(?:in|tra|fra)\s+(?P<n>\d{{1,2}}|{number})\s+(?P<unit>days?|weeks?|giorni|giorno|settimane|settimana)\b"
            ),
            |said, today| {
                let count = &said["n"];
                let count = meaning(NUMBERS, count).or(count.parse().ok())?;
                let weeks = said["unit"].starts_with("week") || said["unit"].starts_with("sett");
                Some(today + if weeks { count * 7 } else { count })
            },
        ),
        (
            format!(
                r"\b(?:(?:on|this|next|coming|questo|il|la|prossimo|prossima)\s+)?(?P<wd>{weekday})(?:\s+(?:prossimo|prossima|next))?\b"
            ),
            |said, today| {
                let ahead = (meaning(WEEKDAYS, &said["wd"])? - today.weekday()).rem_euclid(7);
                Some(today + if ahead == 0 { 7 } else { ahead })
            },
        ),
    ];
    let ready = ways.into_iter();
    ready
        .map(|(text, read)| (Pattern::new(&text), read))
        .collect()
});

/// A day and a month, and maybe a year. Without one it is the next time that date comes.
fn said_date(said: &Captures<'_>, today: Day) -> Option<Day> {
    let (day, month) = (&said["d"], &said["m"]);
    let day: i32 = day.parse().ok()?;
    let month = meaning(MONTHS, month).or(month.parse().ok())?;
    let in_year = |year: i32| Day::parse(&format!("{year:04}-{month:02}-{day:02}"));
    if let Some(year) = said.name("y") {
        let short = if year.as_str().len() == 2 { 2000 } else { 0 };
        return in_year(year.as_str().parse::<i32>().ok()? + short);
    }
    let year = today.parts().0;
    let this_year = in_year(year)?;
    if this_year < today {
        in_year(year + 1)
    } else {
        Some(this_year)
    }
}

patterns! {
    /// "from 9 to 11", "dalle 2 alle 4", "9-11am".
    TIME_RANGE = concat!(
        r"\b(?:from|dalle|da)\s+(?P<h1>\d{1,2})(?:[:.](?P<m1>\d{2}))?\s*(?P<ap1>am|pm)?\s*",
        r"(?:to|until|till|-|alle|a)\s+(?P<h2>\d{1,2})(?:[:.](?P<m2>\d{2}))?\s*(?P<ap2>am|pm)?\b",
        r"|\b(?P<h3>\d{1,2})(?:[:.](?P<m3>\d{2}))?\s*(?P<ap3>am|pm)?\s*-\s*",
        r"(?P<h4>\d{1,2})(?:[:.](?P<m4>\d{2}))?\s*(?P<ap4>am|pm)\b",
    );
    TIME = concat!(
        r"\b(?:at|alle|all'|ore|verso\s+le)\s*(?P<h1>\d{1,2})(?:[:.](?P<m1>\d{2}))?\s*(?P<ap1>am|pm)?\b",
        r"|\b(?P<h2>\d{1,2})(?:[:.](?P<m2>\d{2}))?\s*(?P<ap2>am|pm)\b",
        r"|\b(?P<h3>\d{1,2})[:](?P<m3>\d{2})\b",
        r"|\b(?:noon|midday|mezzogiorno)\b",
    );
    SPACE_BEFORE_MARK = r"\s+([,.;:!?])";
    SPACES = r"\s{2,}";
    LOOSE_END = r"(?i)\b(?:by|on|at|for|entro|per|il|di|a|alle)\s*$";
}

/// Small letters without accents, one letter for each one in `text`.
pub fn fold(text: &str) -> String {
    text.chars()
        .map(|letter| {
            let plain = letter.nfd().next().unwrap_or(letter);
            plain.to_lowercase().next().unwrap_or(plain)
        })
        .collect()
}

/// The first day and the first time in `text`. A time without a day is today's.
pub fn read_when(text: &str, today: Day) -> When {
    let folded = fold(text);
    let day = read_day(&folded, today);
    let time = read_time(&folded);
    let spans = [day.map(|(_, span)| span), time.map(|(.., span)| span)];
    let spans = spans.iter().flatten();
    let (Some(from), Some(to)) = (
        spans.clone().map(|span| span.0).min(),
        spans.map(|span| span.1).max(),
    ) else {
        return When::default();
    };
    // Folding can change how many bytes a letter takes, never how many letters there are.
    let place = |byte: usize| folded[..byte].chars().count();
    let words: String = text.chars().take(place(to)).skip(place(from)).collect();
    When {
        day: day.map(|(day, _)| day).or(time.map(|_| today)),
        start: time.map(|(start, ..)| start),
        end: time.and_then(|(_, end, _)| end),
        words: words.trim().to_owned(),
    }
}

/// `text` without the words `when` was read from, tidied for use as a title.
pub fn strip_when(text: &str, when: &When) -> String {
    let Some((before, after)) = text
        .split_once(&when.words)
        .filter(|_| !when.words.is_empty())
    else {
        return text.to_owned();
    };
    let cut = SPACE_BEFORE_MARK.swap(&format!("{before}{after}"), "$1");
    let cut = one_space(&cut);
    let cut = LOOSE_END.swap(cut.trim(), "");
    cut.trim_matches([' ', ',', ';', ':', '-']).to_owned()
}

/// Two spaces or more, left where words were taken out, as one.
pub fn one_space(text: &str) -> String {
    SPACES.swap(text, " ")
}

/// When a session ends: as said, else an hour after it starts, and never past 23:59.
pub fn session_end(start: TimeText, end: Option<TimeText>) -> TimeText {
    end.filter(|end| *end > start)
        .unwrap_or_else(|| TimeText::of(0, (start.minutes() + SESSION_MINUTES).min(23 * 60 + 59)))
}

type Span = (usize, usize);

fn read_day(folded: &str, today: Day) -> Option<(Day, Span)> {
    DAYS.iter()
        .filter_map(|(pattern, read)| {
            let mut found = pattern.each(folded);
            found.find_map(|said| {
                let whole = said.get(0)?;
                Some((read(&said, today)?, (whole.start(), whole.end())))
            })
        })
        .min_by_key(|(_, span)| span.0)
}

fn read_time(folded: &str) -> Option<(TimeText, Option<TimeText>, Span)> {
    let span = |said: &Captures<'_>| said.get(0).map(|whole| (whole.start(), whole.end()));
    let group = |said: &Captures<'_>, name: &str, place: i32| {
        let found = said.name(&format!("{name}{place}"))?;
        Some(found.as_str().to_owned())
    };
    if let Some(said) = TIME_RANGE.parts(folded) {
        let first = if said.name("h1").is_some() { 1 } else { 3 };
        let half = group(&said, "ap", first + 1);
        let end = clock(&said, first + 1, half.as_deref());
        let start = clock(&said, first, group(&said, "ap", first).or(half).as_deref());
        if let (Some(start), Some(mut end)) = (start, end) {
            if end <= start && end.minutes() < 12 * 60 {
                end = TimeText::of(12, end.minutes());
            }
            return Some((start, Some(end), span(&said)?));
        }
    }
    let said = TIME.parts(folded)?;
    let start = match (1..=3).find(|place| said.name(&format!("h{place}")).is_some()) {
        None => TimeText::of(12, 0),
        Some(place) => clock(&said, place, group(&said, "ap", place).as_deref())?,
    };
    Some((start, None, span(&said)?))
}

/// The clock time in a match's `h` and `m` groups with this number.
fn clock(said: &Captures<'_>, place: i32, half: Option<&str>) -> Option<TimeText> {
    let number = |name: &str| {
        let found = said.name(&format!("{name}{place}"));
        found.map(|digits| digits.as_str().parse::<i64>().ok())
    };
    let hour = number("h")??;
    let minute = number("m").unwrap_or(Some(0))?;
    let hour = match half {
        Some("pm") if hour < 12 => hour + 12,
        Some("am") if hour == 12 => 0,
        // "at 3" almost always means the afternoon.
        None if (1..=6).contains(&hour) => hour + 12,
        _ => hour,
    };
    (hour < 24 && minute < 60).then(|| TimeText::of(hour, minute))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> Day {
        Day::parse(text).unwrap()
    }

    #[test]
    fn days_and_times() {
        let today = "2026-12-10"; // a Thursday
        let clock = |hour, minute| Some(TimeText::of(hour, minute));
        for (text, expected, start, end) in [
            ("call the bank today", today, None, None),
            ("tomorrow", "2026-12-11", None, None),
            ("domani", "2026-12-11", None, None),
            ("the day after tomorrow", "2026-12-12", None, None),
            ("dopodomani", "2026-12-12", None, None),
            ("on friday at 3pm", "2026-12-11", clock(15, 0), None),
            ("venerdì prossimo alle 15", "2026-12-11", clock(15, 0), None),
            ("next thursday", "2026-12-17", None, None),
            (
                "tomorrow from 9 to 11",
                "2026-12-11",
                clock(9, 0),
                clock(11, 0),
            ),
            ("dalle 2 alle 4", today, clock(14, 0), clock(16, 0)),
            ("9-11am", today, clock(9, 0), clock(11, 0)),
            ("in 2 weeks", "2026-12-24", None, None),
            ("tra tre giorni", "2026-12-13", None, None),
            ("by the end of the month", "2026-12-31", None, None),
            ("entro fine mese", "2026-12-31", None, None),
            ("next week", "2026-12-14", None, None),
            ("la settimana prossima", "2026-12-14", None, None),
            ("12 dicembre", "2026-12-12", None, None),
            ("December 24th", "2026-12-24", None, None),
            ("on the 3rd of january", "2027-01-03", None, None),
            ("5 dicembre", "2027-12-05", None, None),
            ("2027-02-01", "2027-02-01", None, None),
            ("15/1", "2027-01-15", None, None),
            ("alle 9:30 domani", "2026-12-11", clock(9, 30), None),
            ("at 3", today, clock(15, 0), None),
            ("at noon", today, clock(12, 0), None),
        ] {
            let when = read_when(text, day(today));
            let found = (when.day, when.start, when.end);
            assert_eq!(found, (Some(day(expected)), start, end), "{text}");
        }
    }

    #[test]
    fn nothing_said_about_time() {
        assert_eq!(read_when("buy milk", day("2026-12-10")), When::default());
        assert!(read_when("31/02", day("2026-12-10")).day.is_none());
    }

    #[test]
    fn a_title_without_its_date() {
        for (text, words, title) in [
            (
                "Send the tax documents by friday",
                "friday",
                "Send the tax documents",
            ),
            (
                "Perché no: giovedì alle 9 andiamo",
                "giovedì alle 9",
                "Perché no: andiamo",
            ),
        ] {
            let when = read_when(text, day("2026-12-10"));
            assert_eq!(when.words, words);
            assert_eq!(strip_when(text, &when), title);
        }
    }

    #[test]
    fn sessions_last_an_hour() {
        let at = TimeText::of;
        assert_eq!(session_end(at(9, 0), None), at(10, 0));
        assert_eq!(session_end(at(9, 0), Some(at(11, 0))), at(11, 0));
        assert_eq!(session_end(at(23, 30), None), at(23, 59));
    }
}
