//! The seasons Atlas offers. Few on purpose: a long list makes choosing harder than it helps.
//! Starting one copies it, so changing an entry here never changes a season you had.

pub struct Preset {
    pub key: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    /// Focus by area slug, 0 to 5. An area of your own gets `others`.
    pub focus: &'static [(&'static str, i64)],
    pub others: i64,
}

/// How long a season lasts unless you say otherwise.
pub const USUAL_DAYS: i64 = 90;

pub const PRESETS: [Preset; 6] = [
    Preset {
        key: "winter-arc",
        name: "Winter Arc",
        description: "Everyone else hibernates. You train, you build, and you step into spring \
                      already moving.",
        focus: &[
            ("business", 5),
            ("fitness", 5),
            ("health", 3),
            ("relationships", 2),
            ("fun", 1),
        ],
        others: 2,
    },
    Preset {
        key: "lock-in",
        name: "The Lock-In",
        description: "One big thing, phone face down. The work gets your best hours until it is \
                      done, and sleep keeps you standing.",
        focus: &[
            ("business", 5),
            ("health", 3),
            ("fitness", 2),
            ("relationships", 2),
            ("fun", 1),
        ],
        others: 1,
    },
    Preset {
        key: "glow-up",
        name: "Glow Up",
        description: "Sleep like it matters, move every day, and let everyone wonder what \
                      changed.",
        focus: &[
            ("health", 5),
            ("fitness", 5),
            ("fun", 2),
            ("relationships", 2),
            ("business", 2),
        ],
        others: 2,
    },
    Preset {
        key: "soft-life",
        name: "Soft Life",
        description: "Slow mornings, long dinners, an early night. Rest and your people come \
                      first, and the hustle can wait.",
        focus: &[
            ("health", 5),
            ("relationships", 5),
            ("fun", 3),
            ("fitness", 2),
            ("business", 1),
        ],
        others: 2,
    },
    Preset {
        key: "side-quest",
        name: "Side Quest Season",
        description: "Say yes to the detour. New places, odd hobbies, and stories to tell with \
                      the friends who came along.",
        focus: &[
            ("fun", 5),
            ("relationships", 4),
            ("health", 3),
            ("fitness", 2),
            ("business", 2),
        ],
        others: 2,
    },
    Preset {
        key: "in-balance",
        name: "In Balance",
        description: "No main character this season. Every part of life gets its fair share of \
                      you.",
        focus: &[],
        others: 3,
    },
];

/// The focus of the areas you choose as your main ones, and of the rest.
pub const MAIN: i64 = 5;
pub const REST: i64 = 2;
/// More main areas than this and none of them is.
pub const MOST_MAIN: usize = 3;
