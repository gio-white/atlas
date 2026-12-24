//! Slugs, names, and how a value is quoted in a message.

use super::{Error, Result};

/// `'word'`, or `"it's"` when the word holds a quote.
pub fn quoted(word: &str) -> String {
    let mark = if word.contains('\'') && !word.contains('"') {
        '"'
    } else {
        '\''
    };
    let mut out = String::with_capacity(word.len() + 2);
    out.push(mark);
    for letter in word.chars() {
        match letter {
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\\' => out.push_str("\\\\"),
            letter if letter == mark => out.extend(['\\', letter]),
            letter => out.push(letter),
        }
    }
    out.push(mark);
    out
}

/// A slug as you may type it (any case, spaces around it), or an error naming what is allowed.
pub fn normalize_slug(slug: &str) -> Result<String> {
    let lower = slug.trim().to_lowercase();
    let word = |part: &str| {
        !part.is_empty()
            && part
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    };
    if lower.split('-').all(word) {
        return Ok(lower);
    }
    Err(Error::Invalid(format!(
        "invalid slug {}; use lowercase letters, digits, and hyphens",
        quoted(slug)
    )))
}

pub fn slug_from_name(name: &str) -> Result<String> {
    let lower = name.trim().to_lowercase();
    let words: Vec<&str> = lower
        .split(|letter: char| !letter.is_ascii_lowercase() && !letter.is_ascii_digit())
        .filter(|word| !word.is_empty())
        .collect();
    if words.is_empty() {
        return Err(Error::Invalid(format!(
            "cannot derive a slug from {}",
            quoted(name)
        )));
    }
    Ok(words.join("-"))
}

/// `deep-work` as "Deep Work"; a letter after a digit is a capital too.
pub fn display_name(slug: &str) -> String {
    let mut inside = false;
    slug.replace('-', " ")
        .chars()
        .map(|letter| {
            let shown = if inside {
                letter.to_ascii_lowercase()
            } else {
                letter.to_ascii_uppercase()
            };
            inside = letter.is_alphabetic();
            shown
        })
        .collect()
}

/// `side_quest` as "side quest".
pub fn spaced(name: &str) -> String {
    name.replace('_', " ")
}

/// Text without the spaces around it; None when nothing is left.
pub fn clean(text: Option<&str>) -> Option<String> {
    text.map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

/// Letters and digits nobody can guess, two for each byte.
pub fn random(bytes: usize) -> Result<String> {
    let mut drawn = vec![0; bytes];
    getrandom::fill(&mut drawn)
        .map_err(|error| Error::Status(500, format!("no randomness: {error}")))?;
    Ok(drawn.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugs() {
        assert_eq!(normalize_slug(" Deep-Work2 ").unwrap(), "deep-work2");
        for bad in ["", "a--b", "-a", "a b", "è"] {
            assert!(normalize_slug(bad).is_err(), "{bad}");
        }
        assert_eq!(
            slug_from_name(" Read 20' a day! ").unwrap(),
            "read-20-a-day"
        );
        assert!(slug_from_name("!!").is_err());
        assert_eq!(display_name("deep-work"), "Deep Work");
        assert_eq!(display_name("3d-print"), "3D Print");
    }

    #[test]
    fn quotes() {
        assert_eq!(quoted("a"), "'a'");
        assert_eq!(quoted("it's"), "\"it's\"");
    }
}
