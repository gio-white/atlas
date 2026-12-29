-- Every table and index of the current schema. Upgrades from older ones: migrations.rs.

CREATE TABLE IF NOT EXISTS metric (
    id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    value_type VARCHAR(8) NOT NULL,
    unit VARCHAR,
    aggregation VARCHAR(4) NOT NULL,
    direction VARCHAR(16) NOT NULL,
    origin VARCHAR(7) NOT NULL,
    archived_at DATETIME,
    PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_metric_slug ON metric (slug);

CREATE TABLE IF NOT EXISTS habit (
    id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    time_of_day VARCHAR(9) NOT NULL,
    first_day DATE NOT NULL,
    archived_at DATETIME,
    flag VARCHAR(8),
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_habit_slug ON habit (slug);

CREATE TABLE IF NOT EXISTS screen_category (
    id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    judgment VARCHAR(7) NOT NULL,
    archived_at DATETIME,
    PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_screen_category_slug ON screen_category (slug);

CREATE TABLE IF NOT EXISTS screen_budget (
    id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    target_kind VARCHAR(8) NOT NULL,
    target_slug VARCHAR NOT NULL,
    period VARCHAR(5) NOT NULL,
    target_value FLOAT NOT NULL,
    comparator VARCHAR(8) NOT NULL,
    active_from DATE NOT NULL,
    active_to DATE,
    PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_screen_budget_slug ON screen_budget (slug);

CREATE TABLE IF NOT EXISTS screen_device (
    id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    archived_at DATETIME,
    complete_through DATETIME,
    PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_screen_device_slug ON screen_device (slug);

CREATE TABLE IF NOT EXISTS library_topic (
    id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    archived_at DATETIME,
    PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_library_topic_slug ON library_topic (slug);

CREATE TABLE IF NOT EXISTS library_title (
    id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    kind VARCHAR(7) NOT NULL,
    creator VARCHAR,
    recommended_by VARCHAR,
    status VARCHAR(11) NOT NULL,
    started_on DATE,
    finished_on DATE,
    progress VARCHAR,
    note VARCHAR,
    rating INTEGER,
    link VARCHAR,
    image_url VARCHAR,
    image_bytes BLOB,
    image_media_type VARCHAR,
    archived_at DATETIME,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_library_title_slug ON library_title (slug);

CREATE TABLE IF NOT EXISTS sleep_session (
    id INTEGER NOT NULL,
    started_at DATETIME NOT NULL,
    ended_at DATETIME NOT NULL,
    occurred_on DATE NOT NULL,
    note VARCHAR,
    source VARCHAR(6) NOT NULL,
    created_at DATETIME NOT NULL,
    device VARCHAR,
    PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS ix_sleep_session_occurred_on ON sleep_session (occurred_on);

CREATE TABLE IF NOT EXISTS health_day (
    id INTEGER NOT NULL,
    kind VARCHAR(22) NOT NULL,
    day DATE NOT NULL,
    value FLOAT NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ux_health_day_kind_day UNIQUE (kind, day)
);

CREATE TABLE IF NOT EXISTS health_workout (
    id INTEGER NOT NULL,
    activity VARCHAR NOT NULL,
    started_at DATETIME NOT NULL,
    ended_at DATETIME NOT NULL,
    occurred_on DATE NOT NULL,
    energy_kcal FLOAT,
    distance_km FLOAT,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ux_health_workout_start_activity UNIQUE (started_at, activity)
);

CREATE INDEX IF NOT EXISTS ix_health_workout_occurred_on ON health_workout (occurred_on);

CREATE TABLE IF NOT EXISTS phone_key (
    id INTEGER NOT NULL,
    name VARCHAR NOT NULL,
    key_hash VARCHAR NOT NULL,
    created_at DATETIME NOT NULL,
    last_used_at DATETIME,
    PRIMARY KEY (id),
    UNIQUE (key_hash)
);

CREATE TABLE IF NOT EXISTS phone_delivery (
    id INTEGER NOT NULL,
    received_at DATETIME NOT NULL,
    sender VARCHAR NOT NULL,
    counts JSON NOT NULL,
    problems JSON NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS claude_change (
    id INTEGER NOT NULL,
    made_at DATETIME NOT NULL,
    tool VARCHAR NOT NULL,
    words VARCHAR NOT NULL,
    asked JSON NOT NULL,
    answer JSON NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS ambition (
    id INTEGER NOT NULL,
    title VARCHAR NOT NULL,
    description VARCHAR,
    target_on DATE,
    weight FLOAT,
    position INTEGER NOT NULL,
    status VARCHAR(9) NOT NULL,
    completed_at DATETIME,
    archived_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS side_quest (
    id INTEGER NOT NULL,
    title VARCHAR NOT NULL,
    description VARCHAR,
    due_on DATE,
    position INTEGER NOT NULL,
    status VARCHAR(9) NOT NULL,
    completed_at DATETIME,
    archived_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS challenge (
    id INTEGER NOT NULL,
    template VARCHAR,
    title VARCHAR NOT NULL,
    description VARCHAR,
    badge VARCHAR NOT NULL,
    difficulty VARCHAR(6) NOT NULL,
    tiers JSON NOT NULL,
    reward VARCHAR,
    starts_on DATE NOT NULL,
    ends_on DATE NOT NULL,
    abandoned_at DATETIME,
    settled_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_challenge_end_after_start CHECK (ends_on >= starts_on)
);

CREATE INDEX IF NOT EXISTS ix_challenge_template ON challenge (template);

CREATE TABLE IF NOT EXISTS google_account (
    id INTEGER NOT NULL,
    email VARCHAR NOT NULL,
    refresh_token VARCHAR NOT NULL,
    access_token VARCHAR,
    access_expires_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS calendar_push (
    id INTEGER NOT NULL,
    email VARCHAR NOT NULL,
    allowed BOOLEAN NOT NULL,
    enabled BOOLEAN NOT NULL,
    calendar_id VARCHAR,
    sent_at DATETIME,
    error VARCHAR,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS calendar_push_event (
    block_id INTEGER NOT NULL,
    event_id VARCHAR NOT NULL,
    fingerprint VARCHAR NOT NULL,
    PRIMARY KEY (block_id),
    UNIQUE (event_id)
);

CREATE TABLE IF NOT EXISTS capture (
    id INTEGER NOT NULL,
    source VARCHAR(5) NOT NULL,
    status VARCHAR(12) NOT NULL,
    transcript_raw VARCHAR NOT NULL,
    transcript_clean VARCHAR,
    language VARCHAR,
    parser VARCHAR,
    error VARCHAR,
    audio_bytes BLOB,
    audio_type VARCHAR,
    audio_seconds FLOAT,
    occurred_on DATE NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS schema_version (
    id INTEGER NOT NULL,
    version INTEGER NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS entry (
    id INTEGER NOT NULL,
    metric_id INTEGER NOT NULL,
    occurred_on DATE NOT NULL,
    occurred_at DATETIME,
    value_num FLOAT,
    value_bool BOOLEAN,
    value_text VARCHAR,
    note VARCHAR,
    source VARCHAR(6) NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(metric_id) REFERENCES metric (id)
);

CREATE INDEX IF NOT EXISTS ix_entry_metric_id_occurred_on ON entry (metric_id, occurred_on);

CREATE TABLE IF NOT EXISTS habit_rule (
    id INTEGER NOT NULL,
    habit_id INTEGER NOT NULL,
    starts_on DATE NOT NULL,
    frequency VARCHAR(13) NOT NULL,
    weekdays JSON,
    times INTEGER,
    "check" VARCHAR(6) NOT NULL,
    source VARCHAR(16),
    source_ref VARCHAR,
    threshold VARCHAR(8),
    value FLOAT,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_habit_rule_check_fields CHECK (("check" = 'MANUAL' AND source IS NULL AND source_ref IS NULL AND threshold IS NULL AND value IS NULL) OR ("check" = 'DATA' AND source IS NOT NULL AND threshold IS NOT NULL AND value IS NOT NULL)),
    CONSTRAINT ck_habit_rule_frequency_fields CHECK ((frequency = 'EVERY_DAY' AND weekdays IS NULL AND times IS NULL) OR (frequency = 'SPECIFIC_DAYS' AND weekdays IS NOT NULL AND times IS NULL) OR (frequency IN ('TIMES_A_WEEK', 'TIMES_A_MONTH') AND times IS NOT NULL AND weekdays IS NULL)),
    FOREIGN KEY(habit_id) REFERENCES habit (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_habit_rule_habit_id ON habit_rule (habit_id);

CREATE UNIQUE INDEX IF NOT EXISTS ux_habit_rule_habit_starts_on ON habit_rule (habit_id, starts_on);

CREATE TABLE IF NOT EXISTS habit_mark (
    id INTEGER NOT NULL,
    habit_id INTEGER NOT NULL,
    day DATE NOT NULL,
    result VARCHAR(8) NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(habit_id) REFERENCES habit (id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_habit_mark_habit_day ON habit_mark (habit_id, day);

CREATE INDEX IF NOT EXISTS ix_habit_mark_habit_id ON habit_mark (habit_id);

CREATE TABLE IF NOT EXISTS habit_note (
    id INTEGER NOT NULL,
    habit_id INTEGER NOT NULL,
    day DATE NOT NULL,
    text VARCHAR NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(habit_id) REFERENCES habit (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_habit_note_habit_id ON habit_note (habit_id);

CREATE UNIQUE INDEX IF NOT EXISTS ux_habit_note_habit_day ON habit_note (habit_id, day);

CREATE TABLE IF NOT EXISTS habit_freeze (
    id INTEGER NOT NULL,
    habit_id INTEGER,
    start_on DATE NOT NULL,
    end_on DATE NOT NULL,
    reason VARCHAR,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_habit_freeze_end_after_start CHECK (end_on >= start_on),
    FOREIGN KEY(habit_id) REFERENCES habit (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_habit_freeze_habit_id ON habit_freeze (habit_id);

CREATE TABLE IF NOT EXISTS screen_app (
    id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    category_id INTEGER NOT NULL,
    metric_id INTEGER NOT NULL,
    archived_at DATETIME,
    PRIMARY KEY (id),
    FOREIGN KEY(category_id) REFERENCES screen_category (id),
    UNIQUE (metric_id),
    FOREIGN KEY(metric_id) REFERENCES metric (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_screen_app_slug ON screen_app (slug);

CREATE TABLE IF NOT EXISTS library_title_topic (
    title_id INTEGER NOT NULL,
    topic_id INTEGER NOT NULL,
    PRIMARY KEY (title_id, topic_id),
    FOREIGN KEY(title_id) REFERENCES library_title (id),
    FOREIGN KEY(topic_id) REFERENCES library_topic (id)
);

CREATE TABLE IF NOT EXISTS sleep_session_stage (
    id INTEGER NOT NULL,
    session_id INTEGER NOT NULL,
    stage VARCHAR(5) NOT NULL,
    started_at DATETIME NOT NULL,
    ended_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(session_id) REFERENCES sleep_session (id)
);

CREATE INDEX IF NOT EXISTS ix_sleep_session_stage_session_id ON sleep_session_stage (session_id);

CREATE TABLE IF NOT EXISTS goal (
    id INTEGER NOT NULL,
    pin_rank INTEGER,
    ambition_id INTEGER,
    title VARCHAR NOT NULL,
    description VARCHAR,
    success_description VARCHAR,
    due_on DATE,
    weight FLOAT,
    position INTEGER NOT NULL,
    status VARCHAR(9) NOT NULL,
    completed_at DATETIME,
    archived_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(ambition_id) REFERENCES ambition (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_goal_ambition_id ON goal (ambition_id);

CREATE TABLE IF NOT EXISTS challenge_habit (
    id INTEGER NOT NULL,
    challenge_id INTEGER NOT NULL,
    habit_id INTEGER NOT NULL,
    made_for_challenge BOOLEAN NOT NULL,
    position INTEGER NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(challenge_id) REFERENCES challenge (id) ON DELETE RESTRICT,
    FOREIGN KEY(habit_id) REFERENCES habit (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_challenge_habit_habit_id ON challenge_habit (habit_id);

CREATE UNIQUE INDEX IF NOT EXISTS ux_challenge_habit ON challenge_habit (challenge_id, habit_id);

CREATE INDEX IF NOT EXISTS ix_challenge_habit_challenge_id ON challenge_habit (challenge_id);

CREATE TABLE IF NOT EXISTS calendar_source (
    id INTEGER NOT NULL,
    account_id INTEGER NOT NULL,
    external_id VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    color VARCHAR NOT NULL,
    "primary" BOOLEAN NOT NULL,
    visible BOOLEAN NOT NULL,
    position INTEGER NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ux_calendar_source_external UNIQUE (account_id, external_id),
    FOREIGN KEY(account_id) REFERENCES google_account (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_calendar_source_account_id ON calendar_source (account_id);

CREATE TABLE IF NOT EXISTS capture_item (
    id INTEGER NOT NULL,
    capture_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    kind VARCHAR(13) NOT NULL,
    state VARCHAR(10) NOT NULL,
    title VARCHAR NOT NULL,
    body VARCHAR,
    span VARCHAR,
    when_words VARCHAR,
    due_on DATE,
    start_time TIME,
    end_time TIME,
    priority VARCHAR(6),
    target VARCHAR,
    value FLOAT,
    place_kind VARCHAR(10),
    place_key VARCHAR,
    candidates JSON,
    corrections JSON,
    result_kind VARCHAR,
    result_id INTEGER,
    decided_at DATETIME,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_capture_item_place_pair CHECK ((place_kind IS NULL) = (place_key IS NULL)),
    FOREIGN KEY(capture_id) REFERENCES capture (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_capture_item_capture_id ON capture_item (capture_id);

CREATE TABLE IF NOT EXISTS screen_session (
    id INTEGER NOT NULL,
    app_id INTEGER NOT NULL,
    device_id INTEGER,
    started_at DATETIME,
    ended_at DATETIME,
    minutes FLOAT NOT NULL,
    occurred_on DATE NOT NULL,
    note VARCHAR,
    source VARCHAR(6) NOT NULL,
    created_at DATETIME NOT NULL,
    entry_id INTEGER,
    PRIMARY KEY (id),
    FOREIGN KEY(app_id) REFERENCES screen_app (id),
    FOREIGN KEY(device_id) REFERENCES screen_device (id),
    UNIQUE (entry_id),
    FOREIGN KEY(entry_id) REFERENCES entry (id)
);

CREATE INDEX IF NOT EXISTS ix_screen_session_app_id_occurred_on ON screen_session (app_id, occurred_on);

CREATE TABLE IF NOT EXISTS milestone (
    id INTEGER NOT NULL,
    goal_id INTEGER NOT NULL,
    title VARCHAR NOT NULL,
    description VARCHAR,
    due_on DATE,
    weight FLOAT,
    position INTEGER NOT NULL,
    status VARCHAR(9) NOT NULL,
    completed_at DATETIME,
    archived_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(goal_id) REFERENCES goal (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_milestone_goal_id ON milestone (goal_id);

CREATE TABLE IF NOT EXISTS chapter (
    id INTEGER NOT NULL,
    milestone_id INTEGER,
    side_quest_id INTEGER,
    title VARCHAR NOT NULL,
    description VARCHAR,
    weight FLOAT,
    position INTEGER NOT NULL,
    archived_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_chapter_one_parent CHECK ((milestone_id IS NULL) <> (side_quest_id IS NULL)),
    FOREIGN KEY(milestone_id) REFERENCES milestone (id) ON DELETE RESTRICT,
    FOREIGN KEY(side_quest_id) REFERENCES side_quest (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_chapter_side_quest_id ON chapter (side_quest_id);

CREATE INDEX IF NOT EXISTS ix_chapter_milestone_id ON chapter (milestone_id);

CREATE TABLE IF NOT EXISTS task (
    id INTEGER NOT NULL,
    title VARCHAR NOT NULL,
    description VARCHAR,
    status VARCHAR(11) NOT NULL,
    priority VARCHAR(6) NOT NULL,
    estimate_minutes INTEGER,
    due_on DATE,
    weight FLOAT,
    position INTEGER NOT NULL,
    ambition_id INTEGER,
    goal_id INTEGER,
    milestone_id INTEGER,
    chapter_id INTEGER,
    side_quest_id INTEGER,
    organized_at DATETIME,
    started_at DATETIME,
    completed_at DATETIME,
    archived_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_task_at_most_one_parent CHECK ((ambition_id IS NOT NULL) + (goal_id IS NOT NULL) + (milestone_id IS NOT NULL) + (chapter_id IS NOT NULL) + (side_quest_id IS NOT NULL) <= 1),
    CONSTRAINT ck_task_parent_is_organized CHECK ((ambition_id IS NULL AND goal_id IS NULL AND milestone_id IS NULL AND chapter_id IS NULL AND side_quest_id IS NULL) OR organized_at IS NOT NULL),
    CONSTRAINT ck_task_completed_at CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL)),
    CONSTRAINT ck_task_estimate_positive CHECK (estimate_minutes IS NULL OR estimate_minutes > 0),
    FOREIGN KEY(ambition_id) REFERENCES ambition (id) ON DELETE RESTRICT,
    FOREIGN KEY(goal_id) REFERENCES goal (id) ON DELETE RESTRICT,
    FOREIGN KEY(milestone_id) REFERENCES milestone (id) ON DELETE RESTRICT,
    FOREIGN KEY(chapter_id) REFERENCES chapter (id) ON DELETE RESTRICT,
    FOREIGN KEY(side_quest_id) REFERENCES side_quest (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_task_chapter_id ON task (chapter_id);

CREATE INDEX IF NOT EXISTS ix_task_organized_at ON task (organized_at);

CREATE INDEX IF NOT EXISTS ix_task_ambition_id ON task (ambition_id);

CREATE INDEX IF NOT EXISTS ix_task_milestone_id ON task (milestone_id);

CREATE INDEX IF NOT EXISTS ix_task_side_quest_id ON task (side_quest_id);

CREATE INDEX IF NOT EXISTS ix_task_goal_id ON task (goal_id);

CREATE TABLE IF NOT EXISTS habit_support (
    id INTEGER NOT NULL,
    habit_id INTEGER NOT NULL,
    ambition_id INTEGER,
    goal_id INTEGER,
    milestone_id INTEGER,
    side_quest_id INTEGER,
    chapter_id INTEGER,
    task_id INTEGER,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_habit_support_one_item CHECK ((ambition_id IS NOT NULL) + (goal_id IS NOT NULL) + (milestone_id IS NOT NULL) + (side_quest_id IS NOT NULL) + (chapter_id IS NOT NULL) + (task_id IS NOT NULL) = 1),
    FOREIGN KEY(habit_id) REFERENCES habit (id) ON DELETE RESTRICT,
    FOREIGN KEY(ambition_id) REFERENCES ambition (id) ON DELETE RESTRICT,
    FOREIGN KEY(goal_id) REFERENCES goal (id) ON DELETE RESTRICT,
    FOREIGN KEY(milestone_id) REFERENCES milestone (id) ON DELETE RESTRICT,
    FOREIGN KEY(side_quest_id) REFERENCES side_quest (id) ON DELETE RESTRICT,
    FOREIGN KEY(chapter_id) REFERENCES chapter (id) ON DELETE RESTRICT,
    FOREIGN KEY(task_id) REFERENCES task (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_habit_support_milestone_id ON habit_support (milestone_id);

CREATE INDEX IF NOT EXISTS ix_habit_support_habit_id ON habit_support (habit_id);

CREATE INDEX IF NOT EXISTS ix_habit_support_chapter_id ON habit_support (chapter_id);

CREATE UNIQUE INDEX IF NOT EXISTS ux_habit_support_goal_id ON habit_support (habit_id, goal_id) WHERE goal_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_habit_support_task_id ON habit_support (habit_id, task_id) WHERE task_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_habit_support_milestone_id ON habit_support (habit_id, milestone_id) WHERE milestone_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_habit_support_side_quest_id ON habit_support (side_quest_id);

CREATE INDEX IF NOT EXISTS ix_habit_support_task_id ON habit_support (task_id);

CREATE UNIQUE INDEX IF NOT EXISTS ux_habit_support_side_quest_id ON habit_support (habit_id, side_quest_id) WHERE side_quest_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_habit_support_chapter_id ON habit_support (habit_id, chapter_id) WHERE chapter_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_habit_support_ambition_id ON habit_support (habit_id, ambition_id) WHERE ambition_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_habit_support_goal_id ON habit_support (goal_id);

CREATE INDEX IF NOT EXISTS ix_habit_support_ambition_id ON habit_support (ambition_id);

CREATE TABLE IF NOT EXISTS time_block (
    id INTEGER NOT NULL,
    task_id INTEGER NOT NULL,
    start_at DATETIME NOT NULL,
    end_at DATETIME NOT NULL,
    status VARCHAR(9) NOT NULL,
    provider VARCHAR(8) NOT NULL,
    external_event_id VARCHAR,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_time_block_end_after_start CHECK (end_at > start_at),
    FOREIGN KEY(task_id) REFERENCES task (id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_time_block_provider_external_event ON time_block (provider, external_event_id) WHERE external_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_time_block_task_id ON time_block (task_id);

CREATE INDEX IF NOT EXISTS ix_time_block_start_at ON time_block (start_at);

CREATE TABLE IF NOT EXISTS challenge_total (
    id INTEGER NOT NULL,
    challenge_id INTEGER NOT NULL,
    kind VARCHAR(15) NOT NULL,
    label VARCHAR NOT NULL,
    target FLOAT NOT NULL,
    metric_id INTEGER,
    ambition_id INTEGER,
    goal_id INTEGER,
    milestone_id INTEGER,
    side_quest_id INTEGER,
    chapter_id INTEGER,
    task_id INTEGER,
    position INTEGER NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_challenge_total_target CHECK (target > 0),
    CONSTRAINT ck_challenge_total_fields CHECK ((kind = 'METRIC_SUM' AND metric_id IS NOT NULL AND ambition_id IS NULL AND goal_id IS NULL AND milestone_id IS NULL AND side_quest_id IS NULL AND chapter_id IS NULL AND task_id IS NULL) OR (kind = 'SESSION_MINUTES' AND metric_id IS NULL AND (ambition_id IS NOT NULL) + (goal_id IS NOT NULL) + (milestone_id IS NOT NULL) + (side_quest_id IS NOT NULL) + (chapter_id IS NOT NULL) + (task_id IS NOT NULL) <= 1)),
    FOREIGN KEY(challenge_id) REFERENCES challenge (id) ON DELETE RESTRICT,
    FOREIGN KEY(metric_id) REFERENCES metric (id) ON DELETE RESTRICT,
    FOREIGN KEY(ambition_id) REFERENCES ambition (id) ON DELETE RESTRICT,
    FOREIGN KEY(goal_id) REFERENCES goal (id) ON DELETE RESTRICT,
    FOREIGN KEY(milestone_id) REFERENCES milestone (id) ON DELETE RESTRICT,
    FOREIGN KEY(side_quest_id) REFERENCES side_quest (id) ON DELETE RESTRICT,
    FOREIGN KEY(chapter_id) REFERENCES chapter (id) ON DELETE RESTRICT,
    FOREIGN KEY(task_id) REFERENCES task (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_challenge_total_ambition_id ON challenge_total (ambition_id);

CREATE INDEX IF NOT EXISTS ix_challenge_total_challenge_id ON challenge_total (challenge_id);

CREATE INDEX IF NOT EXISTS ix_challenge_total_milestone_id ON challenge_total (milestone_id);

CREATE INDEX IF NOT EXISTS ix_challenge_total_task_id ON challenge_total (task_id);

CREATE INDEX IF NOT EXISTS ix_challenge_total_metric_id ON challenge_total (metric_id);

CREATE INDEX IF NOT EXISTS ix_challenge_total_chapter_id ON challenge_total (chapter_id);

CREATE INDEX IF NOT EXISTS ix_challenge_total_goal_id ON challenge_total (goal_id);

CREATE INDEX IF NOT EXISTS ix_challenge_total_side_quest_id ON challenge_total (side_quest_id);

CREATE TABLE IF NOT EXISTS note (
    id INTEGER NOT NULL,
    text VARCHAR NOT NULL,
    occurred_on DATE NOT NULL,
    ambition_id INTEGER,
    goal_id INTEGER,
    milestone_id INTEGER,
    chapter_id INTEGER,
    side_quest_id INTEGER,
    task_id INTEGER,
    habit_id INTEGER,
    capture_item_id INTEGER,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_note_at_most_one_link CHECK ((ambition_id IS NOT NULL) + (goal_id IS NOT NULL) + (milestone_id IS NOT NULL) + (chapter_id IS NOT NULL) + (side_quest_id IS NOT NULL) + (task_id IS NOT NULL) + (habit_id IS NOT NULL) <= 1),
    FOREIGN KEY(ambition_id) REFERENCES ambition (id) ON DELETE RESTRICT,
    FOREIGN KEY(goal_id) REFERENCES goal (id) ON DELETE RESTRICT,
    FOREIGN KEY(milestone_id) REFERENCES milestone (id) ON DELETE RESTRICT,
    FOREIGN KEY(chapter_id) REFERENCES chapter (id) ON DELETE RESTRICT,
    FOREIGN KEY(side_quest_id) REFERENCES side_quest (id) ON DELETE RESTRICT,
    FOREIGN KEY(task_id) REFERENCES task (id) ON DELETE RESTRICT,
    FOREIGN KEY(habit_id) REFERENCES habit (id) ON DELETE RESTRICT,
    FOREIGN KEY(capture_item_id) REFERENCES capture_item (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_note_occurred_on ON note (occurred_on);

CREATE INDEX IF NOT EXISTS ix_note_task_id ON note (task_id);

CREATE INDEX IF NOT EXISTS ix_note_milestone_id ON note (milestone_id);

CREATE INDEX IF NOT EXISTS ix_note_capture_item_id ON note (capture_item_id);

CREATE INDEX IF NOT EXISTS ix_note_ambition_id ON note (ambition_id);

CREATE INDEX IF NOT EXISTS ix_note_side_quest_id ON note (side_quest_id);

CREATE INDEX IF NOT EXISTS ix_note_goal_id ON note (goal_id);

CREATE INDEX IF NOT EXISTS ix_note_habit_id ON note (habit_id);

CREATE INDEX IF NOT EXISTS ix_note_chapter_id ON note (chapter_id);

CREATE TABLE IF NOT EXISTS life_area (
    id INTEGER NOT NULL,
    slug VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    position INTEGER NOT NULL,
    archived_at DATETIME,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_life_area_slug ON life_area (slug);

CREATE TABLE IF NOT EXISTS sub_area (
    id INTEGER NOT NULL,
    area_id INTEGER NOT NULL,
    name VARCHAR NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ux_sub_area_area_name UNIQUE (area_id, name),
    FOREIGN KEY(area_id) REFERENCES life_area (id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS area_link (
    id INTEGER NOT NULL,
    area_id INTEGER NOT NULL,
    sub_area_id INTEGER,
    habit_id INTEGER,
    goal_id INTEGER,
    reading VARCHAR(15),
    importance INTEGER NOT NULL,
    target FLOAT,
    every_days INTEGER,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_area_link_one_thing CHECK ((habit_id IS NOT NULL) + (goal_id IS NOT NULL) + (reading IS NOT NULL) = 1),
    CONSTRAINT ck_area_link_importance CHECK (importance BETWEEN 1 AND 5),
    CONSTRAINT ck_area_link_rhythm CHECK ((target IS NULL AND every_days IS NULL) OR (target > 0 AND every_days BETWEEN 1 AND 365)),
    CONSTRAINT ux_area_link_habit UNIQUE (area_id, habit_id),
    CONSTRAINT ux_area_link_goal UNIQUE (area_id, goal_id),
    CONSTRAINT ux_area_link_reading UNIQUE (area_id, reading),
    FOREIGN KEY(area_id) REFERENCES life_area (id) ON DELETE RESTRICT,
    FOREIGN KEY(sub_area_id) REFERENCES sub_area (id) ON DELETE SET NULL,
    FOREIGN KEY(habit_id) REFERENCES habit (id) ON DELETE CASCADE,
    FOREIGN KEY(goal_id) REFERENCES goal (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_area_link_sub_area_id ON area_link (sub_area_id);

CREATE INDEX IF NOT EXISTS ix_area_link_habit_id ON area_link (habit_id);

CREATE INDEX IF NOT EXISTS ix_area_link_goal_id ON area_link (goal_id);

CREATE TABLE IF NOT EXISTS area_left_out (
    id INTEGER NOT NULL,
    habit_id INTEGER,
    goal_id INTEGER,
    reading VARCHAR(15),
    created_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_area_left_out_one_thing CHECK ((habit_id IS NOT NULL) + (goal_id IS NOT NULL) + (reading IS NOT NULL) = 1),
    CONSTRAINT ux_area_left_out_habit UNIQUE (habit_id),
    CONSTRAINT ux_area_left_out_goal UNIQUE (goal_id),
    CONSTRAINT ux_area_left_out_reading UNIQUE (reading),
    FOREIGN KEY(habit_id) REFERENCES habit (id) ON DELETE CASCADE,
    FOREIGN KEY(goal_id) REFERENCES goal (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS season (
    id INTEGER NOT NULL,
    preset VARCHAR,
    name VARCHAR NOT NULL,
    description VARCHAR,
    starts_on DATE NOT NULL,
    days INTEGER NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_season_days CHECK (days BETWEEN 7 AND 365),
    CONSTRAINT ux_season_starts_on UNIQUE (starts_on)
);

CREATE TABLE IF NOT EXISTS season_focus (
    id INTEGER NOT NULL,
    season_id INTEGER NOT NULL,
    area_id INTEGER NOT NULL,
    focus INTEGER NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_season_focus_focus CHECK (focus BETWEEN 0 AND 5),
    CONSTRAINT ux_season_focus_season_area UNIQUE (season_id, area_id),
    FOREIGN KEY(season_id) REFERENCES season (id) ON DELETE CASCADE,
    FOREIGN KEY(area_id) REFERENCES life_area (id) ON DELETE RESTRICT
);
