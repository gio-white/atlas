# Challenges

## Purpose

Time-limited events, like a special event in a game: do certain activities for a set number of
days and earn a tier (Bronze, Silver, Gold, and up) and the challenge's badge. A challenge counts
**habits** you already tick (or that it makes for you) and **running totals** (session time,
a metric's sum) over a fixed window. Nothing is logged twice: a challenge's habits are ordinary
habits, ticked on the Habits page. Progress, pace, tier, and state are computed on read
([decision 0018](../decisions/0018-challenges-are-windows-over-habits.md)). The analysis and the
owner's answers (2026-12-15) are in the
[challenges analysis](https://claude.ai/artifact/8e75bCyqLRXPbBdbCESDQd).

## Concepts

- **Catalog** — the challenges Atlas offers to join (`src/atlas/domain/challenge_catalog.py`).
  Each entry is a template whose **author** sets its habits, running totals, length, difficulty,
  badge, and tiers. A shared or community catalog would add entries with another author; nothing
  multi-user is built.
- **Challenge** — one you take part in, joined from the catalog or made by you, from `starts_on`
  to `ends_on`. Joining copies the entry, so a later change to the catalog never changes a
  challenge under way; the challenge keeps the entry's key (`template`).
- **Your own challenge** — you set everything, the tiers included (no defaults).
- **Part** — one habit or one running total of a challenge, with its own completion.
- **Tier** — a threshold in percent of completion. The ladder is Bronze, Silver, Gold, Platinum,
  Diamond; a challenge uses the first 1 to 5 with its own thresholds.
- **Badge** — the challenge's emblem (`flame`, `sunrise`, `moon`, `book`, `run`, `mountain`,
  `bolt`, `leaf`, `target`, `star`), shown in the earned tier's metal.
- **Difficulty** — Easy, Normal, Hard, or Epic. A label only: nothing is computed from it.
- **Reward** — a line you write ("New running shoes"), shown with the challenge.
- **Habits made for a challenge** — created when you join (or make your own) unless you count a
  habit you have; archived when the challenge ends or is abandoned.

## Data model

Schema 19 ([migrations](../architecture/migrations.md)). Enum columns store member names.

### `challenge`

| Field          | Type             | Notes                                                         |
| -------------- | ---------------- | ------------------------------------------------------------- |
| `id`           | int              | primary key; the wire key                                     |
| `template`     | str \| None      | the catalog entry's key; empty for your own; indexed          |
| `title`        | str              |                                                               |
| `description`  | str \| None      |                                                               |
| `badge`        | str              | one of the badges above                                       |
| `difficulty`   | enum             | `easy \| normal \| hard \| epic`                              |
| `tiers`        | list[int]        | thresholds in percent, ascending, 1–5 of them, 1–100 (JSON)   |
| `reward`       | str \| None      |                                                               |
| `starts_on`, `ends_on` | date     | local; the window, both days included                         |
| `abandoned_at` | datetime \| None | UTC                                                           |
| `settled_at`   | datetime \| None | UTC; when its made habits were archived (once)                |
| `created_at`, `updated_at` | datetime | UTC                                                   |

`ck_challenge_end_after_start`: `ends_on >= starts_on`.

### `challenge_habit`

`id`, `challenge_id` (FK, RESTRICT, indexed), `habit_id` (FK, RESTRICT, indexed),
`made_for_challenge` (bool), `position`, `created_at`. Unique on (`challenge_id`, `habit_id`).

### `challenge_total`

| Field         | Type          | Notes                                                           |
| ------------- | ------------- | --------------------------------------------------------------- |
| `id`          | int           | primary key                                                     |
| `challenge_id`| int           | FK, RESTRICT, indexed                                           |
| `kind`        | enum          | `session_minutes \| metric_sum`                                 |
| `label`       | str           |                                                                 |
| `target`      | float         | > 0; minutes for session time, the metric's unit otherwise      |
| `metric_id`   | int \| None   | FK `metric`; set exactly for `metric_sum`                       |
| `ambition_id`, `goal_id`, `milestone_id`, `side_quest_id`, `chapter_id`, `task_id` | int \| None | at most one, only for `session_minutes`; none counts every session |
| `position`    | int           |                                                                 |
| `created_at`  | datetime      | UTC                                                             |

`ck_challenge_total_fields` enforces the kind's columns; `ck_challenge_total_target` the target.

## Rules and calculations

Pure functions in `src/atlas/domain/challenges.py`; the service
(`src/atlas/services/challenges.py`) reads the facts and asks the domain.

- **No freezes.** A challenge is due every day of its window: the habits' freezes (their own and
  those for every habit) do not apply to it (owner, 2026-12-15). A freeze-aware option may come
  later.
