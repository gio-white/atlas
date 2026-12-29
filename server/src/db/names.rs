//! The words stored columns can hold.

use crate::base::names;

names! {
    ValueType {
        Bool = "bool", Count = "count", Quantity = "quantity",
        Duration = "duration", Rating = "rating", Text = "text",
    }
    /// How a day's entries of a metric become one value.
    Aggregation { Sum = "sum", Last = "last", Mean = "mean", Max = "max", Min = "min" }
    Direction {
        HigherIsBetter = "higher_is_better",
        LowerIsBetter = "lower_is_better",
        Neutral = "neutral",
    }
    Comparator { AtLeast = "at_least", AtMost = "at_most", Exactly = "exactly" }
    /// How a metric came to exist. Only `Manual` ones are set up by hand.
    MetricOrigin { Manual = "manual", Habit = "habit", Screen = "screen", Journal = "journal" }
    Source {
        Cli = "cli", Api = "api", Import = "import",
        /// Sent by your iPhone (docs/domain/phone.md).
        Phone = "phone",
    }

    ScreenJudgment { Useful = "useful", Waste = "waste", Neutral = "neutral" }
    BudgetTarget {
        Judgment = "judgment",
        Category = "category",
        /// All screen time, whatever the app. Its `target_slug` is always `all`.
        Total = "total",
    }

    /// How often a habit is due. Weeks run Monday to Sunday.
    Frequency {
        EveryDay = "every_day",
        SpecificDays = "specific_days",
        TimesAWeek = "times_a_week",
        TimesAMonth = "times_a_month",
    }
    /// You tick it, or Atlas reads your data.
    HabitCheck { Manual = "manual", Data = "data" }
    /// Where a data habit reads its day's value (`habits::sources`).
    HabitSource {
        WakeTime = "wake_time", Bedtime = "bedtime", TimeAsleep = "time_asleep",
        ScreenBadApps = "screen_bad_apps", ScreenCategory = "screen_category",
        ScreenApp = "screen_app", ScreenTotal = "screen_total",
        SessionsPlanned = "sessions_planned",
    }
    Threshold { AtLeast = "at_least", AtMost = "at_most", Before = "before", After = "after" }
    MarkResult { Done = "done", NotDone = "not_done" }
    TimeOfDay {
        Morning = "morning", Afternoon = "afternoon", Evening = "evening", Anytime = "anytime",
    }
    /// Your own note on a habit, from its menu. Never part of how a day is judged.
    HabitFlag { Priority = "priority", Watch = "watch", Steady = "steady" }

    LibraryKind {
        Film = "film", Series = "series", Anime = "anime", Video = "video",
        Podcast = "podcast", Book = "book", Music = "music", Other = "other",
    }
    LibraryStatus {
        Queued = "queued", InProgress = "in_progress", Done = "done", Dropped = "dropped",
    }

    /// A daily figure Atlas keeps from Apple Health.
    HealthKind {
        Steps = "steps",
        RestingHeartRate = "resting_heart_rate",
        HeartRateVariability = "heart_rate_variability",
        Weight = "weight",
        /// Minutes your body worked harder than a normal walk.
        ActiveMinutes = "active_minutes",
        BreathingRate = "breathing_rate",
        BloodOxygen = "blood_oxygen",
        /// As measured at the wrist, in °C. How far it is from your own normal is computed.
        SkinTemperature = "skin_temperature",
    }

    SleepStage { Awake = "awake", Rem = "rem", Light = "light", Deep = "deep" }

    QuestStatus { Active = "active", Completed = "completed", Archived = "archived" }
    TaskStatus { Todo = "todo", InProgress = "in_progress", Completed = "completed" }
    #[derive(Default)]
    TaskPriority { Low = "low", #[default] Normal = "normal", High = "high" }
    BlockStatus {
        Scheduled = "scheduled",
        Completed = "completed",
        Cancelled = "cancelled",
        /// Its time came and it did not happen. Unlike `Cancelled`, which is called off ahead of
        /// time, it still counts against "Sessions kept".
        Missed = "missed",
    }
    BlockProvider { Internal = "internal" }

    /// A label you give a challenge. Nothing is computed from it.
    Difficulty { Easy = "easy", Normal = "normal", Hard = "hard", Epic = "epic" }
    /// What a challenge's running total adds up.
    TotalKind {
        /// Minutes of sessions done on tasks at or under one quest item.
        SessionMinutes = "session_minutes",
        /// The values of one metric's entries.
        MetricSum = "metric_sum",
    }

    /// A figure from your devices that can count toward an area of life.
    AreaReading {
        AsleepMinutes = "asleep_minutes",
        BadAppMinutes = "bad_app_minutes",
        Steps = "steps",
        WorkoutMinutes = "workout_minutes",
    }

    CaptureSource { Text = "text", Voice = "voice" }
    /// Where a capture is on its way. Whether it still needs you is computed from its items.
    CaptureStatus {
        Recorded = "recorded", Transcribing = "transcribing", Parsing = "parsing",
        Ready = "ready", Failed = "failed",
    }
    ItemKind {
        Task = "task", Note = "note", HabitTick = "habit_tick", MetricValue = "metric_value",
        Goal = "goal", SideQuest = "side_quest", Ambition = "ambition",
        CompleteTask = "complete_task",
    }
    ItemState {
        Proposed = "proposed", AutoFiled = "auto_filed",
        Approved = "approved", Discarded = "discarded",
    }
    /// Where a captured item or a note can go.
    PlaceKind {
        Ambition = "ambition", Goal = "goal", Milestone = "milestone", Chapter = "chapter",
        SideQuest = "side_quest", Task = "task", Habit = "habit",
    }
}
