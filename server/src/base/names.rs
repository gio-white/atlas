//! Enums whose members have a name: the word sent over the API, stored in capitals.

/// Declares an enum with a word per member, and everything a column, an answer, and a request
/// need from it.
macro_rules! names {
    ($($(#[$note:meta])* $name:ident { $($(#[$inner:meta])* $member:ident = $word:literal),+ $(,)? })+) => {$(
        $(#[$note])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
        pub enum $name { $($(#[$inner])* $member),+ }

        #[allow(dead_code)]
        impl $name {
            pub const ALL: &'static [Self] = &[$(Self::$member),+];

            pub const fn word(self) -> &'static str {
                match self { $(Self::$member => $word),+ }
            }

            pub fn of(word: &str) -> Option<Self> {
                match word { $($word => Some(Self::$member),)+ _ => None }
            }
        }

        impl std::fmt::Display for $name {
            fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                out.write_str(self.word())
            }
        }

        impl serde::Serialize for $name {
            fn serialize<S: serde::Serializer>(&self, out: S) -> Result<S::Ok, S::Error> {
                out.serialize_str(self.word())
            }
        }

        impl rusqlite::ToSql for $name {
            fn to_sql(&self, to: rusqlite::types::Assign<'_>) -> rusqlite::Result<()> {
                to.assign_transient_text(self.word().to_ascii_uppercase())
            }
        }

        impl rusqlite::types::FromSql for $name {
            fn column_result(
                value: rusqlite::types::ValueRef<'_>,
            ) -> rusqlite::types::FromSqlResult<Self> {
                let stored = value.as_str()?;
                Self::of(&stored.to_ascii_lowercase()).ok_or_else(|| {
                    rusqlite::types::FromSqlError::Other(
                        format!("unknown {} {stored:?}", stringify!($name)).into(),
                    )
                })
            }
        }

        impl $crate::base::Field for $name {
            fn read(value: &$crate::base::Value) -> Result<Self, $crate::base::Issue> {
                value.as_str().and_then(Self::of).ok_or_else(|| {
                    let words: Vec<_> = Self::ALL.iter().map(|m| format!("'{m}'")).collect();
                    let (last, rest) = words.split_last().expect("an enum has members");
                    let list = if rest.is_empty() {
                        last.clone()
                    } else {
                        format!("{} or {last}", rest.join(", "))
                    };
                    $crate::base::Issue::new("enum", format!("Input should be {list}"))
                })
            }
        }
    )+};
}
pub(crate) use names;
