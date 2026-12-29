# Glossary

Every user-facing concept, the word the UI shows, and its name in the code. Decision 3 of the
[November plan](../plans/2026-11-restructure.md#7-decisions-8-nov-2026) applies: until the
navigation discussion picks final names, the UI uses the same words as the API. When a name
changes, change it here, in the UI, and in the API together.

| Concept | Shown in the UI as | In the code / API | Doc |
| ------- | ------------------ | ----------------- | --- |
| Something you measure | Metric | `Metric`, `/metrics` | [trackers and entries](../domain/trackers-and-entries.md) |
| One logged value | Entry | `Entry`, `/entries` | [trackers and entries](../domain/trackers-and-entries.md) |
| How a metric came to exist (never shown as a word; it decides where the metric appears) | "Made for a habit" for habit-made ones | `Metric.origin`: `manual`, `habit`, `screen`, `journal` | [trackers and entries](../domain/trackers-and-entries.md#data-model) |
| What you record / Several values in one day / Which way is better | Yes / no, Count, … / Add up the day, … / More is better, … | `value_type`, `aggregation`, `direction`, labelled in `web/src/lib/labels.ts` | [trackers and entries](../domain/trackers-and-entries.md#screens) |
| Entries written by a device rather than typed | Automatic data | `include_automatic` on `GET /entries` | [history](../domain/history.md) |
| A recurring commitment | Habit | `Habit`, `/habits` | [habits](../domain/habits.md) |
| How often and how a habit is checked, from a given day | Rule ("Every day · You tick it") | `HabitRule` (one version per change), `PATCH /habits/{slug}` with `apply` | [habits](../domain/habits.md#rule-versions) |
| Whether a rule change also re-judges past days | Apply this change: From today / To all past days too | `apply`: `from_today`, `all_days` on `PATCH /habits/{slug}` | [habits](../domain/habits.md#screens) |
| A habit you answer yourself | You tick it | `check: manual` | [habits](../domain/habits.md#concepts) |
| A habit Atlas answers from sleep, screen time, or sessions | From your data | `check: data`, `source`, `threshold`, `value` | [habits](../domain/habits.md#sources) |
| Your answer for one day: a tick, or Done / Not done set by you | Tick, Set by you | `HabitMark` (`result`: `done`, `not_done`), `PUT` / `DELETE /habits/{slug}/days/{day}` | [habits](../domain/habits.md#answering-a-day) |
| Days that do not count for one habit or all of them (holiday, illness) | Freeze | `HabitFreeze`, `/freezes` | [habits](../domain/habits.md#freezes-archive-restore-delete) |
| Hiding a finished habit and bringing it back | Archive / Restore | `archived_at`, `POST /habits/{slug}/archive`, `/restore` | [habits](../domain/habits.md#freezes-archive-restore-delete) |
| Your own note on a habit: working on it now, slipping, or running on its own | Flag: Priority / Watch / Steady | `Habit.flag`, `PUT` / `DELETE /habits/{slug}/flag` | [habits](../domain/habits.md#concepts) |
| A broad direction in life | Ambition | `Ambition`, `/ambitions` | [quests](../domain/quests.md) |
| A concrete outcome you want | Goal | `Goal`, `/goals` | [quests](../domain/quests.md) |
| An important step on the way to a goal | Milestone | `Milestone`, `/milestones` | [quests](../domain/quests.md) |
| A batch of related work, about a week | Chapter | `Chapter`, `/chapters` | [quests](../domain/quests.md) |
| One outcome to achieve | Task | `Task`, `/tasks` | [quests](../domain/quests.md) |
| A goal and everything under it | Main quest | derived: a `Goal` tree, `/views/main-quests` | [quests](../domain/quests.md) |
| Something to get done outside any goal | Side quest | `SideQuest`, `/side-quests`; a standalone `Task` also counts | [quests](../domain/quests.md) |
| A task not yet sorted into a quest | Inbox | derived: no parent and `organized_at` empty, `/views/inbox` | [quests](../domain/quests.md) |
| A task you file on its own, outside any quest | Standalone task | `Task` with no parent and `organized_at` set | [quests](../domain/quests.md) |
| To do / In progress / Done | same | task `status`: `todo`, `in_progress`, `completed` | [quests](../domain/quests.md) |
| Low / Normal / High | same | task `priority` | [quests](../domain/quests.md) |
| How much a part counts toward its parent | Weight (shown as a percentage) | `weight` | [quests](../domain/quests.md) |
| A quest with nothing under it yet | Not broken down yet | `progress: null` | [quests](../domain/quests.md) |
| Marked done while parts are still open | Completed with open items | `completed_with_open_items` | [quests](../domain/quests.md) |
| Sorting an Inbox task into a quest (same task, new place) | Organize… / Move… | `POST /tasks/{id}/organize` | [quests](../domain/quests.md) |
| Making an Inbox task into a new ambition, goal, side quest, milestone, or chapter | Turn into… | `POST /tasks/{id}/promote` | [quests](../domain/quests.md) |
| Something you typed (or said) for Atlas to sort | Capture, Tell Atlas | `capture`, `POST /captures` | [capture](../domain/capture.md) |
| One thing a capture became, waiting for you | Item, To review, Approve | `capture_item` (`proposed`) | [capture](../domain/capture.md) |
| A thought kept with no item | Unlinked note | `note` with no link | [capture](../domain/capture.md) |
| Empty / Not started / In progress / Completed | same | chapter `state`: `empty`, `not_started`, `in_progress`, `completed` | [quests](../domain/quests.md) |
| The task to work on next | Next | `next_action` | [quests](../domain/quests.md) |
| A planned session on Plan | Session (time block) | `TimeBlock`, `/time-blocks` | [time blocks](../domain/time-blocks.md) |
| A habit that helps a quest item along (informational, never counts toward progress) | Supports (no screen yet) | `HabitSupport`, `/habits/{slug}/supports`, `GET /{item}/{id}/habits` | [habits](../domain/habits.md#quest-links) |
| Next tasks with no upcoming session | Next up (Plan's shelf) | `not_scheduled` on `GET /views/plan` | [time blocks](../domain/time-blocks.md) |
| Open tasks with no upcoming session | To plan: Next up and Later (Plan's shelf) | `unscheduled` on `GET /views/plan` | [time blocks](../domain/time-blocks.md) |
| Past work with nothing planned next | Needs a new time (Plan's shelf, Past) | `to_reschedule` on `GET /views/plan` | [time blocks](../domain/time-blocks.md) |
| A Google calendar shown on Plan | Calendar | `calendar_source` | [calendars](../domain/calendars.md) |
| Recording that a session happened (the task stays open) | Session done | `POST /time-blocks/{id}/complete` | [time blocks](../domain/time-blocks.md) |
| Completing the task itself from a session | Outcome achieved | task `status: completed` via `PATCH /tasks/{id}` | [time blocks](../domain/time-blocks.md) |
| A session whose time passed without an answer | Needs an answer (on Home), Unconfirmed (on Plan and in the task's sessions) | derived: `scheduled` after `end_at` | [time blocks](../domain/time-blocks.md) |
| A session whose time came and that was not held | Didn't happen | `TimeBlockStatus.missed`, `POST /time-blocks/{id}/miss` | [time blocks](../domain/time-blocks.md) |
| A session called off ahead of time | Cancel / Cancelled | `TimeBlockStatus.cancelled`, `POST /time-blocks/{id}/cancel` | [time blocks](../domain/time-blocks.md) |
| Done sessions out of those due an answer this week | Sessions kept | `sessions_kept`, `GET /views/week-so-far` | [home](../domain/home.md) |
| One week's numbers against the same days last week | This week | `this_week`, `GET /views/this-week`, `ThisWeekPage` | [this week](../domain/this-week.md) |
| Habits kept this week: min(Done, target) over the targets, across habits | Habits kept | `habits_kept_share` | [home](../domain/home.md) |
| A month or year opened large, with a day's contents | Calendar | `CalendarDialog`, `GET /views/days` | [calendar](../domain/calendar-view.md) |
| One month under the date, to pick a day | Small calendar | `CalendarPreview`, `AsOfControl` | [calendar](../domain/calendar-view.md) |
| Days coloured by how much of one measure they hold | Heat map | `HeatMeasure`, `heatLevel` | [calendar](../domain/calendar-view.md) |
| A cap on all screen time | All screen time | `ScreenBudgetTargetKind.total`, `target_slug: all` | [screen time](../domain/screen-time.md) |
| Total time planned in sessions | Planned time | `planned_minutes` (never "actual effort") | [time blocks](../domain/time-blocks.md) |
| A free-text daily note | Note for today; the past ones are Earlier notes | `journal` metric (origin `journal`), `/journal` | [journal](../domain/journal.md) |
| One night of sleep | Night | `SleepSession`, `/sleep/sessions` | [sleep](../domain/sleep.md) |
| A full-screen space with one calm tool (Clock, Timer, Music, Image) | Focus; each tool is a mode | `FocusPage`, `FocusModeId`, `/focus` | [focus](../domain/focus.md) |
| Deep / Light / REM / Awake | same | `SleepSessionStage.stage` | [sleep](../domain/sleep.md) |
| Time spent in an app | Session | `ScreenSession`, `/screen/sessions` | [screen time](../domain/screen-time.md) |
| A group of apps | Category | `ScreenCategory` | [screen time](../domain/screen-time.md) |
| Good / Bad / Neutral | same | `judgment`: `useful`, `waste`, `neutral` | [screen time](../domain/screen-time.md) |
| A daily limit | Cap | `ScreenBudget`, `/screen/budgets` | [screen time](../domain/screen-time.md) |
| One batch of data from the iPhone | Delivery | `PhoneDelivery`, `POST /phone/deliveries` | [phone](../domain/phone.md) |
| The secret that lets the iPhone add data | Key | `PhoneKey`, `/phone/keys` | [phone](../domain/phone.md) |
| The Health app's export of all your past | Health file | `POST /phone/history` | [phone](../domain/phone.md#the-health-file) |
| Where most of your last 30 days fall | Your usual | `usual` in `/health/view` | [health](../domain/health.md) |
| Minutes your body worked harder than a normal walk | Active minutes | `active_minutes` | [health](../domain/health.md) |
| Something Claude added or changed | What Claude changed | `ClaudeChange`, `/claude/changes` | [Claude](../domain/claude.md) |
| A phone or computer | Device | `ScreenDevice` | [screen time](../domain/screen-time.md) |
| A part of your life | Area | `Area` (table `life_area`), `/areas` | [Prism](../domain/prism.md) |
| That something counts toward an area | Link | `AreaLink`, `/area-links` | [Prism](../domain/prism.md) |
| Some months with their own priorities | Season | `Season`, `/seasons` | [Prism](../domain/prism.md#seasons) |
| All areas as one number | Balance (the index) | `index` in `/views/prism` | [Prism](../domain/prism.md#areas-and-the-index) |
| How charged you are | Energy | `/views/energy` | [Prism](../domain/prism.md#energy) |
| A work in the library | Title | `LibraryTitle` | [library](../domain/library.md) |
| A label on a title | Tag | `LibraryTopic` | [library](../domain/library.md) |
| Everything ever recorded | History | `GET /entries` | [history](../domain/history.md) |
| Viewing the app on a past date | As of | `as_of` / `?on=` | [api conventions](../architecture/api-conventions.md) |

Words that never reach the UI are listed in [ux-writing](ux-writing.md).

## Renamed by the redesign

The [redesign brief](../plans/redesign-brief.md) renamed two things. The labels and addresses
changed with the shell (phase 1), the API and code with phase 5, so the UI word and the API word
are the same again. The old addresses redirect.

| Concept | Name in the UI, API, and code | Was |
| ------- | ----------------------------- | --- |
| Everything watched, read, and heard | Library (`/library`, API `/library/…`, `Library*`, tables `library_*`) | Entertainment |
| The week of planned sessions | Plan (`/quests/plan`, `GET /views/plan`, `PlanPage`) | Calendar |

History is shown as **All entries** (Settings → All entries); the API is `GET /entries` as before.

**Area** no longer groups metrics ([decision 0008](../decisions/0008-areas-removed-metrics-carry-an-origin.md)); the word
now means an area of life in [Prism](../domain/prism.md). **Catalog** is gone
too; metrics are managed in Settings → Metrics and habits on the Habits pages.
