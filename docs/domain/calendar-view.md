# Calendar

## Purpose

The large calendar behind Home's month: move through months and years, colour the days by one
measure to see how they went, and open any day to see what it held. (Google calendars on Plan are
[calendars](calendars.md); planning sessions is [time blocks](time-blocks.md).)

## Concepts

- **Month widget** — Home's month pane ([home](home.md#screens)). Pressing it opens the calendar.
- **Heat map** — each day filled with one colour in five steps, by the measure you pick: Habits,
  Sleep, Screen time, Sessions, or Tasks. Off to start with; the last choice stays on this device.
  Stronger means **more**, never better: a strong Screen time day is a long one.
- **Chosen day** — the day whose contents show beside the calendar. It is not the *As of* day:
  Home changes only when you press **Show Home on this day**.

## Data model

None of its own. It reads sessions, tasks, milestones, habits, sleep, screen time, and library
titles. This device keeps the chosen heat map (`atlas-calendar-heat`: `off`, `habits`, `sleep`,
`screen`, `sessions`, `tasks`).

## Rules and calculations

`src/atlas/services/day_figures.py`. Days are local days in `ATLAS_TZ`.

`day_figures(session, start, end, today, now, habit_data)` gives one `DayFigures` per day, both
ends included, every day listed even when empty. A span is at most 366 days. `today` is the last
day judged: the real one for the calendar, the *As of* day for [this week](this-week.md)'s bars,
which are the same rows. After `today` a day holds only its planned sessions.

| Figure | Rule |
| ------ | ---- |
| `sessions_kept` / `sessions_total` | `sessions_kept` ([home](home.md#rules-and-calculations)) for the sessions starting that day |
| `sessions_planned` | sessions still `scheduled` whose end has not passed |
| `session_minutes` | total length of that day's sessions marked done |
| `tasks_completed` | tasks completed that day and still completed |
| `habits_done` / `habits_total` | `habits_by_day` ([habits](habits.md#day-results-streaks-and-habits-kept)): the day's scheduled, unfrozen habits, among active habits |
| `sleep_minutes` | the night you woke up from that day; empty without one |
| `screen_good` / `screen_neutral` / `screen_bad` | that day's minutes by kind |
| `titles_finished` | library titles finished that day |

`day_detail(session, day, now)` gives one day's figures with the names behind them: habits with
their status (`habits_on`, Morning first, frozen ones included, none after today), sessions in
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

`web/src/components/calendar/`, opened from Home (`MiniMonth.tsx`, and on a phone, which has no
month pane, the button beside the date).

- **Window** (`CalendarDialog.tsx`, `calendar.css`): glass over a dimmed Home, growing out of the
  pane you pressed and shrinking back into it. From lg the calendar is on the left and the chosen
  day on the right; below lg the day is under it and the window scrolls. It opens on the day you
  pressed, or on the day Home shows. Esc, **Close**, or a press outside closes it.
- **Moving**: the arrows step a month or a year, **Today** comes back and chooses today, and a
  sideways swipe turns the page. The page slides the way you move. The arrow keys move the chosen
  day, Page Up and Page Down a month. A month is always six weeks, so nothing changes height.
- **Month** / **Year** (`CalendarGrids.tsx`): Month draws large days, the neighbouring months'
  days faded (press one to go there), today as a bead, the chosen day ringed, and a dot on a day
  with sessions still to come. Year draws twelve small months; a month's name opens it. Below lg a
  day pressed in the year opens its month, so the day's contents are in view.
- **Heat map**: Off, Habits, Sleep, Screen time, Sessions, Tasks. The colour is yours for habits,
  sessions and tasks, blue for sleep and cyan for screen time, as on their cards. In Month each day also shows its number ("6/11",
  "7h 12m"; not on a phone). The line under the calendar sums up the month or year ("7h 32m
  asleep on average, over 20 nights") or reads the day you point at, beside the five steps.
- **Chosen day** (`DayPanel.tsx`): "Yesterday / Mon 21 Dec", then only the parts that hold
  something: Sessions, Habits, Sleep, Screen time, Tasks (done, milestones reached, due), and
  Finished titles. Each heading opens its page on that day. Empty: "Nothing recorded on this day." /
  "Nothing planned for this day yet." **Show Home on this day** sets *As of* and closes.
- **Loading**: Month reads the month with the ones beside it, so a step shows at once. Answers are
  remembered in the tab and read again each time. A failed read says "Couldn't load these days."

## Tests

- `tests/services/test_day_figures.py` — every day listed, session minutes and planned sessions,
  local days, habits up to today only, the longest span, one day in full, a day ahead
- `tests/api/test_views.py` — `GET /views/days`, `GET /views/days/{day}`
- `web/src/lib/calendar.test.ts` — months, spans to load, the five steps, the wording
- `web/src/components/calendar/CalendarDialog.test.tsx` — moving by month and year, the heat map
  and its memory, the chosen day and its links, arrow keys, a failed read
- `web/src/components/home/MiniMonth.test.tsx`, `HomeHero.test.tsx` — opening it from Home

## Status

Implemented. A heat map for a single habit and changing things from the chosen day are not built.
