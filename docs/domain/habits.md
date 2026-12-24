# Habits

## Purpose

Things you want to do (or stop doing) on a schedule. Each habit is either **ticked by you** or
**read from your data** (sleep, screen time, planned sessions). Day results, streaks, and
percentages are computed when a page loads, never stored. The full product brief is
[habits-brief.md](../plans/habits-brief.md); the working plan and the owner's decisions are in
[habits-plan.md](../plans/habits-plan.md).

## Concepts

- **Habit** — a name, a time of day, a first day, and a rule. It no longer points at a metric.
- **Rule** — how often (every day, specific days, N× a week, N× a month) and how it is checked
  (you tick it, or from your data: a source, a threshold, a value). A rule is stored as
  **versions**, each with a start date; every day is judged by the version in force that day.
- **Manual habit** — ticked by you. Anything a device or Atlas cannot measure (coffee, pushups)
  is manual (owner, 2026-11-14). A day without a tick is Not done.
- **Data habit** — read from a **source** in the registry (`src/atlas/domain/habit_sources.py`).
  An answer you set on a day ("Set by you") wins over the data.
- **Mark** — your answer for one day: `done` or `not_done`. On a manual habit only `done` is
  stored (a tick); on a data habit either is.
- **Freeze** — a date range in which one habit, or every habit, is not judged (holiday, illness).
  Replaces skips and pauses.
- **Archive / Restore / Delete** — archive hides a finished habit and keeps its history; restore
  brings it back; delete removes it with its history.
- **Flag** — your own note on a habit, set from its menu on the Habits page: **Priority** (working
  on it now; listed first), **Watch** (slipping; keep an eye on it), or **Steady** (running on its
  own). At most one at a time. A flag never changes how a day, a streak, or a target is judged.
- **Supports** — a habit can support quest items at any level: an ambition, goal, milestone, side
  quest, chapter, or task. The link is informational and never changes a quest's progress.

## Data model

Schema 16 ([migrations](../architecture/migrations.md)). Enum columns store member names.

### Habit

| Field         | Type            | Notes                                                        |
| ------------- | --------------- | ------------------------------------------------------------ |
| `id`          | int             | primary key                                                  |
| `slug`        | str             | unique; from the name unless given                           |
| `name`        | str             | written by a person                                          |
| `time_of_day` | enum            | `morning \| afternoon \| evening \| anytime`; groups lists   |
| `first_day`   | date            | local; no day before it can be answered                      |
| `archived_at` | datetime \| None | UTC; set by Archive, cleared by Restore                     |
| `flag`        | enum \| None    | `priority \| watch \| steady`; your own flag (schema 16), kept on archive |
| `created_at`  | datetime        | UTC                                                          |

Name and time of day are not versioned: a change shows everywhere at once.

### HabitRule

Table `habit_rule`: one row per rule version.

| Field        | Type             | Notes                                                                    |
| ------------ | ---------------- | ------------------------------------------------------------------------ |
| `id`         | int              | primary key                                                              |
| `habit_id`   | int              | FK to `Habit`, RESTRICT, indexed                                         |
| `starts_on`  | date             | local; unique per habit (`ux_habit_rule_habit_starts_on`)                |
| `frequency`  | enum             | `every_day \| specific_days \| times_a_week \| times_a_month`            |
| `weekdays`   | list[int] \| None | ISO weekdays (Mon=1 … Sun=7), sorted; only for `specific_days`; JSON, NULL when empty |
| `times`      | int \| None       | 1–7 a week, 1–31 a month; only for `times_a_*`                           |
| `check`      | enum             | `manual \| data`                                                         |
| `source`     | enum \| None      | a data habit's source (below)                                            |
| `source_ref` | str \| None       | the screen category or app slug, for sources that need one              |
| `threshold`  | enum \| None      | `at_least \| at_most \| before \| after`                                 |
| `value`      | float \| None     | minutes, or minutes after midnight for a time of day                    |
| `created_at` | datetime         | UTC                                                                      |

CHECK constraints: `ck_habit_rule_check_fields` (a manual rule has no `source`, `source_ref`,
`threshold`, or `value`; a data rule has `source`, `threshold`, and `value`) and
`ck_habit_rule_frequency_fields` (`weekdays` only for specific days, `times` only for N× a week
or a month).

### HabitMark

Table `habit_mark`: `id`, `habit_id` (FK, RESTRICT, indexed), `day` (local date), `result`
(`done \| not_done`), `created_at` (UTC). One per habit and day (`ux_habit_mark_habit_day`).

### HabitNote

Table `habit_note` (schema 21): `id`, `habit_id` (FK, RESTRICT, indexed), `day` (local date),
`text` (at most 500 characters, trimmed), `updated_at` (UTC). One per habit and day
(`ux_habit_note_habit_day`). A note is your own reflection on the day, written from the habit's
detail; it never changes how the day is judged.

### HabitFreeze

Table `habit_freeze`: `id`, `habit_id` (FK, RESTRICT, indexed; **NULL means every habit**),
`start_on` and `end_on` (local, inclusive; `ck_habit_freeze_end_after_start`), `reason`
(optional text), `created_at` (UTC). Overlapping freezes are allowed.

### HabitSupport

Table `habit_support` (schema 14): one row per quest item a habit supports
([decision 0009](../decisions/0009-habits-support-quest-items-at-any-level.md)). Each row points at
exactly one quest item through its own foreign key, so every link is a real reference.

| Field           | Type          | Notes                                                       |
| --------------- | ------------- | ----------------------------------------------------------- |
| `id`            | int           | primary key                                                 |
| `habit_id`      | int           | FK to `Habit`, RESTRICT, indexed                            |
| `ambition_id`   | int \| None   | FK to `Ambition`, RESTRICT, indexed                         |
| `goal_id`       | int \| None   | FK to `Goal`, RESTRICT, indexed                             |
| `milestone_id`  | int \| None   | FK to `Milestone`, RESTRICT, indexed                        |
| `side_quest_id` | int \| None   | FK to `SideQuest`, RESTRICT, indexed                        |
| `chapter_id`    | int \| None   | FK to `Chapter`, RESTRICT, indexed                          |
| `task_id`       | int \| None   | FK to `Task`, RESTRICT, indexed                             |
| `created_at`    | datetime      | UTC                                                         |

`ck_habit_support_one_item`: exactly one of the six item columns is set. A partial unique index
per column (`ux_habit_support_<column>` on `habit_id` and that column, where it is not null) makes
a habit support an item at most once.

## Rules and calculations

### Sources

`SOURCES` in `src/atlas/domain/habit_sources.py`, one entry per source. Each has a picker label,
the subject of its rule line, the fact store it reads (`feed`: sleep, sleep with its stages, screen, or sessions), its
measure (minutes, or a time of day), the thresholds it allows, and a default threshold and value.

