//! Regular expressions as constants, built the first time each is used.

use fancy_regex::{Match, Regex};

/// A match with its groups.
pub type Captures<'t> = fancy_regex::Captures<'t, str>;

pub struct Pattern(Regex);

/// `patterns! { NAME = r"..."; }`: a list of constants.
macro_rules! patterns {
    ($($(#[$note:meta])* $name:ident = $text:expr;)+) => {$(
        $(#[$note])*
        static $name: std::sync::LazyLock<$crate::captures::pattern::Pattern> =
            std::sync::LazyLock::new(|| $crate::captures::pattern::Pattern::new(&$text));
    )+};
}
pub(super) use patterns;

/// A search only fails when a text would take far too long, which counts as nothing found.
impl Pattern {
    pub fn new(text: &str) -> Self {
        Self(Regex::new(text).expect("a constant pattern is valid"))
    }

    pub fn find<'t>(&self, text: &'t str) -> Option<Match<'t>> {
        self.0.find(text).ok().flatten()
    }

    pub fn is_in(&self, text: &str) -> bool {
        self.find(text).is_some()
    }

    /// What is left of `text` after a match at its start.
    pub fn after<'t>(&self, text: &'t str) -> Option<&'t str> {
        self.find(text).map(|found| &text[found.end()..])
    }

    pub fn parts<'t>(&self, text: &'t str) -> Option<Captures<'t>> {
        self.0.captures(text).ok().flatten()
    }

    pub fn each<'t>(&self, text: &'t str) -> impl Iterator<Item = Captures<'t>> {
        self.0.captures_iter(text).map_while(Result::ok)
    }

    pub fn words<'t>(&self, text: &'t str) -> impl Iterator<Item = &'t str> {
        let found = self.0.find_iter(text).map_while(Result::ok);
        found.map(|word| word.as_str())
    }

    pub fn split<'t>(&self, text: &'t str) -> impl Iterator<Item = &'t str> {
        self.0.split(text).map_while(Result::ok)
    }

    /// Every match replaced; `$1` in `with` is the first group.
    pub fn swap(&self, text: &str, with: &str) -> String {
        let swapped = self.0.try_replacen(text, 0, with);
        swapped.map_or_else(|_| text.to_owned(), |text| text.into_owned())
    }
}