- **A habit's part** (`habit_part`): the habit is judged by its own rules, marks, and data from the
  later of its first day and `starts_on`, with no freezes. Its periods are those of the Habits page
  ([habits](habits.md#target-and-pace)), cut to the window: a weekly or monthly period that the
  window cuts asks for `ceil(N × days inside ÷ days in the period)`, at its start and at its end.
  `done` and `target` sum min(Done days, target) and the targets over those periods; `expected`
  is the steady pace by now, as on the Habits page. A habit whose first day is after the window
  asks nothing and is left out.
- **A running total's part** (`total_part`): the value over the days from `starts_on` to the
  earlier of `ends_on` and the As of day. **Session time**: minutes of sessions marked done whose
  local start day is in those days, on tasks at or under the total's quest item (every session
  without one). **Metric sum**: the values of the metric's entries in those days (a yes counts 1);
  only yes/no, count, quantity, and duration metrics add up. `expected` = target × days gone ÷
  window days, days gone being the days before today.
- **Completion** = the average of the parts' completions, each min(done ÷ target, 100 %). Parts
  that ask nothing are left out; no part → none.
- **Tier reached** = the highest tier whose threshold the completion reaches; **next tier** = the
  lowest not reached.
- **Pace** (running only): Kept once completion is 100 %, On track when completion ≥ the average
  of the parts' expected completions, else Behind. A challenge never reads Missed or "Out of
  reach": no state says it can no longer be won (owner, 2026-12-15).
- **State** (`challenge_state`), for the As of day: Abandoned when `abandoned_at` is set; Upcoming
  before `starts_on`; Running through `ends_on`; then Waiting while a data habit's day in the
  window still waits for data; then Finished. The **tier earned** shows only once Finished;
  while Running the tier is the one reached so far.
- **Joining** (`join_challenge`): the window is `starts_on` (today by default) plus the entry's
  days. Each catalog habit is created with first day `starts_on` and a free slug (`workout-2`
  when `workout` is taken), unless `use_habits` names an active habit of yours to count instead.
  A metric total uses your metric with the entry's slug, or creates it (a sum, higher is better).
  `session_items` narrows a session total to one quest item.
- **Your own** (`create_challenge`): a title, a window, 1–5 tiers you set, a badge, and at least
  one habit (yours, or new ones made for it) or total.
- **Changing** (`update_challenge`): once it has started (today ≥ `starts_on`) or was abandoned,
  only `title`, `description`, and `reward` change (409 otherwise). A joined challenge keeps its
  author's tiers, badge, difficulty, and length; before it starts its start can move, and its end
  and the first day of its made habits move with it.
- **Abandoning**: only a running challenge (409 before its start, after its end, or twice). It
  reads Abandoned, earns no tier, and its made habits are archived.
- **Settling** (`settle_challenges`): once a challenge has ended (today > `ends_on`) or was
  abandoned, the habits made for it are archived, once (`settled_at`), so a habit you restore
  stays; a habit another open challenge counts is left. It runs when Habits or Challenges views
  load (`GET /views/challenges`, `/views/habits/day|week|month`), with the real today.
- **Deleting** a challenge removes its links and totals; its habits stay. Deleting a habit drops
  it from challenges. A quest item a challenge counts sessions under cannot be deleted (409).

## API

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/challenge-catalog` | The catalog: each entry's `key`, `title`, `description`, `author`, `badge`, `difficulty`, `days`, `tiers` (`{tier, threshold}`), `habits` (rule fields, `time_of_day`), `totals` (`kind`, `label`, `target`, `metric`, `unit`), and `joined` (your upcoming or running challenge from it) | implemented |
| `POST` | `/challenge-catalog/{key}/join` | Join (`starts_on`, `reward`, `use_habits` `{habit key: slug}`, `session_items` `{total key: {kind, id}}`); 404 for an unknown key | implemented |
| `GET` | `/views/challenges` | Every challenge for `as_of`: running and waiting first, then upcoming, then finished and abandoned, latest first; settles ended ones first | implemented |
| `POST` | `/challenges` | Make your own (`title`, `description`, `reward`, `badge`, `difficulty`, `tiers`, `starts_on`, `ends_on`, `habits` slugs, `new_habits` `{name, time_of_day, rule}`, `totals` `{kind, label, target, metric, item}`) | implemented |
| `GET` | `/challenges/{challenge_id}` | One challenge for `as_of`: `days`, `day`, `days_left`, `state`, `completion`, `expected`, `pace`, `tier`, `next_tier`, `habits` (`done`, `target`, `expected`, `completion`), `totals` (`value`, `target`, `unit`, `item`), `locked` | implemented |
| `PATCH` | `/challenges/{challenge_id}` | Change title, description, reward; before the start also dates, tiers, badge, difficulty (see Changing) | implemented |
| `POST` | `/challenges/{challenge_id}/abandon` | Abandon a running challenge | implemented |
| `DELETE` | `/challenges/{challenge_id}` | Delete it; its habits stay | implemented |

## Screens

- **Habits → Challenges** (`/habits/challenges`, `web/src/pages/habits/ChallengesPage.tsx`): the
  app header's **Habits** title and its centred glass switch, Habits | Challenges (the `habits`
  section's tabs), and **Your own** on the right of the page (`HabitsHeader`). Then:
  - **Your challenges**: running, waiting, and upcoming ones as glass cards (`ChallengeCard`):
    the badge (an outline until earned), the title with "By Atlas" or "Your own", the day line
    ("Day 4 of 7 · 4 days left", "Starts Mon 20 Nov · 7 days"), difficulty pips, the completion
    in percent with the pace (On track, Behind), the **tier bar** (`TierBar`: the completion,
    a diamond in each tier's metal at its threshold, solid once reached, and a thin mark at a
    steady pace), "Bronze so far · Silver at 90%", each habit ("4 of 7 days") and total
    ("3h 20m of 20h", "600 of 1,000 reps") with a thin bar, the reward, and Edit (name,
    description, reward), Abandon (running), and Delete, the last two asked twice.
  - **Join a challenge**: the catalog (`CatalogCard`): badge, days, difficulty, author, what it
    asks, its tiers, and Join (or Joined). Join (`JoinDialog`) asks when it starts, whether each
    habit is new or one of yours counts ("Count my habit: Read"), which sessions a session total
    counts, and an optional reward.
  - **Badges**: finished and abandoned ones, each badge in its tier's metal (or an outline, "No
    tier", "Abandoned"), then their cards.
- **Your own** (`OwnChallengeDialog`): name, description, badge, difficulty, start and end, tiers
  typed from Bronze up (Add Silver… up to Diamond), your habits that count, new habits (name,
  every day or N× a week), running totals (session time in hours, every session or one quest
  item; or a metric), reward.
- **Home**: the **Challenge** card ([home](home.md)) while one runs, and for 3 days after one
  ends with its tier.
- Tier colours: `--tier-bronze` … `--tier-diamond` ([design system](../product/design-system.md)).

## Tests

- `tests/domain/test_challenges.py` — parts (daily, weekly cut by the window, before the window,
  no freezes), expected pace, totals, completion, tiers and rounding, bad tiers, pace never
  Missed, states, days, and the catalog's entries.
- `tests/services/test_challenges.py` — joining (made habits, counting yours, free slugs, unknown
  keys), progress and the tier after the last day, metric and session totals, your own (needs a
  part, tiers, badge, new habits), locking, a joined challenge's start moving, settling once,
  abandoning, deleting, order, and export / import.
- `tests/api/test_challenges.py` — catalog, join, view, abandon refused once it is over, your
  own, PATCH, DELETE, bad tiers.
- `web/src/lib/challenges.test.ts` — the words and figures, Home's choice, typed tiers.

## Status

Implemented (2026-12-15). Not built: a freeze-aware option, a shared or community catalog,
multi-user, points or XP.