| Source             | Rule line                              | Thresholds        | Default         |
| ------------------ | -------------------------------------- | ----------------- | --------------- |
| `wake_time`        | Wake time before 07:00                 | before, after     | before 07:00    |
| `bedtime`          | Bedtime before 23:00                   | before, after     | before 23:00    |
| `time_asleep`      | Time asleep at least 7h                | at least, at most | at least 7h     |
| `screen_bad_apps`  | Bad apps at most 1h 30m                | at least, at most | at most 1h 30m  |
| `screen_category`  | Screen time in Social at most 1h       | at least, at most | at most 1h      |
| `screen_app`       | Screen time in Instagram at most 30m   | at least, at most | at most 30m     |
| `screen_total`     | Screen time at most 3h                 | at least, at most | at most 3h      |
| `sessions_planned` | A session planned before 12:00         | before            | before 12:00    |

Bedtime is compared on an evening-to-morning scale that starts at 18:00
(`EVENING_SCALE_START`), so 00:40 is later than 23:30. `screen_category` and `screen_app` need
`source_ref`, an active category or app. Adding a source means a `HabitSource` member, an entry
here, and a branch in `HabitData.reading` (`src/atlas/services/habit_data.py`) that returns the
day's reading.

### Readings

With the [Rust engine](../architecture/native.md) built, `NativeHabitData` and `NativeHabitResults`
(`services/habit_results.py`) do the reading and judging described here, with the same answers. A
rule changes in Python first, then in `native/src/`, in one commit.

`HabitData` (`src/atlas/services/habit_data.py`) reads each feed once for a range of days and
answers one rule and day with a `Reading`: `value` (minutes, or a time of day in minutes after
midnight; None when nothing arrived), `complete` (the day's data is final), and `received` (some
data for the day arrived). It only reads; nothing in Atlas is written. A load names the feeds it
reads (`HabitData.load(start, end, feeds)`, all by default): `habit_results` reads only the feeds
its habits' data rules use, so a wake-time habit's page never reads screen time, and a shared load
is reused only when it holds those feeds for those days (`HabitData.covers`). Only `time_asleep` needs
a night's stages (`SourceFeed.SLEEP_STAGES`); wake time and bedtime come from the night alone, so
their habits never read a stage.

- **Sleep** (`wake_time`, `bedtime`, `time_asleep`): the night that ends on the day, the longest
  when there are several (`sleep_night_readings`, the night `sleep_week_math` picks on Stats →
  Sleep, measured by `night_readings` with the same arithmetic). Wake time and bedtime are the local
  times of its end and start; time asleep is the staged sleep (REM, light, deep), or the whole
  night without stages. A night that arrived is complete; no night is "No data received".
- **Screen time** (`screen_bad_apps`, `screen_category`, `screen_app`, `screen_total`): minutes on
  the day, all devices, split across midnight by the session's interval as on the screen
  dashboard. Bad apps are the apps whose category is judged Bad (`waste`). A day is **complete**
  only when there is at least one active (not archived) device and every one has a
  `complete_through` at or after the end of the day; a device that never reported holds every
  day back. Data is **received** when a session falls on the day or a device is complete past
  its start; then the value is the minutes so far (0 with no session).
- **Sessions planned**: the earliest moment a session on the day was created, in minutes after
  the day's local midnight (negative for one created the day before). Cancelled sessions do not
  count; done and "didn't happen" ones do. Atlas's own data is always complete.

### Validating a rule

`validate_rule` (in `services/habits.py`) refuses, with a 400:

- specific days with no day, or a day outside 1–7; days on any other frequency;
- `times` outside 1–7 (a week) or 1–31 (a month), or `times` on a daily frequency;
- a manual rule with any data field;
- a data rule without a source, with a threshold the source does not allow, a time outside
  00:00–23:59, minutes outside (0, 24h], a missing, unknown, or archived category or app, or a
  `source_ref` on a source that takes none.

A data rule without a threshold or value takes the source's default. Weekdays are deduplicated
and sorted.

### Rule versions

- **Create** stores one version starting on `first_day` (today when not given).
- **The version for a day** (`rule_on`) is the latest with `starts_on <= day`; a day before the
  first version uses the first.
- **Change from today** (`apply: from_today`, the default) adds a version starting on
  `max(today, first_day)`. A second change on the same day replaces that day's version. A rule
  equal to the one in force stores nothing.
- **Change to all days** (`apply: all_days`) replaces every version with one starting on
  `first_day`.
