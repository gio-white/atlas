# Quests

## Purpose

Turn what you want to achieve into concrete work: ambitions, goals, milestones, chapters, and
tasks, plus side quests and an Inbox for quick capture. Levels are optional, structure is never
forced, and every number shown (progress, completion eligibility, chapter state, next action) is
computed on read from stored decisions. Replaces the old goals, milestones, and tasks
([decision 0006](../decisions/0006-quest-model-replaces-goals-and-tasks.md)). Product spec:
[quests brief](../plans/quests-brief.md); how it lands in Atlas: [quests plan](../plans/quests-plan.md).
Scheduling (time blocks) is in [time blocks](time-blocks.md).

## Concepts

- **Ambition** — a broad direction ("Become a better software engineer"). May have no goals and
  may never be completed. Contains goals and direct tasks.
- **Goal** — a concrete outcome ("Move to Copenhagen"), optionally under one ambition. Contains
  milestones and direct tasks. Has an optional due date and a success description.
- **Milestone** — an important intermediate result inside exactly one goal. Contains chapters
  and direct tasks at the same time.
- **Side quest** — independent work not tied to a goal ("Tax declaration"). Same shape as a
  milestone: chapters and direct tasks. Has no weight (plan D14).
- **Chapter** — a group of tasks inside exactly one milestone **or** side quest, shown as a
  heading over its tasks. It is not a level of its own: its tasks count straight toward the
  milestone or side quest, it has no weight, and the Inbox files and turns tasks into milestones
  and side quests, not chapters ([decision 0023](../decisions/0023-chapters-are-groups-and-task-weights-are-percentages.md)).
  Its state comes from its tasks; it is never completed by hand.
- **Task** — one outcome to achieve ("Understand Rust ownership"), never a time commitment. Has
  at most one parent: an ambition, goal, milestone, chapter, or side quest.
- **Main quest** (derived) — a goal and everything under it. An ambition alone is not a main
  quest.
- **Side quests view** (derived) — side quests plus **standalone tasks** (no parent, organized).
- **Inbox** (derived) — tasks with no parent and no `organized_at`. Organizing a task stamps
  `organized_at` and, unless it is made standalone, sets its one parent; the task keeps its id,
  status, history, and time blocks.
- A task directly under an ambition shows under that ambition; it is neither a main quest nor a
  side quest (plan D7).

Supported shapes (brief Part 4): Ambition → Goal → Milestone → Chapter → Task, and every shape
with levels left out (Ambition → Task, Goal → Task, Goal → Milestone → Task, Side quest →
Chapter → Task, Side quest → Task, standalone task). Nothing is created automatically.

## Data model

Tables since schema 11 ([migrations](../architecture/migrations.md)). Times are UTC; `*_on`
columns are local dates in `ATLAS_TZ`. Every foreign key is `ON DELETE RESTRICT` and indexed.
Enum columns store member names (`ACTIVE`, `IN_PROGRESS`, …); the API speaks lowercase values.

### Containers: `ambition`, `goal`, `milestone`, `side_quest`

Common fields:

| Field          | Type             | Notes                                                       |
| -------------- | ---------------- | ----------------------------------------------------------- |
| `id`           | int              | primary key; the wire key                                   |
| `title`        | str              |                                                             |
| `description`  | str \| None      |                                                             |
| `weight`       | float \| None    | stored but not used since schema 20: goals and ambitions average their children |
| `position`     | int              | order among siblings; new rows go last                      |
| `status`       | enum             | `active \| completed \| archived`                           |
| `completed_at` | datetime \| None | set by an explicit complete, cleared by reopen              |
| `archived_at`  | datetime \| None | set with status `archived`                                  |
| `created_at`, `updated_at` | datetime |                                                    |

Extra fields: `ambition.target_on` (date); `goal.ambition_id` (optional FK), `goal.due_on`,
`goal.success_description`, `goal.pin_rank` (int, its place among the goals pinned to Home, 1 first;
null when not pinned); `milestone.goal_id` (required FK), `milestone.due_on`;
`side_quest.due_on`.

Archiving keeps `completed_at`: unarchiving returns the item to `completed` if it has one,
else `active`.

### `chapter`

| Field           | Type             | Notes                                                    |
| --------------- | ---------------- | -------------------------------------------------------- |
| `id`            | int              | primary key                                              |
| `milestone_id`  | int \| None      | FK `milestone`                                           |
| `side_quest_id` | int \| None      | FK `side_quest`                                          |
| `title`, `description`, `weight`, `position` | |                                       |
| `archived_at`   | datetime \| None |                                                          |
| `created_at`, `updated_at` | datetime |                                               |

`CHECK ck_chapter_one_parent`: exactly one of `milestone_id` / `side_quest_id` is set. A
chapter has no stored status.

### `task`

| Field              | Type             | Notes                                                      |
| ------------------ | ---------------- | ---------------------------------------------------------- |
| `id`               | int              | primary key                                                |
| `title`            | str              | the only required field (Inbox capture)                    |
| `description`      | str \| None      |                                                            |
| `status`           | enum             | `todo \| in_progress \| completed`                         |
| `priority`         | enum             | `low \| normal \| high` (plan D17)                         |
| `estimate_minutes` | int \| None      | estimated effort, > 0                                      |
| `due_on`           | date \| None     |                                                            |
| `weight`           | float \| None    | percent (0–100) of its milestone or side quest; `None` = even split of the rest |
| `position`         | int              | order among siblings                                       |
| `ambition_id`, `goal_id`, `milestone_id`, `chapter_id`, `side_quest_id` | int \| None | at most one is set |
| `organized_at`     | datetime \| None | indexed; empty with no parent = Inbox                      |
| `started_at`       | datetime \| None | first time the task left `todo`                            |
| `completed_at`     | datetime \| None |                                                            |
| `archived_at`      | datetime \| None |                                                            |
| `created_at`, `updated_at` | datetime |                                                     |

