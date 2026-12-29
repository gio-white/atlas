# Data model

All tables at a glance. Field-level tables live in each feature's doc:

| Table | Doc |
| ----- | --- |
| `Metric`, `Entry` | [trackers and entries](../domain/trackers-and-entries.md#data-model) |
| `Ambition`, `Goal`, `Milestone`, `SideQuest`, `Chapter`, `Task` | [quests](../domain/quests.md#data-model) |
| `TimeBlock` | [time blocks](../domain/time-blocks.md#data-model) |
| `Capture`, `CaptureItem`, `Note` | [capture](../domain/capture.md#data-model) |
| `GoogleAccount`, `CalendarSource`, `CalendarPush`, `CalendarPushEvent` | [calendars](../domain/calendars.md#data-model) |
| `Habit`, `HabitRule`, `HabitMark`, `HabitNote`, `HabitFreeze`, `HabitSupport` | [habits](../domain/habits.md#data-model) |
| `ScreenCategory`, `ScreenApp`, `ScreenBudget`, `ScreenDevice`, `ScreenSession` | [screen time](../domain/screen-time.md#data-model) |
| `SleepSession`, `SleepSessionStage` | [sleep](../domain/sleep.md#data-model) |
| `HealthDay`, `HealthWorkout`, `PhoneKey`, `PhoneDelivery` | [phone](../domain/phone.md#data-model) |
| `ClaudeChange` | [Claude](../domain/claude.md#data-model) |
| `Area`, `SubArea`, `AreaLink`, `Season`, `SeasonFocus` | [Prism](../domain/prism.md#data-model) |
| The journal's metric (journal rows) | [journal](../domain/journal.md#data-model) |
| `LibraryTopic`, `LibraryTitle`, `LibraryTitleTopic` | [library](../domain/library.md#data-model) |
| `SchemaVersion` | [migrations](migrations.md) |

## Overview

Integer primary keys are internal. Slugs are the human key and are what the API accepts: unique per entity type, lowercase, `[a-z0-9-]`. Quest entities (ambitions through time blocks) are the exception: they have no slug and use their integer id on the wire ([decision 0006](../decisions/0006-quest-model-replaces-goals-and-tasks.md)).

Quests are one explicit table per level with typed foreign keys (all `RESTRICT`, all indexed) and CHECK constraints instead of a generic tree, so there are no cycles and an invalid parent combination cannot be stored.

The database stores instants without a zone; they are UTC. `server/src/base/instant.rs` is the one place that reads, writes, and measures between them (`Instant`, `Day`), and `Store` (`base/store.rs`) finds a local day and its bounds.

Metrics are not grouped. Each carries an `origin` saying how it came to exist: `manual` (set up by hand in Settings → Metrics), `habit` (made for a habit before schema 15; habits no longer make metrics, and the conversion archives these), `screen` (the backing metric of a screen app), or `journal` ([trackers and entries](../domain/trackers-and-entries.md#data-model), [decision 0008](../decisions/0008-areas-removed-metrics-carry-an-origin.md)).

```mermaid
flowchart TD
  Metric[Metric: what is measured, with an origin] -->|has many| Entry[Entry: one observation]
  Habit[Habit: recurring commitment] -->|judged by| HabitRule[HabitRule: one version per change]
  Habit -->|answered by| HabitMark[HabitMark: your tick for a day]
  Habit -->|noted in| HabitNote[HabitNote: your note on a day]
  HabitFreeze[HabitFreeze: days that do not count] -.->|one habit or all| Habit
  ScreenCategory[ScreenCategory] -->|judgment| ScreenJudgment[useful waste or neutral]
  ScreenApp[ScreenApp] -->|classified as| ScreenCategory
  ScreenApp -->|backing| Metric
  ScreenApp -->|has many| ScreenSession[ScreenSession]
  ScreenSession -->|optional| ScreenDevice[ScreenDevice]
  ScreenBudget[ScreenBudget] -->|caps| ScreenJudgment
  ScreenBudget -->|or caps| ScreenCategory
  LibraryTopic[LibraryTopic]
  LibraryTitle[LibraryTitle]
  LibraryTopic -->|M2M tags| LibraryTitle
  SleepSession[SleepSession: one night] -->|has many| SleepSessionStage[SleepSessionStage: deep light rem awake]
```

Quest tables (no link to metrics; habits link in through `habit_support`, below):

```mermaid
erDiagram
  AMBITION ||--o{ GOAL : "optional parent"
  AMBITION ||--o{ TASK : "direct tasks"
  GOAL ||--o{ MILESTONE : contains
  GOAL ||--o{ TASK : "direct tasks"
  MILESTONE ||--o{ CHAPTER : contains
  MILESTONE ||--o{ TASK : "direct tasks"
  SIDE_QUEST ||--o{ CHAPTER : contains
  SIDE_QUEST ||--o{ TASK : "direct tasks"
  CHAPTER ||--o{ TASK : contains
  TASK ||--o{ TIME_BLOCK : "scheduled as"
```

A habit supports quest items at any level through `habit_support`, one row per link, each
pointing at exactly one item ([habits](../domain/habits.md#habitsupport)). No quest rule reads
it, so it never changes progress ([decision 0009](../decisions/0009-habits-support-quest-items-at-any-level.md)):

```mermaid
erDiagram
  HABIT ||--o{ HABIT_SUPPORT : supports
  HABIT_SUPPORT }o--o| AMBITION : "one of"
  HABIT_SUPPORT }o--o| GOAL : "one of"
  HABIT_SUPPORT }o--o| MILESTONE : "one of"
  HABIT_SUPPORT }o--o| SIDE_QUEST : "one of"
  HABIT_SUPPORT }o--o| CHAPTER : "one of"
  HABIT_SUPPORT }o--o| TASK : "one of"
```

Capture keeps what you typed or said and the items it proposed; a note hangs on at most one
item ([capture](../domain/capture.md#data-model)). Items name what they became by kind and id
(`result_kind`, `result_id`), not by foreign key, so filed items can be changed or deleted
freely:

```mermaid
erDiagram
  CAPTURE ||--o{ CAPTURE_ITEM : "split into"
  CAPTURE_ITEM ||--o| NOTE : "filed as"
  NOTE }o--o| AMBITION : "one of"
  NOTE }o--o| GOAL : "one of"
  NOTE }o--o| MILESTONE : "one of"
  NOTE }o--o| SIDE_QUEST : "one of"
  NOTE }o--o| CHAPTER : "one of"
  NOTE }o--o| TASK : "one of"
  NOTE }o--o| HABIT : "one of"
```

A challenge counts habits and running totals over a fixed window ([challenges](../domain/challenges.md#data-model)). Joined from the catalog it keeps the entry's key in `template`; its tiers are a JSON list of thresholds. A session total names at most one quest item (none counts every session), a metric total its metric:

```mermaid
erDiagram
  CHALLENGE ||--o{ CHALLENGE_HABIT : counts
  CHALLENGE_HABIT }o--|| HABIT : "a habit"
  CHALLENGE ||--o{ CHALLENGE_TOTAL : "adds up"
  CHALLENGE_TOTAL }o--o| METRIC : "metric sum"
  CHALLENGE_TOTAL }o--o| GOAL : "sessions under (or any one level)"
```

An area of life counts habits, goals, and readings through `area_link`, one row per thing and area;
`area_left_out` names those you said count nowhere;
a season gives each area a focus ([Prism](../domain/prism.md#data-model)):

```mermaid
erDiagram
  LIFE_AREA ||--o{ SUB_AREA : "split into"
  LIFE_AREA ||--o{ AREA_LINK : counts
  SUB_AREA |o--o{ AREA_LINK : groups
  AREA_LINK }o--o| HABIT : "one of (or a reading)"
  AREA_LINK }o--o| GOAL : "one of"
  SEASON ||--o{ SEASON_FOCUS : sets
  SEASON_FOCUS }o--|| LIFE_AREA : "for an area"
```
