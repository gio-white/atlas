# Calendar

## Purpose

The large calendar behind Home's month and behind the date on every page: move through months and years, colour the days by one
measure to see how they went, and open any day to see what it held. (Google calendars on Plan are
[calendars](calendars.md); planning sessions is [time blocks](time-blocks.md).)

## Concepts

- **Month widget** — Home's month pane ([home](home.md#screens)). Pressing it opens the calendar.
- **Small calendar** — one month in miniature under the date in the header (under the clock on
  Home), to pick the *As of* day or open the calendar.
- **Heat map** — each day filled with one colour in five steps, by the measure you pick: Habits,
  Sleep, Screen time, Sessions, or Tasks. Off to start with; the last choice stays on this device.
  Stronger means **more**, never better: a strong Screen time day is a long one.
- **Chosen day** — the day whose contents show beside the calendar. It is not the *As of* day:
  the page behind changes only when you press **Show Habits on this day** (it names the section you
  are in).

## Data model

None of its own. It reads sessions, tasks, milestones, habits, sleep, screen time, and library
titles. This device keeps the chosen heat map (`atlas-calendar-heat`: `off`, `habits`, `sleep`,
`screen`, `sessions`, `tasks`).

## Rules and calculations

`server/src/days.rs`. Days are local days in `ATLAS_TZ`.

`calendar_days` gives one `DayFigures` per day, both
ends included, every day listed even when empty. A span is at most 366 days. `today` is the last
day judged: the real one for the calendar, the *As of* day for [this week](this-week.md)'s bars,
which are the same rows. After `today` a day holds only its planned sessions.

