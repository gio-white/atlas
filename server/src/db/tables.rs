//! Every table with an `id`, one struct each. `schema.sql` has their constraints.

use super::names::*;
use crate::base::{Blob, Day, Instant, Json, Period, TimeText, Value, table};

table! {
    #[derive(serde::Serialize)]
    Metric = "metric" {
        slug: String,
        name: String,
        value_type: ValueType,
        unit: Option<String>,
        aggregation: Aggregation,
        direction: Direction,
        origin: MetricOrigin,
        archived_at: Option<Instant>,
    }

    Entry = "entry" {
        metric_id: i64,
        occurred_on: Day,
        occurred_at: Option<Instant>,
        value_num: Option<f64>,
        value_bool: Option<bool>,
        value_text: Option<String>,
        note: Option<String>,
        source: Source,
        created_at: Instant,
    }

    /// Something you do again and again. How often and how it is checked are in its `HabitRule`
    /// versions; its name and time of day are not versioned.
    Habit = "habit" {
        slug: String,
        name: String,
        time_of_day: TimeOfDay,
        first_day: Day,
        archived_at: Option<Instant>,
        flag: Option<HabitFlag>,
        created_at: Instant,
    }

    /// One version of a habit's rule. A day is judged by the version with the latest `starts_on`
    /// on or before it; there is at most one per habit and day.
    HabitRule = "habit_rule" {
        habit_id: i64,
        starts_on: Day,
        frequency: Frequency,
        weekdays: Option<Json<Vec<i64>>>,
        times: Option<i64>,
        check: HabitCheck,
        source: Option<HabitSource>,
        source_ref: Option<String>,
        threshold: Option<Threshold>,
        value: Option<f64>,
        created_at: Instant,
    }

    /// Your answer for one day: a tick on a manual habit, "Set by you" on a data one.
    HabitMark = "habit_mark" {
        habit_id: i64,
        day: Day,
        result: MarkResult,
        created_at: Instant,
    }

    /// What you wrote about one day of a habit. Never part of how the day is judged.
    HabitNote = "habit_note" {
        habit_id: i64,
        day: Day,
        text: String,
        updated_at: Instant,
    }

    /// Days that are neither Done nor Not done, for one habit or (no `habit_id`) all of them.
    HabitFreeze = "habit_freeze" {
        habit_id: Option<i64>,
        start_on: Day,
        end_on: Day,
        reason: Option<String>,
        created_at: Instant,
    }

    #[derive(serde::Serialize)]
    ScreenCategory = "screen_category" {
        slug: String,
        name: String,
        judgment: ScreenJudgment,
        archived_at: Option<Instant>,
    }

    ScreenApp = "screen_app" {
        slug: String,
        name: String,
        category_id: i64,
        metric_id: i64,
        archived_at: Option<Instant>,
    }

    #[derive(serde::Serialize)]
    ScreenBudget = "screen_budget" {
        slug: String,
        name: String,
        target_kind: BudgetTarget,
        target_slug: String,
        period: Period,
        target_value: f64,
        comparator: Comparator,
        active_from: Day,
        active_to: Option<Day>,
    }

    #[derive(serde::Serialize)]
    ScreenDevice = "screen_device" {
        slug: String,
        name: String,
        archived_at: Option<Instant>,
        /// The time its screen time is complete up to, written by whatever imports it.
        complete_through: Option<Instant>,
    }

    ScreenSession = "screen_session" {
        app_id: i64,
        device_id: Option<i64>,
        started_at: Option<Instant>,
        ended_at: Option<Instant>,
        minutes: f64,
        occurred_on: Day,
        note: Option<String>,
        source: Source,
        created_at: Instant,
        entry_id: Option<i64>,
    }

    #[derive(serde::Serialize)]
    LibraryTopic = "library_topic" {
        slug: String,
        name: String,
        archived_at: Option<Instant>,
    }

    LibraryTitle = "library_title" {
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
        image_url: Option<String>,
        image_bytes: Option<Blob>,
        image_media_type: Option<String>,
        archived_at: Option<Instant>,
        created_at: Instant,
    }

    SleepSession = "sleep_session" {
        started_at: Instant,
        ended_at: Instant,
        occurred_on: Day,
        note: Option<String>,
        source: Source,
        created_at: Instant,
        /// What recorded the night, as the iPhone names it ("Apple Watch"); empty when not known.
        device: Option<String>,
    }

    SleepSessionStage = "sleep_session_stage" {
        session_id: i64,
        stage: SleepStage,
        started_at: Instant,
        ended_at: Instant,
    }

    /// One daily figure from Apple Health, in its kind's own unit (`HealthKind::unit`).
    HealthDay = "health_day" {
        kind: HealthKind,
        day: Day,
        value: f64,
        updated_at: Instant,
    }

    HealthWorkout = "health_workout" {
        /// Apple's name for it, in words ("Running").
        activity: String,
        started_at: Instant,
        ended_at: Instant,
        /// The local day it started.
        occurred_on: Day,
        energy_kcal: Option<f64>,
        distance_km: Option<f64>,
        updated_at: Instant,
    }

    /// A secret that lets a phone add data. Only its hash is kept, and export leaves this table
    /// out.
    PhoneKey = "phone_key" {
        name: String,
        key_hash: String,
        created_at: Instant,
        last_used_at: Option<Instant>,
    }

    /// What one delivery brought, for Settings. The newest few are kept, and none exported.
    PhoneDelivery = "phone_delivery" {
        received_at: Instant,
        sender: String,
        counts: Json<Value>,
        problems: Json<Vec<String>>,
    }

    /// Something Claude changed, for Settings and to recognise a repeat. The newest are kept, and
    /// none exported.
    ClaudeChange = "claude_change" {
        made_at: Instant,
        tool: String,
        /// What it did, as Settings says it.
        words: String,
        asked: Json<Value>,
        answer: Json<Value>,
    }

    Ambition = "ambition" {
        title: String,
        description: Option<String>,
        target_on: Option<Day>,
        weight: Option<f64>,
        position: i64,
        status: QuestStatus,
        completed_at: Option<Instant>,
        archived_at: Option<Instant>,
        created_at: Instant,
        updated_at: Instant,
    }

    Goal = "goal" {
        /// Its place among the goals pinned to Home, 1 first; empty when it is not pinned.
        pin_rank: Option<i64>,
        ambition_id: Option<i64>,
        title: String,
        description: Option<String>,
        success_description: Option<String>,
        due_on: Option<Day>,
        weight: Option<f64>,
        position: i64,
        status: QuestStatus,
        completed_at: Option<Instant>,
        archived_at: Option<Instant>,
        created_at: Instant,
        updated_at: Instant,
    }

    Milestone = "milestone" {
        goal_id: i64,
        title: String,
        description: Option<String>,
        due_on: Option<Day>,
        weight: Option<f64>,
        position: i64,
        status: QuestStatus,
        completed_at: Option<Instant>,
        archived_at: Option<Instant>,
        created_at: Instant,
        updated_at: Instant,
    }

    SideQuest = "side_quest" {
        title: String,
        description: Option<String>,
        due_on: Option<Day>,
        position: i64,
        status: QuestStatus,
        completed_at: Option<Instant>,
        archived_at: Option<Instant>,
        created_at: Instant,
        updated_at: Instant,
    }

    /// A group of tasks inside one milestone or side quest.
    Chapter = "chapter" {
        milestone_id: Option<i64>,
        side_quest_id: Option<i64>,
        title: String,
        description: Option<String>,
        weight: Option<f64>,
        position: i64,
        archived_at: Option<Instant>,
        created_at: Instant,
        updated_at: Instant,
    }

    /// At most one of the parent columns is set. With none, and never organized, it is in the
    /// Inbox.
    Task = "task" {
        title: String,
        description: Option<String>,
        status: TaskStatus,
        priority: TaskPriority,
        estimate_minutes: Option<i64>,
        due_on: Option<Day>,
        weight: Option<f64>,
        position: i64,
        ambition_id: Option<i64>,
        goal_id: Option<i64>,
        milestone_id: Option<i64>,
        chapter_id: Option<i64>,
        side_quest_id: Option<i64>,
        organized_at: Option<Instant>,
        started_at: Option<Instant>,
        completed_at: Option<Instant>,
        archived_at: Option<Instant>,
        created_at: Instant,
        updated_at: Instant,
    }

    /// A habit supports one quest item, at any level. No quest rule reads it.
    HabitSupport = "habit_support" {
        habit_id: i64,
        ambition_id: Option<i64>,
        goal_id: Option<i64>,
        milestone_id: Option<i64>,
        side_quest_id: Option<i64>,
        chapter_id: Option<i64>,
        task_id: Option<i64>,
        created_at: Instant,
    }

    /// A session: time set aside for a task.
    #[derive(serde::Serialize)]
    TimeBlock = "time_block" {
        task_id: i64,
        start_at: Instant,
        end_at: Instant,
        status: BlockStatus,
        provider: BlockProvider,
        external_event_id: Option<String>,
        created_at: Instant,
        updated_at: Instant,
    }

    /// One challenge you take part in, for a fixed window of days. Joining one from the catalog
    /// copies its title, tiers, habits, and totals here, so a later change to the catalog never
    /// changes a challenge under way.
    Challenge = "challenge" {
        /// The catalog entry it was joined from; empty when you made it.
        template: Option<String>,
        title: String,
        description: Option<String>,
        badge: String,
        difficulty: Difficulty,
        /// Thresholds in percent, ascending: Bronze, Silver, Gold, and so on.
        tiers: Json<Vec<i64>>,
        reward: Option<String>,
        starts_on: Day,
        ends_on: Day,
        abandoned_at: Option<Instant>,
        /// When the habits made for it were archived, after it ended or was abandoned.
        settled_at: Option<Instant>,
        created_at: Instant,
        updated_at: Instant,
    }

    /// A habit a challenge counts. Its ticks are the habit's own: nothing is logged twice.
    ChallengeHabit = "challenge_habit" {
        challenge_id: i64,
        habit_id: i64,
        /// Created when you joined; archived when the challenge ends.
        made_for_challenge: bool,
        position: i64,
        created_at: Instant,
    }

    /// A running total a challenge counts. Session time names at most one quest item (none
    /// counts every session); a metric's sum names its metric.
    ChallengeTotal = "challenge_total" {
        challenge_id: i64,
        kind: TotalKind,
        label: String,
        /// Minutes for session time; the metric's own unit otherwise.
        target: f64,
        metric_id: Option<i64>,
        ambition_id: Option<i64>,
        goal_id: Option<i64>,
        milestone_id: Option<i64>,
        side_quest_id: Option<i64>,
        chapter_id: Option<i64>,
        task_id: Option<i64>,
        position: i64,
        created_at: Instant,
    }

    /// A part of life: one corner of the Prism figure. An archived one keeps its past. (`area` was
    /// another table until schema 12, which old files still have.)
    Area = "life_area" {
        slug: String,
        name: String,
        position: i64,
        archived_at: Option<Instant>,
        created_at: Instant,
    }

    /// An optional group inside an area, for detail only. It never changes a score.
    SubArea = "sub_area" {
        area_id: i64,
        name: String,
    }

    /// What counts toward an area, and how much. Exactly one of `habit_id`, `goal_id`, and
    /// `reading` is set; one thing may count toward several areas.
    AreaLink = "area_link" {
        area_id: i64,
        sub_area_id: Option<i64>,
        habit_id: Option<i64>,
        goal_id: Option<i64>,
        reading: Option<AreaReading>,
        /// 1 to 5, against the other things in the same area.
        importance: i64,
        /// This much in `every_days` days; both empty to follow the habit's own rule, or what
        /// is usual for a goal or a reading.
        target: Option<f64>,
        every_days: Option<i64>,
        created_at: Instant,
    }

    /// Something you said counts toward no area, so Atlas stops asking. Exactly one of the three
    /// is set. It goes away once the thing counts somewhere.
    LeftOut = "area_left_out" {
        habit_id: Option<i64>,
        goal_id: Option<i64>,
        reading: Option<AreaReading>,
        created_at: Instant,
    }

    /// A stretch of days with its own focus. The next season cuts it short.
    Season = "season" {
        /// The preset it was started from; empty for your own.
        preset: Option<String>,
        name: String,
        description: Option<String>,
        starts_on: Day,
        days: i64,
        created_at: Instant,
        updated_at: Instant,
    }

    /// How much an area matters in a season: 5 is a main focus, 0 is paused.
    SeasonFocus = "season_focus" {
        season_id: i64,
        area_id: i64,
        focus: i64,
    }

    /// A Google account connected for Calendar. Its tokens are secrets: no answer carries them
    /// and export leaves this table out.
    GoogleAccount = "google_account" {
        email: String,
        refresh_token: String,
        access_token: Option<String>,
        access_expires_at: Option<Instant>,
        created_at: Instant,
        updated_at: Instant,
    }

    /// One calendar of a connected account, as Google lists it. `visible` is Atlas's own switch.
    CalendarSource = "calendar_source" {
        account_id: i64,
        external_id: String,
        name: String,
        color: String,
        primary: bool,
        visible: bool,
        position: i64,
        created_at: Instant,
        updated_at: Instant,
    }

    /// Sending sessions to a Google calendar Atlas made for itself. Kept when the account is
    /// disconnected, so reconnecting goes on with the same calendar.
    CalendarPush = "calendar_push" {
        email: String,
        allowed: bool,
        enabled: bool,
        calendar_id: Option<String>,
        sent_at: Option<Instant>,
        error: Option<String>,
        created_at: Instant,
        updated_at: Instant,
    }

    /// Something you said or typed into the Inbox, as it came in.
    Capture = "capture" {
        source: CaptureSource,
        status: CaptureStatus,
        transcript_raw: String,
        transcript_clean: Option<String>,
        language: Option<String>,
        /// What split it into items: `rules`, or the local model's name.
        parser: Option<String>,
        error: Option<String>,
        /// Set while the capture still holds its recording (16 kHz mono WAV), which goes once it
        /// is turned into text. The recording, `audio_bytes`, is read on its own: it is large.
        audio_type: Option<String>,
        audio_seconds: Option<f64>,
        occurred_on: Day,
        created_at: Instant,
        updated_at: Instant,
    }

    /// One item a capture proposed, and what you decided about it. The fields hold the latest
    /// version; `corrections` lists the ones you changed.
    CaptureItem = "capture_item" {
        capture_id: i64,
        position: i64,
        kind: ItemKind,
        state: ItemState,
        title: String,
        body: Option<String>,
        /// The words of the transcript it came from.
        span: Option<String>,
        when_words: Option<String>,
        due_on: Option<Day>,
        start_time: Option<TimeText>,
        end_time: Option<TimeText>,
        priority: Option<TaskPriority>,
        /// What it acts on: a habit or metric slug, or a task id.
        target: Option<String>,
        value: Option<f64>,
        place_kind: Option<PlaceKind>,
        place_key: Option<String>,
        candidates: Option<Json<Vec<Value>>>,
        corrections: Option<Json<Vec<String>>>,
        result_kind: Option<String>,
        result_id: Option<i64>,
        decided_at: Option<Instant>,
        created_at: Instant,
    }

    /// A thought you kept. It hangs on at most one item; with none it is an unlinked note.
    Note = "note" {
        text: String,
        occurred_on: Day,
        ambition_id: Option<i64>,
        goal_id: Option<i64>,
        milestone_id: Option<i64>,
        chapter_id: Option<i64>,
        side_quest_id: Option<i64>,
        task_id: Option<i64>,
        habit_id: Option<i64>,
        capture_item_id: Option<i64>,
        created_at: Instant,
        updated_at: Instant,
    }
}