- Marks and freezes are never changed by a rule change. Each day is judged by the version in
  force that day, so "From today" leaves every past result as it was and "To all past days too"
  re-judges them ("Rule changes" in [habits-plan.md](../plans/habits-plan.md#rule-changes)).

### Answering a day

- `set_habit_day(slug, day, result)` refuses a future day and a day before `first_day`.
- On a manual habit (by the version in force that day), `done` stores a tick and `not_done`
  removes it: a day without a tick is Not done, so nothing is stored for it.
- On a data habit, either answer is stored and wins over the data.
- `clear_habit_day` removes the answer for a day (untick, or "Use data again"); nothing to remove
  is fine.

### Freezes, archive, restore, delete

- `add_freeze` covers one habit (`habit_slug`) or every habit (none); one day when no end is
  given, today when neither date is. The end may not be before the start.
- `list_freezes` is newest first; for a habit, its own freezes and those for every habit.
- **Archive** sets `archived_at`; archiving twice is a 400. **Restore** clears it and freezes the
  days it was archived: a freeze from the archived local date (not before `first_day`) to
  yesterday, reason "Archived" (`ARCHIVED_REASON`), so a restored habit does not come back with
  broken streaks. Restoring on the day it was archived adds none.
- **Delete** removes the habit's rule versions, marks, own freezes, quest links, and its place in
  [challenges](challenges.md) (the challenges stay). Freezes for every habit stay.
- **Challenges** count habits over a fixed window and ignore their freezes; the habits made for a
  challenge are archived when it ends ([challenges](challenges.md#rules-and-calculations)). The
  Habits views settle ended challenges before they load.

### Day results, streaks, and Habits kept

Pure functions in `src/atlas/domain/habits.py` over `HabitFacts` (first day, rule versions, marks,
freezes for the habit or all habits, one reading per data day) and a `Clock`. Everything is
computed on read; nothing derived is stored.

**Today.** The *As of* date is today. On the real today the clock is the current local minute; a
past date is judged as if it had just ended (the whole day has passed), with the data stored now
(`habit_clock` in `src/atlas/services/habit_views.py`). Yesterday is the day before it.

**Day result** (`day_result`), in this order:

1. **Not scheduled** before the first day, or on a day the rule does not ask for (a Specific days
   habit off its days). A weekly or monthly habit asks for every day of its period.
2. **Frozen** (reason `frozen`) inside a freeze for the habit or for all habits. A freeze wins
   over a mark; the mark stays stored.
3. **Upcoming** after today.
4. **Your mark**: Done or Not done. On a data habit it carries the reason `set_by_you` and wins
   over the data both ways.
5. **Manual**: Open today until ticked; Not done on a past day.
6. **Data** (`_judge`): Done only when the data arrived, is complete, and passes the threshold;
   missing data never counts as success. Since a day's minutes only grow, an "at least" already
   met is Done and an "at most" already passed is Not done (`over_limit`) before the day is
   complete. Otherwise:
   - today: In progress with the minutes so far for screen time ("On track · 40m of 1h 30m",
     "20 of 30m"); Open for sleep (nothing is shown until the night arrives);
   - yesterday: Waiting (`waiting_for_data`); it never breaks a streak;
   - earlier: Not done, `data_incomplete` when some data arrived, else `no_data`. Data that
     arrives later re-judges the day on the next load.
   - Sessions planned: Done once a session on the day was created before the cut-off (value: when
     it was planned); Open today until the cut-off; Not done after it.
7. A past day of a **weekly or monthly** habit that is not Done is **Blank**, never a cross; its
   reason stays. The period's figure carries the judgment (owner, 2026-11-14).

Thresholds (`passes`): at least `value >= limit`, at most `value <= limit`, before `value < limit`,
after `value > limit`. Bedtime compares both on the evening scale (minutes after 18:00).

**Periods** (`periods`). Every day and Specific days are judged per day, N× a week per Monday–
Sunday week, N× a month per calendar month. Consecutive rule versions with the same kind of period
share their periods, and a weekly or monthly period takes N from the version in force on its last
day: "3× → 4× a week from today" makes the week containing today a 4× week. Where the kind
changes (every day → 3× a week), periods are clipped at the change, so the first period of the new
rule is partial. A period always runs to its natural end; days after today are upcoming.

- **Target**: 1 for a day (0 when frozen). For a week or month, `ceil(N × open days ÷ days in the
  period)`, where open days are the period's days under this kind of rule that are not frozen; days
  before the habit's first day or before the change are not open. A period with no open day is
  **Frozen** and left out entirely.
- **State**: Upcoming (starts after today); Frozen; **Kept** once Done days reach the target;
  **Running** while it contains today; **Waiting** when finished, not kept, and a day in it is
  waiting; otherwise **Missed**.

**Streaks.** `current_streak`: kept periods back from the most recent, skipping Frozen, Waiting,
and Running periods, stopping at the first Missed; the running period adds 1 once kept and never
breaks it. `best_streak`: the longest run of kept periods, Missed resets it. The unit is the
period of the rule in force today ("12 days", "3 weeks", "2 months").

**Recent periods only.** `periods(facts, last, clock, since)` leaves out the periods that end before
`since`; each period depends only on its own days, so the rest are exactly those of the full list
(the first one kept starts on its week's Monday or month's first day, or on its rule stretch's
first day inside it). Habits kept (`habits_kept`, `habits_kept_by_habit`: This week, Home, the
Week and Month views' "before" figure) and challenges read only from the period holding their first
day, with marks and readings from that period's start (`_reach`). The Day tab reads the last 8
weeks (`STREAK_WEEKS`); a habit whose streak has no Missed period in them is worked out again from
its first day (`HabitResults.streak_settled`, `_settle_streaks`), so streaks stay exact. The Week
and Month views and the habit page still read from the first day, for the best streak.

**Kept, last 4 weeks** (`kept_last_4_weeks`): kept ÷ judged periods among those that ended in the
28 days before today; Frozen, Running, and Waiting periods are not judged. None when nothing was
judged.

**Habits kept** (`kept_counts`, `habits_kept`): across active habits, the sum of min(Done,
target) over the sum of targets for the days shown. A daily habit counts each finished day as a
target of 1 and today once it is Done (so the morning does not drag the figure down); frozen,
waiting, and upcoming days are left out. A weekly or monthly habit counts the whole target of each
period that overlaps the days, with its Done days up to the last day shown. The last day shown is
judged as "today", so last week's same days compare like for like. Home's This week so far, Stats →
This week (with each habit's part, `done` / `target`, adding up to the whole), and the Habits
page (all habits, each habit's part, and each of the last 8 weeks) use the same function.

**Day count** ("3 of 6 done"): the habits whose day is neither Not scheduled, Frozen, nor
Upcoming, and how many of them are Done.

### Target and pace

`period_target` (pure, `src/atlas/domain/habits.py`): one habit's target for the days of the
Habits page, a Monday–Sunday week or a calendar month, from its periods with a target above 0
(frozen periods are left out). A day or a week counts when it **ends** within the days, so a week
across two months belongs to the month it ends in (shown in both, counted in one); a month counts
when it overlaps them.

- **Target**: a daily habit's scheduled, unfrozen days (1 each); a weekly habit's weeks' targets;
  a monthly habit's month target (`period` says which: `day`, `week`, `month`).
- **Done**: Done days, up to each period's target.
- **Extra**: Done days past each period's target (doing a 5× a week habit 6 times gives 1). It never
  raises Done or Habits kept; Home shows it as a second gold ring.
- **Expected** (a steady pace by now): each past day of a daily habit expects its 1; a week or
  month expects `floor(target × gone ÷ open)`, gone being its open days before today and open its
  unfrozen days. A day still waiting for data expects nothing yet.
- **Left**: Done days still possible, from days that are open, in progress, waiting, or upcoming,
  up to each period's remaining target.
- **Pace**: **Kept** once done reaches the target; **Missed** when no day is left (`left` 0);
  **On track** when done is at least expected; otherwise **Behind**. A daily habit with one missed
  day is Behind, not Missed, until the week or month is over.
- None when the days ask nothing of the habit (not scheduled, before its first day, or frozen
  throughout).

### Converting a schema 14 habit

`convert_legacy_habit` (`src/atlas/domain/habit_migration.py`, pure) is shared by the schema 15
migration and by importing an export written before schema 15:

- A **daily** habit on a screen app's minutes, at least or at most (not quit), becomes a data
  habit on `screen_app` with the same threshold and value, and keeps no marks.
- Every other habit becomes **manual**. Daily habits keep their days (`specific_days` or
  `every_day`; a quit habit is every day). Weekly or monthly "at least N" becomes N× a week or a
  month (rounded up, 1–7 or 1–31). Weekly or monthly "at most" or "exactly" becomes every day.
- Its past becomes one **Done mark** per scheduled day, outside breaks, up to today (or its end
  date) that the old rule met: a check habit, a day with a yes; quit, a day without a slip (not
  today); a daily amount, a day that met the target (an "at most" day with nothing logged is Done,
  not today); weekly or monthly "at least", a day with anything logged; weekly or monthly "at
  most" or "exactly", a day on which the period's running total was still within the target (not
  today).
- Skips and pauses become freezes for that habit, with the note as the reason. A habit whose end
  date has passed is archived. The metric it read is archived (entries stay) unless it backs a
  screen app.

### Quest links

`src/atlas/services/habit_supports.py`. A link says "this habit supports that quest item". It is
informational: no quest rule reads `habit_support` (`QuestIndex` never loads it), so progress,
completion and eligibility, weights and weight shares, chapter state, and Next action are the same
with or without links.

- **Any level.** The item is an ambition, goal, milestone, side quest, chapter, or task (`kind` +
  `id`, the same `QuestKind` values as the quest API). A habit may support several items, at
  several levels, and an item may be supported by several habits.
- **Adding** (`add_habit_support`) refuses an unknown habit or item (404), an archived habit or an
  archived item (400: "restore it first"), and a link that already exists (409). Completed items
  can be linked.
- **Removing** (`remove_habit_support`) deletes one link (404 if there is none). An archived habit
  keeps its links and can still remove them.
- **From the habit** (`list_habit_supports`): every item it supports, ambitions first, then goals,
  milestones, side quests, chapters, and tasks, each by title, with the item's `path` (its
  ancestors from the root, as on tasks) and `archived`.
- **From the item** (`habits_supporting`): the habits linked to the item itself (`direct: true`)
  and to every item under it, at any depth (`direct: false`), each with its `check` (manual or
  data, by today's rule). One row per link, each naming the item it is on (`linked_to`), direct
  links first, then by habit name.
- **Deleting** a habit deletes its links; deleting a quest item (only possible while it is empty,
  or an Inbox task) deletes the links to it. **Promoting** an Inbox task moves its links to the
  item it becomes. Archiving either side keeps the links.

## API

Conventions shared by every endpoint (slugs, errors): [api-conventions](../architecture/api-conventions.md).
A rule is `{frequency, check, weekdays, times, source, source_ref, threshold, value}`; the
response adds `starts_on` and `source_ref_name` (the category's or app's name).

| Method   | Path                     | Purpose                                       | Status      |
| -------- | ------------------------ | --------------------------------------------- | ----------- |
| `GET`    | `/habits`                | List habits by name, each with today's rule (`include_archived`, default true) | implemented |
| `POST`   | `/habits`                | Create (`name`, `rule`, optional `slug`, `time_of_day`, `first_day`); 400 when the rule does not fit | implemented |
| `GET`    | `/habits/{slug}`         | One habit with today's rule                   | implemented |
| `PATCH`  | `/habits/{slug}`         | Rename, move to another time of day, or change the rule (`rule`, `apply`: `from_today` or `all_days`) | implemented |
| `DELETE` | `/habits/{slug}`         | Delete a habit with its rule versions, marks, own freezes, and quest links | implemented |
| `POST`   | `/habits/{slug}/archive` | Archive (400 if already archived)             | implemented |
| `POST`   | `/habits/{slug}/restore` | Restore, freezing the archived days (400 if not archived) | implemented |
| `PUT`    | `/habits/{slug}/days/{day}` | Answer a day (`{result: done \| not_done}`); returns `{day, result}`, `result` null when nothing is stored | implemented |
| `DELETE` | `/habits/{slug}/days/{day}` | Remove the day's answer (untick, or Use data again) | implemented |
| `PUT`    | `/habits/{slug}/days/{day}/note` | Write the day's note (`{text}`); returns `{day, text, updated_at}`, or null when blank text removed it; 400 for a day after today, before the first day, or text over 500 characters | implemented |
| `DELETE` | `/habits/{slug}/days/{day}/note` | Remove the day's note (nothing to remove is fine) | implemented |
| `PUT`    | `/habits/{slug}/flag`    | Flag the habit (`{flag: priority \| watch \| steady}`); returns the habit; 422 for another flag, 404 unknown | implemented |
| `DELETE` | `/habits/{slug}/flag`    | Clear the flag; returns the habit             | implemented |
| `GET`    | `/freezes`               | Freezes newest first; `habit` narrows to its own and every-habit ones | implemented |
| `POST`   | `/freezes`               | Freeze one habit (`habit`) or every habit, `start_on`, `end_on`, `reason` | implemented |
| `DELETE` | `/freezes/{freeze_id}`   | Remove a freeze (404 if there is none)        | implemented |
| `GET`    | `/habits/{slug}/supports` | The quest items the habit supports: `kind`, `id`, `title`, `path` (`[{kind, id, title}]`), `archived`, `created_at` | implemented |
| `POST`   | `/habits/{slug}/supports` | Link the habit to a quest item (`{kind, id}`; `kind` is `ambition`, `goal`, `milestone`, `side_quest`, `chapter`, or `task`); 201 with the item; 400 archived, 404 unknown, 409 already linked | implemented |
| `DELETE` | `/habits/{slug}/supports/{kind}/{item_id}` | Remove one link (404 if there is none) | implemented |
| `GET`    | `/views/habits/day`      | Home's Habits card for `as_of` (default today): `day`, `done` / `total`, `week` (Monday–Sunday `{day, done, total}`), and `rows` for the scheduled active habits, Morning first, each `{habit, result, streak, progress}` | implemented |
| `GET`    | `/views/habits/week`     | The Habits page's Week view for `as_of`'s Monday–Sunday: `span` `week`, `start`, `end`, `rows` (`habit`, every day's result in `days`, `streak`, `progress`, `target` `{period, done, target, extra, expected, left, pace}` or null, `best_streak`, `kept`, `kept_previous`, `kept_last_4_weeks`, and `trend`, the habit's part of Habits kept for each of the last 8 weeks), `kept` (the first day to `as_of`), `kept_previous` (the same days a week earlier), `kept_last_4_weeks` (summed across habits), `days` (`{day, done, total}`), and `trend` (oldest first, `{start, end, done, target, share}`); figures are `{done, target, share}` | implemented |
| `GET`    | `/views/habits/month`    | The Month view for `as_of`'s calendar month, the same shape with `span` `month`: every day of the month, month targets, `kept_previous` the same days of the month before (its last day when that month is shorter), and `trend` the last 6 months | implemented |
| `GET`    | `/views/habit/{slug}`    | One habit's page for `as_of`: `current_streak`, `best_streak`, `kept_last_4_weeks`, `history` (periods of the last 12 weeks: `period`, `start`, `end`, `target`, `done`, `state`), `recent` (14 days, newest first; `days` asks for 1 to 91, as the matrix's detail does for 13 weeks), `freezes`, `notes` (`{day, text, updated_at}` within `recent`, oldest first); 400 for `days` out of range, 404 for an unknown habit | implemented |

A day `result` is `{day, status, reason, value}`: `status` is `not_scheduled`, `upcoming`,
`frozen`, `done`, `not_done`, `open`, `in_progress`, `waiting`, or `blank`; `reason` is
`no_data`, `data_incomplete`, `waiting_for_data`, `over_limit`, `set_by_you`, `frozen`, or null
(the screens word it); `value` is the data habit's reading. `streak` is `{count, period}`;
`progress` is `{period, done, target}` for a weekly or monthly habit, else null. One habit's view
is `/views/habit/{slug}`, singular like the page `/habit/:slug`, so a habit called "day" or "week"
stays reachable.

Removed in schema 15: `/habits/{slug}/status`, `/detail`, `/checkins`, `/checkins/last`,
`/breaks`, `/unarchive`, `GET /views/habits`, and `GET /views/habits/grid`.

Service functions (in `src/atlas/services/`, each taking an explicit `Session` first; see [overview](../architecture/overview.md#services)):

| Function | Role |
| -------- | ---- |
| `create_habit` / `list_habits` / `get_habit` / `update_habit` / `archive_habit` / `restore_habit` / `delete_habit` | Habits (`services/habits.py`). `create_habit(name, rule, slug, time_of_day, first_day)`; `update_habit(slug, name, time_of_day, rule, apply, today)`. |
| `habit_rules` / `rule_on` / `habit_view` / `validate_rule` / `rule_input` | Rule versions oldest first, the version for a day, a habit with today's rule and its category or app name, the rule check with source defaults, a stored version as a `RuleInput`. |
| `set_habit_day` / `clear_habit_day` / `habit_marks` | Answers for a day. |
| `set_habit_note` / `habit_notes` | A day's note (blank text removes it; `NOTE_MAX_LENGTH` 500) and a habit's notes in a range. |
| `set_habit_flag` | Flag a habit, or clear the flag with `None`. |
| `add_freeze` / `list_freezes` / `delete_freeze` / `freeze_habit_slug` | Freezes. |
| `habits_day` / `habits_week` / `habit_detail` / `habits_kept` | The views and Habits kept (`services/habit_views.py`), each taking `as_of` and `now`; `habit_results` builds each habit's facts and periods, reading every feed once through `HabitData` (`services/habit_data.py`). `load_habit_data(last, since)` reads the feeds once for every active data habit (from `since`'s period when given, as This week does); `habit_results`, `habits_kept`, and `habits_kept_by_habit` take it as `data` and use it whenever it covers the days they judge (`HabitData.covers`), so the Week and Month views and This week read the feeds once per answer, not once per figure. Screen time reaches habits as `screen_minutes` (minutes by day per app, category, and judgment) and sleep as plain rows, never ORM objects. |
| `list_habit_supports` / `add_habit_support` / `remove_habit_support` / `habits_supporting` | Quest links (`src/atlas/services/habit_supports.py`), see [Quest links](#quest-links). |

## Screens

Habits is one page, `/habits` ([decision 0013](../decisions/0013-habits-one-page-week-calendar.md));
the app header's tabs (the `habits` section: Habits | Challenges) lead to Habits → Challenges,
`/habits/challenges` ([challenges](challenges.md#screens));
each habit has its own page, `/habit/:slug`. Both follow the shell's *As of* date (`?on=`). The
writes behind a day (ticking and the row menu) are shared (`useDayActions`, `DayMenu` in
`web/src/components/habits/`): each writes through the API, then the screen reloads; a failed
write shows its error above the calendar and leaves the screen as it was. Ticking a day Done
shows Done at once (`shown`), and the streak, progress, and counts follow when the server
answers. Unticking shows at once too: Open today, and on an earlier day Not done, or Blank for a
habit counted by the week or month. Both are known before the server judges the day. Several days ticked quickly each keep showing
what you did until the last one is saved; one that fails goes back alone. The menu's
actions dim the day until the server answers.

**Habits** (`/habits`, `web/src/pages/habits/HabitsPage.tsx`), on `GET /views/habits/week` for
the Monday–Sunday week holding the *As of* date, or `GET /views/habits/month` for its month,
plus `GET /freezes` and `GET /habits` (for the archived ones). The page sits over the background chosen for Home (`ChosenBackdrop`), its parts
liquid glass panels, like Home ([design system](../product/design-system.md#liquid-glass)).

- **Matrix** (`web/src/components/habits/matrix/HabitMatrix.tsx`), the main element, a Liquid
  glass panel like every other card. "Weekly calendar" with the
  week under it ("21–27 Dec 2026", `dateRangeLabel`); on the right the **Week /
  Month** switch (`Segmented`), and ‹ **This
  week** › (`weekSteps`: the other week's Sunday, so it is judged whole; none past today's week;
  This week clears `?on=` and is dimmed while the week holding today is shown). Month is kept in
  the address (`?view=month`, `HABIT_SPAN_PARAM`). Changing the span or the period glides the new
  matrix in from the side it comes from (24px, a light blur), the old one out the other way.
  The header names each day ("Mon / 21"). A glass column, edged in warm peach, runs over the As of
  day from its header to the last row (broken around an open detail); it catches the light where
  the pointer is.
- **Rows**: one row per habit (`hm-row`, radius 18px, about 54px tall, no blur of its own), in the view's order with Priority
  habits first (`priorityFirst`). Left: the time-of-day icon (sunrise, sun, moon, repeat), with
  the flag badge (star, eye, leaf) on a flagged habit and the row washed in its flag's colour; the
  name; and a glowing streak pill ("🔥 14d", `shortStreak`; its place kept when there is none).
  Centre: a recessed track holding a pill per day. Right: the **target ring**
  (`TargetRing.tsx`), measured against the habit's own target: one piece for
  each day the target asks for (three for a habit you do three times a week, `ringPieces`), filled as
  you do them, with "1/3" in the middle, and a check once the target is met; one unbroken ring when the
  target is large. The pace sentence (`paceSentence`) is its label. A highlight follows the
  pointer along the row's rim.
- **Day pills** (`DayNode.tsx`, `NODE_LOOK` in `web/src/lib/habitMatrix.ts`): Done is a lit
  peach-amber glass pill with a dark check and a warm glow, and Done days side by side are joined
  by a glowing link. A day you can still answer (Open) is a dark recessed well with a faint peach
  edge; a day still to come is the same well; both brighten when the row is hovered. Missed (Not
  done, Blank) is a fainter, low-contrast well, empty. In progress and Waiting are wells
  with a peach edge; Frozen is icy blue with a snowflake; Not scheduled is a short dash. Each pill
  is labelled "Run, Tue 10 Nov: Done" (with the reason, `reasonLine`). Pressing a pill sinks it
  (scale 0.88, deeper inner shadow) and it rebounds on a spring (stiffness 420, damping 24, mass
  0.8, `SPRING_PRESS` in `web/src/lib/motion.ts`); turning Done sends a soft peach ripple out from
  it. What a tap does (`cellAction`): on a habit you tick, a day up to today that is not frozen
  toggles Done; any other judged day opens that day's row menu (`rowActions`); Not scheduled and
  later days do nothing. Right-click (long press) on a pill opens the same day actions
  (`DayContextMenu`), so Not done and Freeze this day are reachable on a habit you tick.
- **Drag to paint**: press a day you tick and drag along its row to tick every day you cross
  (starting on a Done day clears instead, `paintModeFor`); a fast drag fills the days it skipped,
  each popping 35ms after the one before (`stepsBetween`, `PAINT_STAGGER_MS`). Days show painted at
  once (`previewPaint` in `useDayActions`) and the stroke is saved together when you let go, then
  the page reloads once (`commitPaint`). With a mouse the first day paints on press; a touch waits
  for a drag or a lift, so a long press still opens the menu, and a vertical swipe still scrolls.
- **Milestone burst**: when a change meets a row's target, a warm halo blooms around its ring and
  a glass shimmer sweeps once across the row (`reachedTarget`).
- **Detail** (`HabitDetailPane.tsx`): click a habit's name, or the row's blank space, to open its
  detail right under the row (height and opacity spring open, the other rows dim to 65%); on a
  phone it is a Liquid Glass bottom sheet (`BottomSheet.tsx`) that a swipe down from its handle,
  a tap outside, or Esc closes. The open habit is in the address (`?habit=slug`,
  `HABIT_FILTER_PARAM`) and the stats narrow to it; an unknown or archived habit there is
  ignored. It loads `GET /views/habit/{slug}?days=91` and shows:
  - a header: the name, a tag with its time of day and how often ("Morning · Every day"), the
    current streak ("14d now") and best ("21d best"), and **Edit** (the Edit sheet), **Archive**,
    and **Close**;
  - **Last 13 weeks**: a heatmap of rounded tiles, Monday at the top of each week (`heatmapWeeks`):
    Done peach, In progress half peach, Missed a lighter well, Open edged, Frozen blue; hovering or
    focusing a tile shows "Sat 19 Dec · Done · “Felt slow”" above it, and a dot marks a day with
    a note. Picking a tile picks the day for the note;
  - **Note · Mon 21 Dec**: a frosted field for a short reflection on the picked day (today at
    first), saved 0.7s after you stop typing and when you leave it (`PUT
    /habits/{slug}/days/{day}/note`), with a "✓ Saved" pulse; at most 500 characters;
  - **Target**: "4/5 this week" and Kept, last 4 weeks, over a segmented bar, one segment per Done
    day the target asks for, filled in turn, with a tick where a steady pace would be by now. A
    habit you tick that is "× a week" or "× a month" has a − / + stepper that changes the count
    from today (`PATCH /habits/{slug}`, `apply` `from_today`; 1–7 a week, 1–31 a month);
  - **Last 8 weeks** (**Last 6 months** in the Month view): a smooth peach area of the habit's
    Habits kept (the row's `trend`; a period with nothing judged carries the one before);
  - **Start 25m focus**: opens Focus → Timer with a 25-minute focus block on this habit, already
    running ([focus](focus.md#screens)).
- **Habit menu** (`HabitMenu.tsx`, on the glass `ContextMenu` in
  `web/src/components/ui/context-menu.tsx`): right-click a habit's name; on a phone, long-press
  it; the Menu key or Shift+F10 also opens it. At the top, the habit's icon, name, how often, and
  streak. **Flag**: Priority, Watch, Steady, each with its meaning, the current one ticked, and No
  flag once one is set (`PUT` / `DELETE /habits/{slug}/flag`; the page shows the change at once
  and puts back the stored flag if the save fails). Then the *As of* day ("Today", or "Sat 5 Dec"),
  with that day's row menu without Open habit, when the day is due. Then **Show only this
  habit** (opens its detail; **Show all habits** closes it), **Open habit**, and **Archive**
  (`POST /habits/{slug}/archive`; an open detail on it closes).
- **Keyboard**: one pill (or name) is in the tab order at a time; the arrow keys move between
  days and rows (Left from the first day reaches the name, Home and End jump), Space or Enter
  ticks a day, Enter on a name opens its detail, and Esc closes it and returns to the name.
- **Reduced motion**: with `prefers-reduced-motion`, springs, the glide, ripples, the halo,
  and the shimmer give way to 150ms opacity fades (`FADE`).
- **Month**: "Monthly calendar" with "December 2026", ‹ **This month** › (`monthSteps`). Every
  day of the month is a small rounded square in one row per habit, without checks or links; the
  header is a weekday letter over the date; the streak pill is left to the detail. On a phone the
  month's pills scroll sideways in each row.
- **Phone**: each row is the icon, name, streak, and a smaller ring on one line, the week's pills
  in their track under it.
- A legend under the matrix names Done, To do, Missed, Coming up, and Frozen. **New habit** is
  in the page header; **Archived** habits are listed under everything, each a link to its page.
- **Completion stats** (`HabitStats.tsx`, `habitsStats`), under the matrix, "This week · All
  habits" or "This month · Run" (one line; a long habit name is cut with "…"):
  - **Kept this week** / **this month**: Habits kept, the first day to the As of day (`kept`), with
    the change from the same days of the week or month before in points ("↑ +6 pts vs last
    week").
  - **Check-ins**: the week targets' Done days over their targets ("44 / 64"), and how many are
    still possible.
  - All habits: **On track**, the habits kept or on pace out of those with a target. One habit:
    **Pace**, in words, with how many Done days a steady pace expects by now.
  - All habits: **Longest streak**, the highest current streak and whose. One habit: **Current
    streak** with its best.
  - **Kept, last 4 weeks**: kept ÷ judged periods, summed across habits or the habit's own.
  - **Each day**: a column per day of the share of scheduled habits done (the view's `days`); for
    one habit, a column in its bar's colour. The As of day is in the accent. In the Month view the
    chart takes most of the width, its columns packed and tinted by week, with the date under
    each Monday.
  - **Last 8 weeks** / **Last 6 months**: Habits kept each week or month (the view's `trend`, or
    the row's), the current one last and in the accent.
- After each change the page reloads, so bars, targets, and stats follow. Saving a habit fires
  the `atlas:habits-changed` window event (`notifyHabitsChanged`) and the page reloads on it, so
  a new habit shows at once.
- **Empty**: with no active habit, "No habits yet" / "Habits you add show here, day by day." with
  a New habit button.

**Day rows** (`HabitDayList.tsx` and `HabitDayRow.tsx`, brief §7): the As of day's scheduled
habits, on `GET /views/habits/day`. Home's Habits card shows them only when its week could not
load; otherwise it shows up to six habits as tiles ([home](home.md)).

- **Groups**: Morning, Afternoon, Evening, Any time, empty ones hidden; when no habit shown has
  a time of day, one list without headings (`dayGroups`). Only habits scheduled that day are
  listed (the view leaves out Not scheduled ones). The groups and rows are `HabitDayList.tsx`,
  which Home's Habits block uses too, so both list the same habits the same way.
- **Rows** (`web/src/components/habits/HabitDayRow.tsx`): the status icon, the name, the reason
  line under it, and on the right "2 of 4 this week" / "1 of 2 this month" for a weekly or monthly
  habit (`progressLabel`), then the accent flame and the streak, "12 days", "1 week", "2 months"
  (`streakLabel`; nothing for no streak), then "…". On a phone the period figure and the streak
  stack, so the name keeps its room.
- **Status icons** (`StatusIcon.tsx`, brief §13): Done a filled check in `done`, your colour; Not
  done a quiet grey cross (never red); In progress an accent ring filled to the share of the
  rule's value (`progressShare`); Waiting a grey clock; Frozen a grey snowflake; Open an empty
  circle; Blank a faint dashed circle.
- **Reason line** (`reasonLine`): the reason in words — No data received, Data incomplete,
  Waiting for data, Over the limit, Set by you, Frozen. With no reason, a data habit shows its
  reading: today's screen time "On track · 40m of 1h 30m" (at most) or "20 of 30m" (at least)
  while In progress; on a judged day "06:48 · from sleep" (wake time, bedtime), "7h 20m · from
  sleep" (time asleep), "40m · from screen time", or "Session planned at 08:10" ("…the day before
  at 23:10" for one planned the evening before). A habit you tick has no line unless frozen.
- **Ticking**: on a habit you tick, the icon toggles Done: a Done day's mark is removed
  (`DELETE /habits/{slug}/days/{day}`, so today is Open again and a past day Not done); any other
  day gets Done (`PUT …/days/{day}`). On a data habit, or on a frozen day, the icon opens the row
  menu instead. Tapping the rest of the row also opens it.
- **Row menu** (`rowActions`), only what applies: Mark done (unless Done) · Mark not done (unless
  Not done) · Use data again (only when Set by you; removes your mark) · Freeze this day (a
  one-day freeze for this habit, `POST /freezes`) · Open habit (`/habit/:slug`). A frozen day takes no answer, since a freeze
  wins over a mark: its menu is Unfreeze, when the freeze is this habit's own one-day freeze
  (`ownDayFreeze`, `DELETE /freezes/{id}`), and Open habit. A longer freeze, or one for every
  habit, is not undone from a row.
- After each change Home reloads, so the count, streaks, and progress follow.
**Habit page** (`/habit/:slug`, `web/src/pages/habits/HabitPage.tsx`, brief §8), on
`GET /views/habit/{slug}`. Reached from a name on the Habits page's calendar or list, or Open
habit in a row menu; the "Habits" link above goes back to the Habits page.

- **Header**: the name is in the app header; the page opens with one line from `ruleSummary`:
  "Every day · From your data: wake time before 07:00 · Morning".
- **Detail**: the same `HabitDetailPane` its row opens on the Habits page, without Close: streaks, the
  last 13 weeks, the day note, the target, and the trend. An archived habit has no target, trend,
  or Start 25m focus, and carries an "Archived" badge.
- **Recent days**: the last 14 days, newest first (from the habit's first day), each with its
  status icon, "Sat 14 Nov", and a line (`dayLine`): "Done · 06:48 · from sleep", "Not done · No
  data received", "Frozen", or for a Blank day its reason or "No tick". Each row opens the day's
  row menu without Open habit; an archived habit's rows do not.
- **Freezes**: Upcoming (ending today or later, soonest first) and Past (latest first), each
  "13–15 Nov 2026 · Holiday" (`dateRangeLabel`), "All habits" under one for every habit, and a
  remove button (`DELETE /freezes/{id}`; a freeze for every habit is removed for all of them).
  Without any: "No freezes. Freeze a day from its row menu to keep the streak through it."
- **Actions**: Edit (the habit sheet, filled in) and Freeze… (the Freeze sheet, both dates the
  As of day), then Archive (`POST /habits/{slug}/archive`; the habit leaves the Habits page's
  list and calendar, Home, and Habits kept, and shows under Archived) or, when archived, Restore
  (`POST …/restore`, which freezes the archived days), and Delete, which asks first: "Delete
  Run? Its history goes with it: every day's result, its rule changes, and its freezes. To keep
  the history, archive it instead." Deleting goes to the Habits page. An archived habit shows no
  Edit or Freeze…: restore it first.
- An unknown address: "There is no habit at this address."

**Habit sheet** (`web/src/components/habits/HabitSheet.tsx`, logic in `web/src/lib/habitForm.ts`,
brief §9): one dialog, "New habit" or "Edit habit", with four questions.

1. **What do you want to do?** — the name.
2. **How often?** — Every day · Specific days (seven day circles, Monday first, weekdays to start)
   · Times a week (a − / + stepper, 1–7, 3 to start). **More options** reveals Times a month
   (1–31, 2 to start); it is open already when the habit is monthly.
3. **How is it checked?** — You tick it · From your data. From your data shows a Source select,
   then the rule as one line: the subject ("Wake time", "Bad apps", "Screen time in"), a
   category or app select when the source needs one ("Pick a category" / "Pick an app"; the
   sheet's hint says when you have none yet), the threshold (a select between at least / at most
   or before / after; plain "before" for Sessions planned), and the value — a time for wake time,
   bedtime, and a session planned, hours and minutes for time asleep and screen time. The source
   list, its subjects, thresholds, and starting values mirror the API's registry
   (`habit_sources.py`): wake time before 07:00, bedtime before 23:00, time asleep at least 7h,
   Bad apps at most 1h 30m, a category at most 1h, an app at most 30m, total at most 3h, a session
   planned before 12:00. Picking a source starts again from its values.
4. **When?** — Morning · Afternoon · Evening · Any time (Any time to start).

What stops saving shows under its field: "Give the habit a name.", "Pick at least one day.",
"Pick a category." / "Pick an app.", "Enter a time between 1 minute and 24 hours.", "Enter a time
of day." A name already in use (409) reads "You already have a habit with this name."; other
refusals show the API's message as a sentence. The button is **Create habit** (`POST /habits`)
or **Save** on Edit.

Edit (`PATCH /habits/{slug}`) starts from the rule in force today (`fieldsFromHabit`). Name and
time of day are not versioned, so changing only those just saves. When the schedule or the check
differs from today's rule (`ruleChanged`), **Apply this change** appears: **From today** (the
default; "Days before today keep the rule they had.") or **To all past days too** ("Every past day is
judged again by the new rule."), sent as `apply`.

**Freeze sheet** (`web/src/components/habits/FreezeSheet.tsx`, brief §9): "Freeze Run", or
"Freeze all habits" while the switch is on, with "A frozen day is neither done nor not done, and
doesn’t break a streak." **From** and **To** dates (both the As of day to start), an optional
**Reason** ("Holiday"), the switch **Freeze all habits**, and **Freeze** (`POST /freezes`, for
this habit or, with the switch, every habit). "Pick both dates." and "To can’t be before From."
stop it. The freeze then shows under the page's Freezes.

**Home's Habits block** (brief §10, [home](home.md#screens)) shows the day rows above for the As
of day: "3 of 6 done" beside a heading that opens Habits, then the groups and rows
(`HabitDayList`), ticking and the row menu included; after a change Home reloads, so
Habits kept in This week so far follows. Stats → This week lists each active habit with its part
of Habits kept ("4 of 5"), its name a link to its page.

`/habit`, `/week`, and `/habits/week` (the old Week tab) redirect to `/habits`.

The demo seed (`atlas seed`) shows every kind of rule: ticked every day (Meditate, One coffee at
most, No doomscrolling), on weekdays (Morning pushups, Deep work), 3× a week (Run, changed from
2× eleven days ago), 2× a month (Call family), and from data (Wake up early: wake time before
07:00; Plan the day: a session planned before 12:00 on weekdays; Keep Bad apps short: Bad apps at
most 1h 30m; Instagram under half an hour: Instagram at most 30m), plus one archived habit (Read
before bed), a three-day Holiday freeze for every habit, and a one-day Travel day freeze on
Meditate. Manual habits carry Done marks on the days the demo person did them.

Route inventory with status: [navigation](../product/navigation.md).

## Tests

- `tests/domain/test_habits.py` — every case in brief §6: a tick and its removal; your answer
  beating the data both ways; no night; an incomplete screen-time day; going over the limit mid-day;
  yesterday waiting, then Not done; late data re-judging a day; a rule change from today and to all
  past days (a threshold, a weekly count, every day → 3× a week); a single-day and a holiday
  freeze; the proportional weekly target; a habit created mid-week; a bedtime after midnight; the
  Sessions planned cut-off; plus Blank days, monthly periods, streaks, Kept last 4 weeks,
  Habits kept, and the target and pace (on track, behind, a weekly share, kept, missed,
  specific days, a frozen week, a week across two months); `since` keeping exactly the full
  list's recent periods across rule changes and freezes; stored strings read as members
- `tests/services/test_habit_views.py` — the clock; each feed's reading (the longest night, device
  completeness, archived devices, cancelled and day-before sessions); the day view (order, count,
  strip, As of), the week view (targets and pace, day counts, the 8-week trend), the month view (every day, month targets with a week counted in the month it ends in, 6 months), the habit page;
  Habits kept agreeing on Home, This week, and the week view; a streak longer than the Day tab's
  recent weeks counted from its start; a habit page reading only its own feed
- `tests/domain/test_caps.py` — the screen-cap period helpers, and `cap_figures` matching them one by one
- `tests/domain/test_habit_migration.py` — every conversion case for a schema 14 habit
- `tests/db/test_habit_migration.py` — the schema 15 migration of a schema 14 database, once
- `tests/db/test_schema.py`, `tests/db/test_quest_schema.py` — rule constraints, JSON weekdays,
  older databases reaching schema 15
- `tests/services/test_habits.py` — create, validate, rule versions, answers, archive / restore,
  delete, freezes
- `tests/services/test_port.py` — v16 round trip (rules, marks, freezes, flag) and older exports
  converted like the migration
- `tests/services/test_seed.py` — every kind of rule, late-planned sessions
- `tests/api/test_habits.py` — the endpoints above, including the three views and day notes; the old
  endpoints (board, grid, status, detail, check-ins, breaks) are gone
- `tests/services/test_habit_supports.py` — links at every level, the path from the habit, habits on an item and under it, no progress / weight / Next action change, refusals, removal, deletes and promote, export round trip and replace
- `tests/api/test_habit_supports.py` — read, add, remove at every level; error codes; each item's `/habits`
- `web/src/lib/habits.test.ts` — rule lines, day row words (streaks, progress, every reason and reading), the row menu, Unfreeze, groups; week labels and cell taps; Recent days lines, streak figures, date ranges, history labels and calendar, freezes split
- `web/src/lib/habitsPage.test.ts` — target and pace words (week and month), percentages and the change from last week; stats for all habits and for one habit; an unknown habit; the span from the address; month steps; week bands and ISO weeks
- `web/src/pages/habits/HabitsPage.test.tsx` — the Habits page: a matrix row per habit, archived habits, a pill per day with its label, each target's pace, stats for all habits; opening a habit's detail (the address, stats narrowed, its note loaded and saved, the focus link) and closing it; ticking with a click and with a press; arrow keys between days and rows; switching to the month (its view, the address, the wording); flagging from the right-click menu (listed first, ticked, No flag clears), answering the day and archiving from the menu, a pill's right-click freezing the day; no habits yet
- `web/src/lib/habitMatrix.test.ts` — the ring's share and words and the target-met moment; paint modes, the days a drag crosses, painted days; heatmap weeks with notes; sparkline points and paths; the target stepper's limits; the focus link
- `tests/services/test_habit_notes.py` — writing, replacing, and removing a note; the days a note can have and its length; the habit page's `days` and notes; notes in export and import, and deleted with their habit
- `web/src/lib/habitFlags.test.ts` — the three flags with their words, Priority first, the flag for screen readers
- `tests/db/test_habit_flag_migration.py` — schema 16 adds `habit.flag` and keeps the habits, once
- `web/src/pages/habits/HabitPage.test.tsx` — the habit page: rule line, figures, history summary, recent days, freezes; a recent day's menu; removing a freeze; archive and restore; Delete asking first, then going to the Habits page; an unknown habit
- `web/src/components/home/HabitsTodayBlock.test.tsx` — loading the day and its week; the day rows on Home: groups, reasons, progress, streaks; ticking and unticking; a data habit's icon opening the menu; the tiles ticking today, opening a habit's detail, the extra ring, and choosing which show
- `web/src/lib/habitForm.test.ts` — fields from a habit, a new source's starting values, the rule sent for each schedule and check, rule changes (name and time of day not counted), field errors, clock inputs
- `web/src/components/habits/sheets.test.tsx` — the New habit flow, More options and the stepper, a data rule with its category, name required, the 409 wording; Edit renaming without Apply, a schedule change applied to all past days; freezing with a reason, freezing all habits, To before From
- `web/src/pages/habits/HabitPage.test.tsx` also: Edit opens filled in and Freeze… from the As of day; neither on an archived habit

## Status

Implemented: all seven phases of the [habits brief](../plans/habits-brief.md). The model, schema 15, the API, the demo data, the calculations with their
views (day results from your marks and the data, periods, streaks, Kept last 4 weeks, Habits
kept), the Habits page (the Liquid Glass matrix with day pills, target rings, drag to paint,
and each habit's detail with its heatmap, day note, target stepper, trend, and focus shortcut;
completion stats; ticking, the row menu, one-day freezes; flags and the right-click habit menu), the habit page
(history, recent days, freezes, archive, restore, delete), the New habit, Edit, and Freeze
sheets, and Home's Habits block. Nothing of the old shape is left: no kinds, "exactly" target,
skips, pauses, or Log value in the UI or the API; the old board, grid, and detail page are gone,
and `/habit`, `/week`, and `/habits/week` only redirect. The schema 15 migration and the import of older exports
still read the old shape, once, to convert it.
Quest links have no screen yet.