| Figure | Rule |
| ------ | ---- |
| `sessions_kept` / `sessions_total` | `sessions_kept` ([home](home.md#rules-and-calculations)) for the sessions starting that day |
| `sessions_planned` | sessions still `scheduled` whose end has not passed |
| `session_minutes` | total length of that day's sessions marked done |
| `tasks_completed` | tasks completed that day and still completed |
| `habits_done` / `habits_total` | `done_by_day` ([habits](habits.md#day-results-streaks-and-habits-kept)): the day's scheduled, unfrozen habits, among active habits |
| `sleep_minutes` | the night you woke up from that day; empty without one |
| `screen_good` / `screen_neutral` / `screen_bad` | that day's minutes by kind |
| `titles_finished` | library titles finished that day |

`day_detail(session, day, now)` gives one day's figures with the names behind them: habits with
their status (Morning first, frozen ones included, none after today), sessions in
time order without cancelled ones, tasks completed, open tasks due that day, milestones reached,
titles finished, and the night's bedtime and wake time.

**Heat steps** (`MEASURES`, `heatLevel` in `web/src/lib/calendar.ts`) are fixed, so a colour means
the same in every month:

| Measure | Reads | Step 1 | 2 | 3 | 4 | 5 |
| ------- | ----- | ------ | - | - | - | - |
| Habits | done ÷ scheduled | under 25% | 25% | 50% | 75% | all |
| Sleep | minutes asleep | under 5h | 5h | 6h | 7h | 8h or more |
| Screen time | total minutes | under 1h | 1h | 2h | 3h | 4h or more |
| Sessions | minutes in sessions done | under 1h | 1h | 2h | 3h | 4h or more |
| Tasks | tasks completed | 1 | 2 | 3 | 4 | 5 or more |

A day with habits scheduled and none done stays uncoloured but shows "0/6". A day with no habit
scheduled, no night, or no screen time, session, or task has no colour and no number.

## API

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/views/days` | One row of figures per day from `start` to `end` (at most 366 days, else 400) | implemented |
| `GET` | `/views/days/{day}` | One day in full: `figures`, `bed_offset` / `wake_offset`, `habits`, `sessions` (`block`, `title`), `tasks_completed`, `tasks_due`, `milestones_completed`, `titles_finished` | implemented |

## Screens

`web/src/components/calendar/`. The shell holds the one large calendar (`useCalendar` in
`Layout.tsx`), opened from Home's month (`MiniMonth.tsx`) and from the small calendar on any page.
Going to another page or day from it closes it.

- **Small calendar** (`CalendarPreview.tsx`, `MonthGrid` with `compact`): pressing the date
  (`AsOfControl.tsx`) unfolds it under the date. Same days as the large one: today a bead, the
  day the page shows on the chosen day's pill, a dot for sessions to come, and the heat map you last picked, with its
  line under the month ("62% of habits done, over 19 days", or the day you point at). With the heat
  map off the line reads "Press a day to show it on this page." Pressing a day sets *As of* and
  closes it; **Today** goes back to today; the arrows step a month; the arrow keys move over the
  days and Enter picks one. **Open calendar** grows it into the large calendar on the month shown,
  and closing that comes back to the date. Esc or a press outside closes it.

- **Window** (`CalendarDialog.tsx`, `calendar.css`): glass over the dimmed page, growing out of the
  pane you pressed and shrinking back into it. From lg the calendar is on the left and the chosen
  day on the right; below lg the day is under it and the window scrolls. It opens on the day you
  pressed, or on the day the page shows. Esc, **Close**, or a press outside closes it.
- **Moving**: the arrows step a month or a year, **Today** comes back and chooses today, and a
  sideways swipe turns the page. The page slides the way you move. The arrow keys move the chosen
  day, Page Up and Page Down a month. A month is always six weeks, so nothing changes height.
- **Month** / **Year** (`CalendarGrids.tsx`): Month draws large days, the neighbouring months'
  days faded (press one to go there), today as a bead, the chosen day highlighted (below), and a dot on a day
  with sessions still to come. Year draws twelve small months; a month's name opens it. Below lg a
  day pressed in the year opens its month, so the day's contents are in view.
- **Chosen day's highlight**: the warm glass pill of the tabs and switches (`MorphPill`), its number
  in your colour; it glides to the next day you choose in the same month or year. Over a day that
  already has a colour (the heat map, or today in Year) the colour stays and the pill shows as a
  lit edge in your colour, so the heat map still reads right.
- **Heat map**: Off, Habits, Sleep, Screen time, Sessions, Tasks. The colour is yours for habits,
  sessions and tasks, blue for sleep and cyan for screen time, as on their cards. In Month each day also shows its number ("6/11",
  "7h 12m"; not on a phone). The line under the calendar sums up the month or year ("7h 32m
  asleep on average, over 20 nights") or reads the day you point at, beside the five steps.
- **Chosen day** (`DayPanel.tsx`): "Yesterday / Mon 21 Dec", then only the parts that hold
  something: Sessions, Habits, Sleep, Screen time, Tasks (done, milestones reached, due), and
  Finished titles. Each heading opens its page on that day. Empty: "Nothing recorded on this day." /
  "Nothing planned for this day yet." **Show Habits on this day** (**for today** on today; the name
  is the section behind it) sets *As of* there and closes.
- **Loading**: Month reads the month with the ones beside it, so a step shows at once. Answers are
  remembered in the tab and read again each time. A failed read says "Couldn't load these days."

## Tests

Scenarios are whole conversations with the server ([testing](../development/testing.md)).

- `demo` and `habits` scenarios — the calendar's days and one day in full
- `web/src/lib/calendar.test.ts` — months, spans to load, the five steps, the wording
- `web/src/components/calendar/CalendarDialog.test.tsx` — moving by month and year, the heat map
  and its memory, the chosen day and its links, arrow keys, a failed read
- `web/src/components/shell/AsOfControl.test.tsx` — the small calendar: picking a day, today, the
  heat map, arrow keys, growing into the large one
- `web/src/components/home/MiniMonth.test.tsx`, `HomeHero.test.tsx` — opening it from Home

## Status

Implemented. A heat map for a single habit and changing things from the chosen day are not built.
