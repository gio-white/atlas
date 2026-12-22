# Time blocks

## Purpose

Keep scheduling separate from execution. A [task](quests.md) is what you want to achieve; a time
block is when you intend to work toward it. One task can have many blocks. Completing a block
records that a session happened; it never completes the task.

## Concepts

- **Time block** (shown as a session) — a planned interval for one task.
- **Session done** — the block is marked completed. A `todo` task moves to `in_progress`.
- **Outcome achieved** — completing the task itself, a separate explicit action.
- **Cancelled** — the session is called off ahead of time; the row is kept.
- **Didn't happen** (`missed`) — the session's time came and it was not held; the row is kept.
  Unlike a cancelled session it counts as not kept in "Sessions kept" ([home](home.md)).
- **Unconfirmed** (derived) — a block still `scheduled` after its end time.
- **Planned time** (derived) — the sum of the durations of blocks that were neither cancelled nor
  missed; never called actual effort.

## Data model

### `time_block`

| Field               | Type          | Notes                                                    |
| ------------------- | ------------- | -------------------------------------------------------- |
| `id`                | int           | primary key                                              |
| `task_id`           | int           | FK `task`, RESTRICT, indexed                             |
| `start_at`          | datetime      | UTC, indexed                                             |
| `end_at`            | datetime      | UTC                                                      |
| `status`            | enum          | `scheduled \| completed \| cancelled \| missed`          |
| `provider`          | enum          | always `internal`                                                         |
| `external_event_id` | str \| None   | unused; see [sending](calendars.md#sending-sessions)                               |
| `created_at`, `updated_at` | datetime |                                                   |

`CHECK ck_time_block_end_after_start`: `end_at > start_at`. Unique index
`ux_time_block_provider_external_event` on (`provider`, `external_event_id`) where
`external_event_id` is set. Overlapping blocks are allowed.

## Rules and calculations

Pure functions in `src/atlas/domain/quests.py`. Naive datetimes (as SQLite returns them) are
read as UTC (`as_utc`).

- **Window** (`check_block_window`): `end_at` must be after `start_at`.
- **Scheduling** (`check_can_schedule`): a completed task takes no new blocks until it is
  reopened; an archived task takes none.
- **Planned effort** (`planned_minutes`): Σ (`end_at` − `start_at`) in minutes over the
  blocks that hold time (not `cancelled` or `missed`, `TAKES_NO_TIME`) of the non-archived tasks
  under an item, summed up the tree. Shown beside
  the estimate and never called actual effort (brief P6.4).
- **Session done** (`complete_block`): the block becomes `completed`; a `todo` task moves to
  `in_progress` (stamping `started_at`). An `in_progress` or `completed` task is unchanged.
  Nothing else changes (plan D11).
- **Cancel**: the block becomes `cancelled`; the row is kept and the task is unchanged.
- **Didn't happen** (`check_can_miss`): only a `scheduled` block whose start has passed can be
  marked; it becomes `missed`, the row is kept, and the task is unchanged. A block that has not
  started is cancelled instead.
- **Back to planned** (`check_can_reopen`): a done, missed, or cancelled block becomes `scheduled`
  again while its task is open. The task keeps its status.
- **Planning a past session again** (`reschedule_time_block`): in one commit, a `scheduled` block
  that has started becomes `missed` and a new block is created at the new time, so what did not
  happen stays on record and a failure changes nothing.
- **Closing a task frees its time** (`frees_on_close`): completing or archiving a task cancels its
  `scheduled` blocks that have not started. One already under way, or past, is left to be answered.
  Reopening the task does not bring them back ([decision 0028](../decisions/0028-closing-a-task-frees-its-sessions.md)).
- **Time per day** (`_plan_days`): by the local day (`ATLAS_TZ`) a block starts on, Σ minutes of
  the blocks that hold time (`planned_minutes`) and of the done ones (`done_minutes`).
- **Sessions kept** (`sessions_kept`): of the blocks starting in a window that are due an answer
  (done, missed, or unconfirmed), how many are done; cancelled blocks and planned blocks that have
  not ended are left out ([home](home.md#rules-and-calculations)).
- **Unconfirmed** (`is_unconfirmed`): `status = scheduled` and `end_at ≤ now`. Computed, never
  stored (plan D12).
- **Overlap** (`overlapping_ids`): blocks that hold time whose intervals intersect another such
  block. Allowed; the calendar marks them.
- **Needs a new time** (`needs_reschedule`): for an open task with no upcoming session, its last
  session that ended and was not cancelled decides: still `scheduled` → `unconfirmed`, `missed` →
  `missed`. With neither, a due date before today (local, `ATLAS_TZ`) → `overdue`, also after a
  done session. Completed tasks and tasks with an upcoming session never need one.
- **Next action** uses blocks: the open task with the earliest `scheduled` block that has not
  ended comes first ([quests](quests.md#next-action-next_action)).

## API

Times in requests may carry any offset and are stored as UTC; responses are UTC. Errors: unknown
block → 404; unknown, completed, or archived task, or `end_at ≤ start_at` → 400.

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/time-blocks` | List blocks overlapping [`start`, `end`) and/or for `task_id`, oldest first, with `overlaps` | implemented |
| `POST` | `/time-blocks` | Create (`task_id`, `start_at`, `end_at`) | implemented |
| `PATCH` | `/time-blocks/{id}` | Move or resize (`start_at`, `end_at`) | implemented |
| `DELETE` | `/time-blocks/{id}` | Delete a mistaken block (otherwise cancel it) | implemented |
| `POST` | `/time-blocks/{id}/complete` / `/cancel` | Session done (a `todo` task → `in_progress`; never completes the task) / session cancelled | implemented |
| `POST` | `/time-blocks/{id}/miss` | Didn't happen: only for a scheduled block that has started (otherwise 400); the task is unchanged | implemented |
| `POST` | `/time-blocks/{id}/reopen` | Back to planned from done, didn't happen, or cancelled; 400 when already planned or the task is closed | implemented |
| `POST` | `/time-blocks/{id}/reschedule` | Plan a past session again (`start_at`, `end_at`): the old one becomes didn't happen, the new one is returned (201); 400 when it has not started | implemented |
| `GET` | `/views/today` | Today's blocks with task and parent path, unconfirmed blocks, tasks due, and "Up next" (`as_of`) | implemented |
| `GET` | `/views/plan` | Blocks overlapping [`start`, `end`) with task and parent path, overlaps marked; `not_scheduled` (next actions with no upcoming session), `unscheduled` (every open organized task with none), `to_reschedule` (past work that needs a new time), `unconfirmed`, `due`, and `days` | implemented |

A block reads `{id, task_id, start_at, end_at, status, provider, external_event_id, created_at,
updated_at, minutes, unconfirmed, overlaps}`.

**Today** (`today_view`) for the local date `as_of` (default today in `ATLAS_TZ`):

- `blocks` — non-cancelled blocks overlapping that local day, by start, each with its task
  (and the task's `path`).
- `unconfirmed` — every block still `scheduled` after its end, on any day, whose task is not
  archived, oldest first.
- `due_today` — open, non-archived tasks due on or before the date (overdue included), by due
  date.
- `up_next` — the next action of each active goal and side quest (in position order), without
  duplicates and without tasks already on today's timeline.

**Plan** (`plan_view`):

- `blocks` — every block (any status) overlapping [`start`, `end`), by start, each with its
  task; `overlaps` marks non-cancelled blocks that intersect another.
- `not_scheduled` — the same next actions as `up_next` (active goals first, then active side
  quests, each in position order, without duplicates) that have no **upcoming session**: no
  block that is still `scheduled` and ends after now. A session in progress counts as upcoming;
  a past one waiting to be confirmed, a done, cancelled, or didn't-happen one does not. It does
  not depend on [`start`, `end`), so it is the same whichever week is shown.
- `unscheduled` — every task that is organized, not archived, not completed, under ancestors
  that are all active and not archived, with no upcoming session and nothing to reschedule. In
  progress first, then by due date (undated last), priority (high first), and age.
- `to_reschedule` — `{task, reason, block}` for each such task that **needs a new time**
  (`unconfirmed`, `missed`, or `overdue`; `block` is the session that ended, or null when
  overdue), the oldest ended session first, overdue tasks last. Neither list depends on
  [`start`, `end`).
- `unconfirmed` — as in Today: every session waiting for an answer, on any day, oldest first.
- `due` — the tasks that could be in `unscheduled` or already have a session, due on a local day
  of the range, by due date.
- `days` — `{date, planned_minutes, done_minutes}` for every local day of the range.

Service functions (`src/atlas/services/time_blocks.py`):

| Function | Role |
| -------- | ---- |
| `list_time_blocks` / `get_time_block` / `create_time_block` / `update_time_block` / `delete_time_block` | CRUD. Datetimes are converted to UTC before they are stored or compared. |
| `reopen_time_block` / `reschedule_time_block` | Back to planned; a past session planned again. |
| `complete_time_block` / `cancel_time_block` / `miss_time_block` | Session outcome through `complete_block`; the task row changes only when it was `todo`. |
| `today_view` / `plan_view` | Execution read models (`src/atlas/services/quest_views.py`). |

## Screens

Shown to people as **sessions**. Every screen shows what the API returns: unconfirmed, overlaps,
and planned time are never worked out in the browser. Local ↔ UTC conversion happens in one
place, `localToUtc` / `utcToLocal` in `web/src/lib/timeBlocks.ts`; times read as "09:05"
(24-hour, browser-local). The app's one accent (the theme's `accent`, [design system](../product/design-system.md#colour)) is used for borders, icons, the now line, and today's date pill; the rest
stays neutral, and Unconfirmed keeps the warning colour. A task is drawn as
a round checkbox (empty for To do, dashed for In progress, checked for Done); a side quest path
starts with a scroll icon, a goal path with a flag, an ambition path with a compass.

**Today** is part of Home ([home](home.md#screens)); the quest Today page is gone and `/today`
redirects to `/`. Home reads `GET /views/today?as_of=` for the shell date (`?on=`), and its
session blocks are `web/src/components/home/QuestBlocks.tsx`.

- **To confirm** (only when there are any): every block from `unconfirmed`, with its day and
  time, task, and parent path. Each has **Session done** and **Didn't happen**
  (`POST /time-blocks/{id}/miss`). There is no Outcome achieved here.
- **Today**: the `blocks` timeline. Each row shows start and end time, task title,
  the parent path ("Ambition › Goal › Milestone › Chapter", ancestors only), and the planned
  length. Two control groups, set apart by a divider:
  - **Session done** (`POST /time-blocks/{id}/complete`), with **Edit** and, beside it, **Cancel**
    for a session that has not started or **Didn't happen** for one that has (`hasStarted` in
    `web/src/lib/timeBlocks.ts`).
    The status line says the task stays open. It never calls the task endpoint.
  - **Outcome achieved** (`PATCH /tasks/{id}` with `status: completed`). The first time, a
    dialog ("Complete the task?") explains the difference; confirming stores
    `atlas.quests.outcomeConfirmed` in `localStorage`, and later presses act at once. It never
    calls the block endpoint.

  Once the session is done, its row shows "Session done" as text; once marked, "Didn't happen". Once the task is done, it
  shows "Outcome achieved". On the current day a **Now** line sits before the first block that
  has not started.
- `due_today` and `up_next` are still returned, but Home no longer shows them (Due today and
  Up next were dropped from Home in December 2026 as repeating Quests).
- **Plan a session** opens the dialog with the task picker.

**Plan** (`/quests/plan`: `PlanPage.tsx` + `components/quests/time/PlanGrid.tsx`,
`PlanShelf.tsx`, `usePlanPointer.ts`) reads `GET /views/plan` for the local Monday 00:00 to the next
Monday 00:00, converted to UTC. The tasks to place sit beside the calendar and both fit the window
from 1024 px; below that the tasks are a row above it.

- **Days shown.** The days follow the shell date (`?on=`): its **Week**, or that **Day** alone. The
  choice is kept on the device (`atlas.plan.span`); a phone starts on Day. The arrows move by a week
  or a day, **Today** removes `on`. In Day, a strip of the week sits above the grid: each day's date
  and line, to pick or to rest a dragged task on (it opens after 350 ms).
- **Toolbar**: the time planned and done in the days shown (`days`), calendar toggles, **Calendars**,
  and **Plan a session**.
- **Grid**: 24 hour rows (52 px each). It opens scrolled to the hour before now (other days: the hour
  before their first session, else 7:00) when the days change, and on narrow screens sideways to
  today. The past, and the hours outside the planning hours, are shaded. A now line on today moves
  by itself (`lib/useNow.ts`).
- **Day headers**: date, planned time, and a line with one piece per session, as wide as it is long,
  full once done, in the warning colour while unconfirmed. Below: tasks **due** that day (a flag;
  press to plan a session) and all-day events, two, then "+n more".
- **Sessions** are drawn at their clock time, clipped to the day (also right on the days that change
  to and from summer time); one across midnight shows in both days. Each is in the colour of the
  goal or side quest it serves (`rootColour`), accent for anything else.
  - Planned: filled. Done: faint, with a check. Unconfirmed: warning rim and tint, with **Session
    done** and **Didn't happen** buttons on it (on hover when it is short; not on touch, where Past has them).
  - Didn't happen and Cancelled: dashed and grey; cancelled ones struck through and shown only
    with **Show cancelled sessions** (in Calendars).
  - Overlapping (`overlaps`): a warning outline and a layers icon, side by side in lanes.
- **Shelf** (`PlanShelf.tsx`), two lists:
  - **To plan**: **Next up** (`not_scheduled`), then **Later** (the rest of `unscheduled`), with a
    search field from eight tasks on a wide screen.
  - **Past**: **Did it happen?** (`unconfirmed` whose task needs no new time) with **It happened**
    and **It didn't**, then **Needs a new time** (`to_reschedule`) with why, and **It happened** when
    it was never confirmed.
  - Each task shows its parent, the length a session would have, its due date, and a button with the
    **next free time** it fits in, which plans it there.
- **Free time** (`lib/freeTime.ts`): the gaps between sessions that hold time and the timed events of
  the calendars shown, inside the **planning hours** (08:00–21:00, changed in Calendars, kept as
  `atlas.plan.hours`), from the next quarter hour, up to 14 days ahead. While a task is dragged or
  chosen, the gaps long enough for it light up. A suggestion only: any time can be used.
- **Placing a task** (`lib/planDrag.ts`): drag it onto a day, or press it and then a time (Escape or
  **Cancel** calls it off; **Choose a time…** opens the dialog). The session lasts the estimate less
  what is already planned (the whole estimate when that is used up), rounded up to 15 minutes,
  between 15 minutes and 4 hours; 60 minutes without an estimate. It always ends within its day.
- **Dragging** (`usePlanPointer.ts`) uses pointer events, so mouse and touch behave alike: a mouse
  drags after 4 px, a finger after a 260 ms hold (a swipe still scrolls). It snaps to 15 minutes,
  keeps hold of a session where it was picked up, scrolls near the grid's edges, and the preview
  shows the times and what it **Overlaps**, calendar events included. Escape cancels.
- **Changing a session**: only a planned one. Drag it to move it (its length is kept); drag its
  lower edge to change the length; or focus it and press Alt with the arrows (15 minutes, or a
  day). Dragging an unconfirmed session to a time ahead plans it again (`/reschedule`).
- **New session on empty time**: click an hour (:30 in its lower half), or drag over the time with a
  mouse; the dialog opens with those times.
- **Answers at once**: a change is drawn before the API replies, then read back. Each shows a note
  with **Undo** for 8 seconds, which restores everything it did (also the old session's answer, and
  a task that Session done had started). The note adds what is worth knowing: placed **in the past**
  (with **It happened**), or **after its due date**. After Session done it offers **Task finished
  too**.
- **Kept current**: the page reads again when the tab comes back, and when tasks or voice captures
  change elsewhere in the app. **Open task** in the dialog opens the task drawer over the Plan.
- **Calendars** (`CalendarPicker.tsx`): toggle chips for **Atlas sessions** (`localStorage`,
  `atlas.plan.showSessions`) and each [Google calendar](calendars.md) in its colour. The dialog also
  has the planning hours and Show cancelled sessions. Events sit behind sessions, quieter, and
  cannot be moved.

**Time-block dialog** (`components/quests/time/TimeBlockDialog.tsx`), shared by Home, Plan, and
the task's sessions:

- Inputs: **Date**, **From**, and **To**, as local inputs.
- A session sits within one local day, up to and including the midnight that closes it (To 00:00).
  A new one defaults to the next half hour for 60 minutes. One that already runs past midnight
  can be edited and says "ends the next day".
- Changing **From** moves the session: To follows, keeping the length. **15m** to **2h** buttons set
  the length.
- Shows "Duration: 1h 30m". Shows "The end time must be after the start time." (and does not
  save) when To ≤ From.
- **New session:** search over organized, open tasks from `GET /tasks`, leaving out Inbox,
  completed, and archived tasks, or use the fixed task it was opened for. Saves with
  `POST /time-blocks`.
- **Edit:** **Save time** (`PATCH`). For a scheduled block, also **Session done** and **Cancel
  session** (**Didn't happen** once it has started). For an answered or cancelled one, **Back to planned**
  (`/reopen`). **Delete** asks again ("Delete for good"), since cancelling keeps a record.
- API errors show inside the dialog.

**Task sessions** (`components/quests/time/TaskTimeBlocks.tsx`, props
`{ taskId, onChanged? }`): reads `GET /tasks/{id}`.

- Shows "2h 30m planned · estimate 3h" from `planned_minutes` and `estimate_minutes`.
- Lists the task's blocks (day, time range, status or Unconfirmed, length) with Done, Cancel
  (or Didn't happen once it has started), and Edit.
- **Schedule** opens the dialog for the task. It is disabled for a completed task ("Reopen the
  task to plan more sessions.").
- Shown in the task drawer for every organized task: it is the drawer's default sessions
  section (`sessionsSection` in `web/src/components/quests/TaskDrawer.tsx`); Inbox tasks show no
  sessions section.

## Tests

- `tests/domain/test_quests.py` — planned effort, unconfirmed, session done (criterion 14), overlap, missed blocks hold no time, only a started planned session can be missed, sessions kept
- `tests/services/test_time_blocks.py` — CRUD, UTC conversion, session done, cancel, and didn't happen (kept apart from cancel), overlaps, Today (local day, unconfirmed, due, up next), Plan, Not scheduled yet (a past, cancelled, or missing session leaves a task on it; a session in progress takes it off)
- `tests/api/test_quests.py` — time block endpoints (including `/miss`), Today, Plan
- `tests/db/test_quest_schema.py` — `end_at > start_at`, unique external event per provider
- `web/src/lib/timeBlocks.test.ts` — local ↔ UTC (pinned to Europe/Copenhagen, both offsets), window validation, Monday weeks and their UTC range, day placement and midnight clipping, lanes, defaults, path label, the Outcome achieved memory
- `web/src/components/quests/time/execution.test.tsx` (jsdom):
  - Home's sessions: time range and path; Session done calls only the block endpoint; Outcome achieved confirms the first time, then calls only the task update; a session to confirm resolves as done or as didn't happen (never cancel).
  - Plan grid: a block in the right day column at the right hour; cancelled hidden by the toggle; overlaps marked; an empty slot opens with its date and hour.
  - Dialog: validation; create and edit in UTC; the picker leaves out Inbox and completed tasks.
  - Task sessions: planned versus estimate, Session done, no scheduling for a completed task.
- `tests/domain/test_reschedule.py` — needs a new time: unconfirmed, missed, overdue, upcoming and running sessions, cancelled and done sessions, completed tasks
- `tests/services/test_time_blocks.py` — Plan's `unscheduled` (organized, open, under active parents, ordered) and `to_reschedule` (reasons and order)
- `web/src/pages/quests/PlanPage.test.tsx` (jsdom) — the shelf's lists; answering a past session, and planning it again with an Undo that restores it; drag a task onto a day (snapped, estimate length, Undo), Escape, tap then a time; move a session (length kept, overlap named), resize it, Alt and arrows; due tasks; Google events drawn and hidden with their calendar; the setup steps
- `web/src/lib/freeTime.test.ts` — gaps within the planning hours, none in the past, the next one long enough
- `web/src/lib/planDrag.test.ts` — session length, placing, moving, and resizing inside a day

## Status

Implemented: backend, typed client, and seed (Q1); the time-block dialog, Plan, and the task
sessions section (Q3). Today moved into Home and "Didn't happen" became its own status with the
redesign brief's phase 3; phase 5 renamed Calendar to Plan in the API and code and added Not scheduled yet. December 2026:
the tray (Next up, Unscheduled, Needs a new time), drag and tap to place, moving sessions by
drag, Google Calendar beside sessions, and the header stacking fix (headers no longer covered by
sessions when scrolling). 22 December 2026: the shelf beside the calendar, pointer dragging,
resizing, free times, Day view, due tasks, day totals, Back to planned, and freeing a closed task's
time. `TaskTimeBlocks` is the task drawer's sessions section.