CHECK constraints: `ck_task_at_most_one_parent`; `ck_task_parent_is_organized` (a parent implies
`organized_at`); `ck_task_completed_at` (`status = completed` ⇔ `completed_at` set);
`ck_task_estimate_positive`.

Time blocks belong to tasks: [time blocks](time-blocks.md#data-model).

**Deleting:** a container only when it has no children at all (archive it otherwise); a task
only from the Inbox and only without time blocks. The RESTRICT foreign keys back this up.
A quest item a [challenge](challenges.md) counts sessions under cannot be deleted (409), and an Inbox
task a challenge counts cannot be promoted.

## Rules and calculations

All rules are pure functions in `src/atlas/domain/quests.py` (no session, no clock; `now` is
passed in). The services build a `QuestNode` tree from rows and ask the domain. This is the only
place progress, eligibility, chapter state, and next action are defined.

### Structure (`check_parent`)

| Item | Allowed parent | Parent required |
| ---- | -------------- | --------------- |
| Ambition, Side quest | none | — |
| Goal | ambition | no |
| Milestone | goal | yes |
| Chapter | milestone or side quest | yes |
| Task | ambition, goal, milestone, chapter, or side quest | no (Inbox or standalone) |

- A milestone moves only between goals; a chapter only between milestones and side quests; a
  task between any allowed parents (`POST /tasks/{id}/organize`).
- An archived parent accepts no new or moved children (checked on the direct parent).
- Nothing is created automatically; no level is required.

### Task status (`transition_task`)

- `todo`, `in_progress`, and `completed` may each go to any other (reopen included).
- `started_at` is stamped the first time a task leaves `todo` and never cleared.
- Completing or archiving a task cancels its sessions that have not started
  ([time blocks](time-blocks.md#rules-and-calculations)).
- `completed_at` is set when the task becomes `completed` (kept if it already was) and cleared
  when it leaves `completed`.
- Only an explicit action completes a task: a time block never does, reaching 100 % never does.

### Chapter state (`chapter_state`)

Over the chapter's non-archived tasks, in this order:

1. `empty` — no tasks.
2. `completed` — every task is completed.
3. `in_progress` — some task is `in_progress` or `completed`.
4. `not_started` — otherwise.

An empty chapter is never completed (brief P2.4).

### Completion eligibility (`completion_check`, `check_can_complete`)

Children are the non-archived direct children: Ambition → goals and direct tasks; Goal →
milestones and direct tasks; Milestone and Side quest → chapters and direct tasks; Chapter →
tasks. A child is **done** when it is a completed task, a completed container (stored status,
manual or not), or a chapter whose state is `completed`.

- **Eligible** = at least one child and every child done. `open_children` lists the rest in
  tree order. The item's own status is ignored, so a completed item still reports its open
  children.
- Completing is always explicit (`POST …/complete`). An item that is not eligible needs
  `override: true`; without it the request is refused (409) with the open children named. An
  empty container also needs `override`.
- After an override the children keep their statuses and the item reads
  `completed_with_open_items: true` (completed and has open children); the UI shows it.
- Chapters are never completed by hand; archived items cannot be completed.
- Reopening clears `completed_at` and returns the status to `active`.

### Progress (`progress`)

```text
progress(task)                     = 1 if completed else 0      (in_progress counts 0, plan D10)
progress(milestone \| side quest \| chapter)
                                   = Σ shareᵢ over its completed tasks, chapters folded in
                                     (shares from `task_shares` over every non-archived task)
                                   = 1 if it has no tasks and is completed, else None
progress(goal \| ambition)          = Σ shareᵢ × progress(childᵢ) over non-archived milestones,
                                     goals, and loose tasks, None counted as 0
                                     (shares from `child_shares`)
                                   = 1 if it has no children and is completed, else None
```

- **Task weights are percentages** (`task_shares`). A task's `weight` is how much it counts
  toward its milestone or side quest (a task in a chapter counts toward the chapter's milestone
  or side quest). Tasks without a weight split what is left of 100 evenly (nothing once the set
  weights reach 100). The shares are scaled to add up to 1, so weights that drift from 100
  after a task moves in or out still read sensibly; all zero gives every task the same share.
  `weight_share` returns that share (0–1) for a task under a milestone or side quest, `None`
  elsewhere. Tasks directly on a goal or ambition have no weight.
- **Loose tasks count as one part** (`child_shares`,
  [decision 0030](../decisions/0030-the-map-is-the-main-quests-page.md)). In a goal every milestone
  is one equal part, and all the tasks directly on it together are one more part, split evenly
  between them; in an ambition the same with goals. So a goal with 2 milestones and 4 loose tasks
  has 3 parts: each milestone counts 1/3 and each loose task 1/12. With only loose tasks they share
  everything.
- **Containers have no weight.** Every goal or milestone is an equal part; the stored
  container and chapter `weight` columns are ignored and their `weight_share` is `None`.
- Completing a container by hand does not change its progress: a goal completed with open
  items keeps its real percentage, and the UI shows a check badge instead of 100 %.
- `PUT /milestones/{id}/task-weights` and `PUT /side-quests/{id}/task-weights` set every
  task's weight at once (`set_task_weights`): `{"weights": {task_id: percent}}` must name every
  non-archived task under it, chapters included, each 0–100, adding up to 100 (± 0.5); `null`
  clears them all (even split). A single task's `weight` in `POST` / `PATCH /tasks` is 0–100.
- Schema 20 converted stored task weights from relative numbers to percentages of their
  milestone or side quest (`task_weights_to_percentages`); an import from an older export is
  converted the same way.
- `done_tasks` / `total_tasks` count the non-archived tasks under an item, skipping archived
  containers (`task_counts`).

### Shares and what finishing adds (`shares_above`, `finishing_adds`)

For an item and each item above it (chapters skipped, since their tasks count straight toward the
milestone or side quest):

```text
share(item, above) = product of the shares on the way up (`child_shares` at each step)
adds(item, above)  = share(item, above) × (1 − progress(item))
```

- `share` is how thick the item's line is on the map; `adds` is "What finishing this adds".
- `adds` is 0 for a completed or archived item. What every open item of a level adds to the one
  above it, plus that one's progress, is 1.

### Activity (`activity`)

How recently a goal was worked on, from the days something happened under it: a task started or
finished, or a session kept (local dates, days after today ignored).

- `last_worked_on` — the latest of those days, or `null` when nothing has happened.
- `quiet_days` — days since then, or since the goal was created when nothing has happened, so a new
  goal never starts cold.
- `warmth` — `warm` within 7 days of real work (`WARM_DAYS`), `cold` after more than 21 quiet days
  (`COLD_DAYS`) unless the goal is completed, else `null`.

### Pinned goals (`pinned_goals_view`)

Up to three goals (`PINNED_GOALS`) are pinned to Home, in your order. `pin_goals` sets the whole list:
at most three, none twice, all active, else 400 and nothing changes. The view shows the active pinned
ones; with none, the first three active goals in Main quests order and `chosen: false`. A pinned goal
that is completed or archived leaves its place free, and has it back when reopened.

For each, all as of the end of the *As of* day:

- `sessions` — this local week's sessions of its tasks but cancelled ones; `planned_minutes` those that
  hold time (as in [planned effort](time-blocks.md#rules-and-calculations)), `done_minutes` the finished.
- `weeks` — minutes of finished sessions in each of the last six weeks, Monday to Sunday.
- `next_adds` — what finishing its next action adds ([above](#shares-and-what-finishing-adds)).
- `gained` — progress now minus progress when Monday began. Progress on an earlier day
  (`progress_before`) is today's tree with every task finished on or after that day counted as open, so
  a task added or moved since counts as if it had always been there.
- `forecast` — the day it is done if it keeps gaining what it gained over the last 42 days
  (`FORECAST_DAYS`), or since it was created when that is less, never less than 7:

```text
days left = ceil((1 − progress) / gained × days)        days_late = forecast − due date
```

  `null` when it is done, nothing was gained in that time, or it is over five years away.

### Pace (`pace`)

Goals, side quests, and milestones with a due date carry `pace`, computed on read against a
straight line from the day the item was created (local date) to its due date:

```text
expected  = days elapsed / days from start to due          (clamped to 0..1)
lag days  = round((expected − progress) × days from start to due)
```

- `overdue` — today is past the due date and progress is below 1; `days` = days past the date.
- `behind` — lag > 7 days (`PACE_SLACK_DAYS`); `days` = the lag.
- `ahead` — lag < −7 days; `days` = how far ahead.
- `on_pace` — anything between; `days` = 0.
- `pace` is `null` with no due date, no progress (nothing under it), or once completed.
  `days_left` = days from today to the due date (negative once passed); `expected` is the
  straight line's value today.

### Tree order

Inside a container, child containers come first, then direct tasks; each group is ordered by
`position`, then id (`tree_order`). New items get `position` = last sibling + 1; reordering is a
`PATCH` of `position` (plan D16).

### Next action (`next_action`)

Over the open (not completed), non-archived tasks under the item:

1. The task with the earliest `scheduled` time block that has not ended yet (a session running
   now counts).
2. Otherwise the first `in_progress` task in tree order.
3. Otherwise the `todo` task with the nearest due date (undated last), then higher priority,
   then tree order.
4. Otherwise none; the UI shows an "Add a task" prompt.

Planned effort and unconfirmed sessions are defined in
[time blocks](time-blocks.md#rules-and-calculations).

## API

Conventions (integer ids, error codes, filters): [api-conventions](../architecture/api-conventions.md).
Every id is an integer; a task's parent is `parent_kind` (`ambition`, `goal`, `milestone`,
`chapter`, `side_quest`) plus `parent_id`. Errors: invalid or archived parent → 400; unknown id
→ 404; deleting a container with children, deleting a task outside the Inbox or with blocks, or
completing an ineligible item without `override` → 409. Bad shapes (an `estimate_minutes` ≤ 0,
a task `weight` outside 0–100, an unknown field) → 422; task weights that do not cover every
task or do not add up to 100 → 400.

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/ambitions` | List ambitions with computed state (`include_archived`) | implemented |
| `POST` | `/ambitions` | Create (`title`, `description`, `target_on`, `weight`, `position`) | implemented |
| `GET` | `/ambitions/{id}` | Read one ambition with computed state | implemented |
| `PATCH` | `/ambitions/{id}` | Edit title, description, `target_on`, weight, position; `archived` | implemented |
| `DELETE` | `/ambitions/{id}` | Delete when it has no children (else 409) | implemented |
| `POST` | `/ambitions/{id}/complete` / `/reopen` | Explicit completion (`{"override": true}` when not eligible); reopen | implemented |
| `GET` | `/goals` | List goals (`ambition_id`, `include_archived`) | implemented |
| `POST` | `/goals` | Create with optional `ambition_id`, `success_description`, `due_on`, `weight` | implemented |
| `GET` | `/goals/{id}` | Read one goal | implemented |
| `PATCH` | `/goals/{id}` | Edit, move to another ambition or none (`ambition_id: null`), archive | implemented |
| `DELETE` | `/goals/{id}` | Delete when empty | implemented |
| `POST` | `/goals/{id}/complete` / `/reopen` | As for ambitions | implemented |
| `PUT` | `/goals/pinned` | Pin goals to Home: `{"goal_ids": [3, 1]}`, first one on top, at most three; every other goal is unpinned. 204 | implemented |
| `POST` | `/milestones` | Create (`goal_id` required) | implemented |
| `GET` | `/milestones/{id}` | Read one milestone | implemented |
| `PATCH` | `/milestones/{id}` | Edit, move to another goal (`goal_id`), archive | implemented |
| `DELETE` | `/milestones/{id}` | Delete when empty | implemented |
| `POST` | `/milestones/{id}/complete` / `/reopen` | As for ambitions | implemented |
| `PUT` | `/milestones/{id}/task-weights` | Set how much each task counts, in percent: `{"weights": {task_id: percent}}` for every task under it (chapters included), adding up to 100; `{"weights": null}` = even split. Returns `{tasks}` | implemented |
| `GET` | `/side-quests` | List side quests (`include_archived`) | implemented |
| `POST` | `/side-quests` | Create (`title`, `description`, `due_on`, `position`; no weight) | implemented |
| `GET` | `/side-quests/{id}` | Read one side quest | implemented |
| `PATCH` | `/side-quests/{id}` | Edit, archive | implemented |
| `DELETE` | `/side-quests/{id}` | Delete when empty | implemented |
| `POST` | `/side-quests/{id}/complete` / `/reopen` | As for ambitions | implemented |
| `PUT` | `/side-quests/{id}/task-weights` | As for milestones | implemented |
| `POST` | `/chapters` | Create (`milestone_id` xor `side_quest_id`) | implemented |
| `GET` | `/chapters/{id}` | Read one chapter with its computed `state` | implemented |
| `PATCH` | `/chapters/{id}` | Edit, move (give `milestone_id` or `side_quest_id`), archive | implemented |
| `DELETE` | `/chapters/{id}` | Delete when empty | implemented |
| `GET` | `/tasks` | List (`parent_kind` + `parent_id`, `status`, `inbox`, `standalone`, `due_on`, `include_archived`) | implemented |
| `POST` | `/tasks` | Create; only `title` required. No parent → Inbox; `standalone: true` → standalone; `parent_kind` + `parent_id` → organized under it | implemented |
| `GET` | `/tasks/{id}` | Read with its time blocks and planned minutes | implemented |
| `PATCH` | `/tasks/{id}` | Edit title, description, `status`, `priority`, `estimate_minutes`, `due_on`, `weight`, `position`, `archived` | implemented |
| `DELETE` | `/tasks/{id}` | Delete an Inbox task without time blocks (else 409) | implemented |
| `POST` | `/tasks/{id}/organize` | `{parent_kind, parent_id}` or `{standalone: true}`; keeps id, status, blocks | implemented |
| `GET` | `/ambitions/{id}/habits`, `/goals/{id}/habits`, `/milestones/{id}/habits`, `/side-quests/{id}/habits`, `/chapters/{id}/habits`, `/tasks/{id}/habits` | Habits that support the item (`direct: true`) or an item under it, at any depth: `slug`, `name`, `kind`, `archived`, `linked_to` (`{kind, id, title}`), `direct` ([habits](habits.md#quest-links)) | implemented |
| `POST` | `/tasks/{id}/promote` | Inbox task → new `ambition`, `goal`, `side_quest`, `milestone`, or `chapter` (`kind`, `parent_kind`, `parent_id`); returns `{kind, id, title}` | implemented |
| `GET` | `/views/main-quests` | Ambitions (each with goal cards and direct tasks; ambitions without goals included), then independent goals | implemented |
| `GET` | `/views/quest-map` | Everything the map and its table need in one read: `ambitions` (each with its goal trees and loose tasks), `independent_goals` (goal trees), and `items`, keyed by `kind-id` for every goal, milestone, and task: `above` (how it counts toward each item above it: `share` and `adds`, [Shares](#shares-and-what-finishing-adds)) and, on a goal, `activity` ([Activity](#activity-activity)). Archived items are left out | implemented |
| `GET` | `/views/pinned-goals` | The goals on Home (`as_of`): `chosen`, `pinned` (each `goal`, `milestones`, `activity`, `next_adds`, `sessions`, `weeks`, `planned_minutes`, `done_minutes`, `gained`, `started_on`, `forecast` with `on` and `days_late`), `others` (the active goals not shown), and `ambitions` (those the shown ones feed) ([Pinned goals](#pinned-goals-pinned_goals_view)) | implemented |
| `GET` | `/views/ambitions/{id}` | One ambition: goals and direct tasks | implemented |
| `GET` | `/views/goals/{id}` | One goal's tree: milestones → chapters → tasks, and direct tasks, with state on every node | implemented |
| `GET` | `/views/side-quests` | Side quests and standalone tasks | implemented |
| `GET` | `/views/side-quests/{id}` | One side quest's tree: chapters → tasks, and direct tasks | implemented |
| `GET` | `/views/inbox` | Inbox tasks, newest first, and `count` | implemented |

The views take `include_archived` (default false). Time blocks, Today (on Home), and Plan are in
[time blocks](time-blocks.md#api).

**Response shapes.** Every container carries its stored fields plus the computed state:
`progress` (0–1 or null), `done_tasks`, `total_tasks`, `planned_minutes`, `eligible`,
`open_children` (`[{kind, id, title}]`), `next_action` (a task or null), `path` (ancestors from
the root), and child counts (`goal_count`, `milestone_count`, `chapter_count`, `task_count`).
Ambitions, goals, milestones, and side quests add `status`, `completed_at`, and
`completed_with_open_items`; goals, milestones, and side quests add `pace` (`{state, days,
days_left, expected}` or null, [Pace](#pace-pace)); goals, milestones, and chapters keep a
`weight_share` field that is always null; chapters add `state`. A task carries its fields plus `parent`, `path`,
`inbox`, `standalone`, `weight_share` (its share of its milestone or side quest, else null),
`planned_minutes`, and `block_count`; `GET /tasks/{id}`
and task writes also return `blocks`.

**Promote rule** (plan D6): only an Inbox task can be turned into something else; title and
description are carried over and the task is deleted. A task with time blocks is refused (400)
with a hint to organize it instead. A goal may name an ambition; a milestone needs a goal; a
chapter needs a milestone or side quest. Habits that supported the task support the new item.

**Habit links** ([habits](habits.md#quest-links)): a habit can support an item at any level. No
rule on this page reads the link, so it never changes progress, completion, weights, chapter
state, or Next action. Deleting an item deletes the links to it; archiving keeps them.

Service functions (each takes an explicit `Session` first, and an optional `now` for tests):

| Function | Role |
| -------- | ---- |
| `QuestIndex` | Loads every quest row once, links parents to children, builds `QuestNode` trees, and renders `ContainerView` / `TaskView` with the domain's computed state (`src/atlas/services/quests.py`). A container's shares are worked out once per index (`shares_of`), however many of its tasks ask. |
| `list_containers` / `get_container` / `create_container` / `update_container` / `delete_container` | Container CRUD for any `QuestKind`. Parent columns are validated with `check_parent`; new items go last among their siblings. `archived` sets status and `archived_at`; unarchiving restores `completed` or `active`. |
| `complete_container` / `reopen_container` | Explicit completion through `check_can_complete` (`NeedsOverrideError` → `ConflictError`, 409); reopen clears `completed_at`. |
| `list_tasks` / `get_task` / `create_task` / `update_task` / `delete_task` | Task CRUD. Status changes go through `transition_task`. |
| `organize_task` / `promote_task` | Organize keeps the task's identity and its first `organized_at`; promote replaces an Inbox task with a new container. |
| `set_task_weights` | Sets every task's percentage under a milestone or side quest at once, or clears them; validates the task set, the 0–100 range, and the 100 total. |
| `quest_map_view` / `main_quests_view` / `ambition_view` / `goal_view` / `side_quests_view` / `side_quest_view` / `inbox_view` | Screen read models (`src/atlas/services/quest_views.py`). |

## Screens

The **Quests** destination has four tabs: Main quests, Side quests, Inbox, and Plan (route
inventory: [navigation](../product/navigation.md)). This section covers the screens Q2 of the
[plan](../plans/quests-plan.md#6-screens) builds; Today, Plan (the week of sessions), and the
sessions section of the task drawer are in [time blocks](time-blocks.md#screens).

**The browser computes nothing.** Progress, `weight_share`, chapter state, eligibility, open
children, and next action are shown exactly as the API returns them. `web/src/lib/quests.ts`
only labels (status, priority, level names, pace), formats dates ("7 Nov 2026") and
percentages, links items to their place, orders siblings for moves, searches the organize
picker, keeps edited task weights adding up to 100 before they are sent, and reads the first
steps and estimate text. `web/src/lib/questMap.ts` decides
which items the map shows and where they sit, never how far they are. Pace comes from the API. Every screen reloads its view after a change.

**Visual language** (`web/src/components/quests/QuestVisuals.tsx`). Every Quests screen sits
over the background chosen for Home, on liquid glass panels
([design system](../product/design-system.md#liquid-glass)). Each level has an icon and a tone
(`LEVEL_TONES`, the `--level-*` tokens): Ambition = compass, violet; Goal = flag, the accent;
Milestone = diamond node, blue; Chapter = bookmark, cyan; Side quest = scroll, magenta; Task =
round checkbox, neutral. A level is never told by colour alone: its icon and its name go with it.

- **Edge and name, once** (`LevelEdge`, `LevelTag`): every side quest card and
  page head has a coloured left edge in its level's tone and its level's name ("◇ MILESTONE") at the top.
  Nothing else on the card repeats the level or the levels above it.
- **Shapes**: on the map an ambition is the large ring everything runs into, goals and milestones are
  cards with a ring, and tasks are a line of text with a round checkbox. Chapters are headings with a
  cyan bookmark over their indented tasks.
- Cards carry a progress ring in their level's tone (a dashed empty ring and "No tasks yet"
  when `progress` is null); rows carry a thin bar in their tone. Completed items turn
  `done`, your colour. No tables.

**Addresses.** Main quests are one page, so a link to an ambition, goal, milestone, chapter, or task
in them is `/quests#kind-id` (`/quests#goal-4`): the map opens on that ambition with the item chosen
and its branch open (`itemHref` in `lib/quests.ts`, `revealing` in `lib/questMap.ts`). A chapter
leads to the milestone that holds it. The old pages (`/quests/ambitions/:id`, `/quests/goals/:id`,
with or without `#kind-id`) redirect there (`ToMap`). A side quest keeps its page, and a chapter or
task in one adds `#kind-id` to it: the page scrolls the item into view and outlines it
(`data-quest-selected`, `QuestDetailBody` in `QuestDetail.tsx`).

**Page head** (`QuestHero.tsx`) on a side quest page: a glass panel with an edge in the level's tone.
The way back up is in the app header only ([navigation](../product/navigation.md#shell)). On a
computer: the level tag, a 72px ring, the title, the status and facts, and **More** (a "…" menu with
**Edit**, **How each task counts…**, and **Complete** / **Complete anyway…** / **Reopen** from
`useCompletion`). On a phone the ring shrinks to 52px beside the title. Under it, when filled in:
**Why it matters** (the `description`). Then a strip with **Next** (the API's next action, with its
checkbox to tick it here; the title opens the drawer) and the **pace** ("On pace", "3 days behind",
"5 days ahead", "Overdue by 2 days") with the time left ("2 weeks left"). A completed item hides the
strip.

**Completed with open items** shows the real progress with a check badge on the ring (never a
false 100 %) and the status chip "Done · N items left open".

| Screen | Route | What it shows and does |
| ------ | ----- | ---------------------- |
| Main quests | `/quests` | [The map](#the-map) of one ambition at a time, or everything as a [table](#the-table) (`?view=table`), with the [details](#the-details) of the chosen item. The header's **Add** starts with **Goal** (the guided steps beside the map) and **Ambition** |
| Side quests | `/quests/side-quests` | **Side quest** in the header's Add; compact side quest cards (ring, status, due date, done count, next action; corner **+ Add**); **One-off tasks** (single things that belong to nothing else, created with `standalone: true`) |
| Side quest | `/quests/side-quests/:id` | Page head with Why it matters, Next, and pace; then **Tasks**, the same tree as a milestone |
| Inbox | `/quests/inbox` | See below |
| Task drawer | from any task row | See below |

### The map

Main quests (`MainQuestsPage.tsx`, `components/quests/map/`) draws one ambition as streams that merge:
tasks run into milestones, milestones into goals, goals into the ambition on the right. It reads
`GET /views/quest-map` once and reloads it after every change.

- **Which map.** A row of ambitions with their rings, then **On their own** for goals that belong to
  no ambition (its goals do not run into anything), then **+** for a new ambition.
- **Lines.** A line is as thick as what its item counts for in the ambition (`share`) and lit in the
  accent as far as the item has come. Lines never carry a number; the details do.
- **Level of detail.** Four steps, the same for the map and the table: **Goals**, **Milestones**,
  **Next task** (the start), **All tasks**. At Next task a milestone shows the task to do next, then
  one small dot per task it keeps folded (filled when done, ringed in the accent when in progress, at
  most 7) and "4 more" or "5 done". Pressing the dots or the card's arrow opens that branch alone,
  and **Show less** folds it. Once a branch differs from the step, no step is marked; pressing a step
  puts every branch back to it.
- **Opening a branch keeps its card still** on the screen; everything else glides around it (420ms).
- **The scroll follows a goal.** When a branch is taller than about a third of the map, its card
  stays in the middle of the screen while you scroll through it and leaves with its last step; its
  milestones do the same inside it. A short branch keeps its card in the middle of the part you see
  (`follow`). On the left, a strip has one piece per goal, as long as its branch and filled as far as
  it has come; the piece you are in is marked and pressing one goes there. It shows when the map is
  taller than the screen.
- **Choosing** an item marks it, dims what is not above or under it, and opens its details. The map
  moves only when the item is off screen. Pressing the empty map, or Escape, lets it go.
- **Moving.** Scroll, or drag the empty map. **−**, **+**, and **Fit the map**, or Ctrl (⌘) and the
  wheel or a pinch, zoom from 60% to 200%. Arrow keys walk the tree: right to the item above, left to
  the first one under it, up and down among its siblings.
- **The next step** of the ambition carries a "Next step" tag, and its checkbox breathes with a soft
  ring of light.
- **Finishing something** (here or in the details, not what changed elsewhere since your last visit)
  sends a light up its line, through each item above it, to the ambition (`effects.ts`). A milestone,
  goal, or ambition that is reached opens a ring of light. On the phone's list, and where a branch is
  folded, the markers answer in turn instead.
- **Reached.** A card over the top of the map says "Milestone reached" (or Goal, or Ambition), its name,
  and how far the item above is; it leaves after 7 seconds (`Moment.tsx`). When you finish the last open
  part of something, the same card says "Everything here is done" and offers **Mark it reached** (or
  **Complete goal**); it stays until you answer. Nothing is completed without that press
  (`newsBetween`).
- **Warm and cold** ([Activity](#activity-activity)): the line of a warm goal has a soft halo. A cold
  goal loses its colour down to its tasks and says "Quiet for 4 weeks", unless its date needs the room.
- **Narrow windows and phones** (under 900px, `StreamList.tsx`): the same tree as a nested list with
  the streams running up its left side into the ambition at the top. The page scrolls, and the goal
  you are in, with its milestone under it, stays under the header like a heading until its branch has
  gone by.
- With reduced motion nothing glides, no light runs, and the next step's ring is still. The card for
  something reached still shows.

A map of 400 tasks draws once; scrolling moves only the cards that follow it (`StreamMap.tsx`).

### The table

`MapTable.tsx`, `?view=table`: every ambition and the goals on their own as rows, each level nested
under the one above with an arrow to fold it. Columns: name, progress, due date, pace, and next task
(the next task from 1400px; only name and progress on a phone). The level of detail is shared with the
map, except that a folded milestone shows nothing under it. **Find anything** searches every item,
whatever is folded, and keeps the items above each match. Tasks can be ticked here. A row opens the
same details.

### The details

`MapPane.tsx`: a pane beside the map from 1180px, always open there so choosing something never changes
the map's width (with nothing chosen it shows the ambition). On narrower windows it opens over the
map: a panel on the right, or a sheet at the bottom on a phone, with a close button.

- **Ambition, goal, milestone**: the items above it (links), its ring, title, and status; **Next
  step** with its checkbox; facts (tasks done, due, pace with the time left, and on a goal when it was
  last worked on, from `activity`); **What finishing this adds** to each item above it; Why it matters (Notes on a
  milestone); Done means (goal). Under the next step, and on a task: **Start focus**, a 25 minute
  [timer](focus.md) that carries the task's name and records nothing (Exit comes back here), and **Plan
  a session** ([time blocks](time-blocks.md#screens)) (`StartTask.tsx`). When everything under it is done a button completes it. The "…" menu
  has **Edit**, **How each task counts…** (milestone), **Move up** / **Move down**, and **Complete** /
  **Complete anyway…** / **Reopen**.
- Below, what is under it, to add, order, and open: an ambition's goals (with **New goal**) and loose
  tasks, a goal's milestones (with **Add a milestone**) and loose tasks, a milestone's chapters and
  tasks (`QuestTree`).
- **Task**: the same editor as the task drawer (`TaskEditor.tsx`), with what finishing it adds.
- **New goal**: the guided steps (`GoalSteps.tsx`), with the goal drawn on the map as a dashed branch
  that grows as you write.

**Shared pieces** (`web/src/components/quests/`):

- **Side quest cards** (`QuestCard.tsx`): title (links to the page), description,
  ring, status chip, date, "3 of 7 tasks done", and the **Next** action from
  the API (opens the task drawer). With no next action an open item shows **Add a task** (links
  to its page).
- **Tree** (`QuestTree.tsx`): the inside of a milestone or side quest. Each chapter is a group
  (`ChapterGroup`): a bookmark heading with its title, done count, and a thin bar, its tasks
  indented under it, and on hover a grip to drag it and a "…" menu (**Rename**, **Move up** /
  **Move down**, **Archive chapter**). No level tag, state chip, or share. Then the tasks not in
  a chapter ("Other tasks" when there are chapters). One add line ends the tree: text adds a
  task (into the chapter picked beside it when there are chapters), text starting with "#" adds
  a chapter.
- **Task rows** (`TaskList.tsx`): a round checkbox (open, half-filled for in progress, checked
  when done). Clicking it is the explicit completion; clicking a done task reopens it to To do.
  The title opens the drawer; the meta line shows In progress, High priority, due date, and
  estimate. "Counts 60%" shows only when the task has a weight. On hover or focus (always on
  touch screens): a grip to drag (`useDragReorder` in `RowControls.tsx`) and a "…" menu with
  **Open**, **Move up** / **Move down**, **Move to** another chapter or out of one, and
  **Archive**. Controls keep their space while hidden, so nothing moves when they appear.
- **Reorder** (drag or menu) sends `position` for each sibling whose place changed after
  renumbering 0…n-1 in the new order (`reorder` and `moveTo` in `lib/quests.ts`), so ties never
  block a move (plan D16).
- **How each task counts** (`TaskWeightsDialog.tsx`): every task under the milestone or side
  quest, chapters included, with a percent field and a slider. Changing one spreads the
  difference over the others so the total stays 100 (`rebalance`); **Save weights** sends
  `PUT …/task-weights`, **Even split** clears them.
- **Guided new goal** (`GoalSteps.tsx`), in the details beside the map, three short steps with a progress bar: 1. **What do
  you want to reach?**, **Why it matters**, and the ambition (if any); 2. **Done means** and the
  due date; 3. **First steps**, one per line, indented lines under a step make it a milestone
  with tasks (`parseFirstSteps`), previewed as they will be created. Only the title is required;
  **Skip** passes a step. **Create goal** creates the goal, its milestones, and their tasks,
  then chooses the goal on the map.
- **Create and edit** (`QuestFormDialog.tsx`): title, **Why it matters** (ambition, goal, side
  quest; **Notes** elsewhere), and per level: target date (ambition), due date (goal,
  milestone, side quest), **Done means** and ambition (goal). No weights. Edit also offers
  **Archive** / **Restore**.
- **Date and estimate pickers** (`Pickers.tsx`): dates as chips (tasks: Today, Tomorrow, This
  week, End of month; goals: In 1 month, 3 months, 6 months, 1 year) plus **Pick…** for any day
  and **Clear**; the chosen date reads "7 Nov 2026". Estimates as chips (15m, 30m, 1h, 2h, Half
  day) plus **Other…** that reads "1h 30m" (`parseEstimate`).
- **Completion** (`CompletionControl.tsx`, `useCompletion`): the "…" menus offer **Complete …**
  when the API says eligible, **Complete anyway…** otherwise (a confirmation lists every open
  child, says they keep their status, and sends `override: true` only on **Complete anyway**),
  and **Reopen** when completed. Nothing ever completes automatically.
- **Organize picker** (`OrganizePicker.tsx`): a search field over every ambition, goal,
  milestone, and side quest (not chapters), read from `GET /views/main-quests`,
  `GET /views/side-quests`, and each goal and side quest tree. Every typed word must match the
  title, the ancestor path, or the level name. Arrow keys move the highlight; Enter picks. The
  current parent is marked "Here now" and cannot be picked. A caller can put other ways to
  sort above the search (`actions`).

**Inbox** (`/quests/inbox`, `InboxPage.tsx`, `InboxItem.tsx`):

- The page is one centred column (at most 896px). It opens with **Tell Atlas**, where you type
  anything and Atlas splits it into items to review, then the **Processing** and **To review**
  sections of [capture](capture.md#screens). Below them, **Tasks to file** lists the Inbox
  tasks ("3 tasks to file"), newest first, then **Unlinked notes**. A task without a title
  only still comes in from **Add → Task** in the header, or from approving a captured task with
  no place.
- Each Inbox task is a glass card: title, description, and date added on the left; on the
  right one primary **File…** and a "…" menu (**Edit** inline, **Open details**, **Archive**).
  **File…** opens the picker titled **File it** (→ `POST /tasks/{id}/organize` with the same
  task id, so its identity, status, and sessions are kept), with two buttons above the search:
  **Make it a goal, side quest, …** (Turn into) and **Keep it as a one-off task**
  (`{standalone: true}`).
- **Turn into** (`PromoteDialog.tsx`) offers Ambition, Goal, Side quest, and Milestone. A goal
  may go under an ambition; a milestone needs a goal (picked with the organize picker). A task
  with sessions is refused before sending: "This task already has sessions planned, so it
  can't become something else. Organize it instead: it keeps its sessions." The server's
  refusal (400) shows the same text.
- After each change a line confirms it ("Sorted into …", "Now a one-off task.", "Turned into a
  side quest: …" with a link). Empty (no tasks, captures, or unlinked notes): "Inbox zero /
  Everything is sorted. What you capture above lands here first."
- **Inbox count:** every screen calls `notifyInboxChanged()` after a change that can touch the
  Inbox; `Layout` listens for the `atlas:inbox-changed` window event and refetches
  `GET /views/inbox`, besides refreshing on navigation. The count shows on the Quests icon of
  the dock and on the Inbox tab ([navigation](../product/navigation.md#shell)).
- **Add → Task** in the header (`components/shell/QuickTaskDialog.tsx`) captures a title from
  any page with the same `POST /tasks` call. The Inbox page listens for the same event, so a
  task added that way appears in the list at once.

**Task drawer** (`TaskDrawer.tsx`, its fields in `TaskEditor.tsx`) slides in from the right on every
screen that renders tasks but Main quests, where a task opens in the details instead (each page wraps
its content in `TaskDrawerProvider`, or in `OpenTaskProvider` to answer itself, and rows call
`useOpenTask()`):

- The title row carries the task's status icon (open, half-filled, checked).
- **Status**: To do / In progress / Done, applied at once; Done is only ever this explicit
  choice (or the row checkbox).
- **Title, description, priority, due date, estimate**, saved together with **Save changes**.
  Due date and estimate use the chip pickers. When the planned sessions add up to more than the
  estimate, a note says so ("Sessions plan 2h, more than the 1h estimate.").
- For a task under a milestone or side quest (also through a chapter): "Counts 25% of …" and
  **Change…**, which opens How each task counts for its milestone or side quest.
- **Belongs to**: the parent with its level and path (links to its page), or "A one-off task",
  and **Move…** (the organize picker), plus **Keep it as a one-off task**.
- **Sessions**: a `data-slot="task-sessions"` section between Belongs to and Archive shows the
  task's sessions with planned time against the estimate, and Schedule
  ([time blocks](time-blocks.md#screens)). It is `TaskDrawerProvider`'s default `extraSection`
  (`sessionsSection`, rendering `TaskTimeBlocks`); a provider may pass its own. Inbox tasks have
  no sessions section: they are scheduled once organized.
- **Archive task** / **Restore task**.

## Tests

- `tests/domain/test_quests.py` — every rule above, pure (acceptance criteria 14–21): averages for goals and ambitions with loose tasks as one part, shares and what finishing adds, activity, percentage task weights, chapters as groups, pace
- `tests/db/test_quest_schema.py` — constraints, RESTRICT foreign keys, v10 → v11 migration
- `tests/db/test_task_weight_migration.py` — schema 20 turns relative task weights into percentages of their milestone or side quest
- `tests/services/test_quests.py` — acceptance criteria 1–21 through the services (in-memory SQLite), structure and delete rules, promote, organize, filters, task weights that must cover every task and add up to 100, goal pace
- `tests/api/test_quests.py` — every endpoint group through `TestClient`, error mapping
- `tests/services/test_pinned_goals.py`, `tests/db/test_goal_pin_migration.py` — goals pinned to Home and their figures; schema 23
- `tests/services/test_port.py` — quest export/import, v10 exports
- `tests/services/test_habit_supports.py`, `tests/api/test_habit_supports.py` — habit links at every level never change progress, weights, or Next action
- `tests/services/test_seed.py` — the demo seed covers every quest shape
- `web/src/lib/quests.test.ts` — labels, links, sibling reorder and drag moves, organize targets (no chapters) and search, `#kind-id` addresses, weight tags and rebalancing, pace labels, first steps, estimates
- `web/src/lib/questMap.test.ts` — the tree, each level of detail, opening and revealing branches, a goal being written, a layout of 10 goals, 60 milestones, and 420 tasks where no card touches the next, how a card follows the scroll and leaves at its last step, table rows and search, what was just finished, warmth
- `web/src/pages/quests/MainQuestsPage.test.tsx` — the map, details, old addresses, a missing item, ticking, arrow keys, table and search, the branch of a goal being written, the phone's list, finishing a milestone from the card, starting the timer
- `web/src/components/quests/GoalSteps.test.tsx` — the three steps create the goal, its milestones, and their tasks, and tell the map as they are written; the title is required
- `web/src/components/glass/SegmentedNav.test.tsx` — segments link with the kept query, the active one is marked and has the thumb
- `web/src/components/quests/QuestTree.test.tsx` — chapters as groups with no tag, state, or share; one add line, "#" adds a chapter; "Counts 60%" only when a weight is set; completing only through the checkbox
- `web/src/components/quests/InboxItem.test.tsx` — Inbox capture with only a title, File… keeps the task id and offers no chapters, keep as a one-off, Inbox count event
- `web/src/components/quests/PromoteDialog.test.tsx` — promote refused when the task has sessions (before sending and on a 400), promote with and without a parent
- `web/src/components/quests/CompletionControl.test.tsx` — the override confirmation lists open items and sends `override` only on confirm; eligible completion; reopen

## Status

Q1 done (backend, typed client, seed). Q2 done: Main quests, Ambition, the goal quest map, Side quests, Side quest, Inbox, and the task drawer. Today, Plan (then called Calendar), and the drawer's sessions section come with Q3 ([time blocks](time-blocks.md)). Design review pass (2026-12-20): chapters as groups, task weights as percentages, pace, the page head with Next and pace, hover controls and drag, the guided new goal, Add menus, one view per page, One-off tasks, the Inbox File button, and date and estimate chips. The map (2026-12-22): Main quests as a map of streams with a nested table and one details pane; the ambition and goal pages are gone; loose tasks count as one part. Then the light up the line, the card for something reached, warm and cold goals, and starting a task from the map.
