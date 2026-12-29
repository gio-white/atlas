# Prism

## Purpose

One picture of how your life is going: a figure with a corner per area of life, one index for all of
them, and how charged you are today. It joins what Atlas already collects; nothing is logged for it.
Why it is built this way: [decision 0038](../decisions/0038-prism-areas-seasons-and-energy.md).

## Concepts

- **Area**: a part of your life and a corner of the figure. Atlas starts with Health, Fitness,
  Business, Fun, and Relationships; you can rename, reorder, add, and archive them (3 to 8 in use).
- **Sub-area**: an optional group inside an area, only for detail. It changes no score of the area.
- **Link**: a habit, a goal, or a reading that counts toward an area, with an importance from 1 to 5.
  One thing can count toward several areas, with a different importance in each.
- **Reading**: something your devices send: time asleep, minutes on Bad apps, steps, workout minutes.
- **Focus**: how much an area matters now, 0 (paused) to 5 (main). 3 is normal.
- **Season**: a stretch of days, usually 90, with its own focus for each area. Started from a
  preset, or your own.
- **Index**: the areas' scores as one number, each weighed by its focus. On every screen it is called
  **Balance**; `index` is its name in the API and the code only.
- **Left out**: a habit, goal, or reading you said counts nowhere, so Atlas stops asking about it.
- **Energy**: how charged you are, 0 to 100. Worked out only; you can't set it.

## Data model

Facts only. No score, index, or energy level is stored.

### Area (`life_area`)

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | int | primary key |
| `slug` | str | unique; stays when the name changes |
| `name` | str | |
| `position` | int | the order of the corners |
| `archived_at` | datetime \| None | UTC. It keeps its past |
| `created_at` | datetime | UTC |

### SubArea

`id`, `area_id`, `name` (unique in its area).

### AreaLink

Exactly one of `habit_id`, `goal_id`, and `reading` is set, and each is linked to an area once.
Deleting the habit or goal deletes its links.

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | int | primary key |
| `area_id` | int | |
| `sub_area_id` | int \| None | one of that area's; emptied when it is deleted |
| `habit_id`, `goal_id` | int \| None | |
| `reading` | enum \| None | `asleep_minutes \| bad_app_minutes \| steps \| workout_minutes` |
| `importance` | int | 1 to 5 |
| `target`, `every_days` | float, int \| None | "so much in so many days"; both or neither |
| `created_at` | datetime | UTC |

### LeftOut (`area_left_out`)

`id`, one of `habit_id`, `goal_id`, and `reading` (each at most once), `created_at`. Deleting the habit
or goal deletes it, and so does counting the thing toward an area.

### Season

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | int | primary key |
| `preset` | str \| None | key of the preset it came from; none for your own |
| `name`, `description` | str, str \| None | copied from the preset, so a later change to it changes nothing here |
| `starts_on` | date | unique |
| `days` | int | planned length, 7 to 365 |
| `created_at`, `updated_at` | datetime | UTC |

### SeasonFocus

`id`, `season_id`, `area_id` (unique together), `focus` 0 to 5. An area without a row, such as one
added later, has 3.

## Rules and calculations

`server/src/prism/score.rs` holds the rules as plain functions; `life.rs` reads the facts for them.
The idea behind all of them: **an effect lasts and fades**, so nothing jumps because a week or a
season ends.

### What a thing is asked for

| Thing | Asks for | Unless you set `target` and `every_days`, which can be |
| ----- | -------- | ------ |
| Habit | its own rule, as it was on each day | up to every 365 days |
| Goal | 120 completed session minutes in 7 days, under the goal at any level | up to every 30 days |
| Time asleep | [your sleep goal](habits.md#sleep-goal), as it was on each day | up to every 30 days |
| Bad apps | at most 60 minutes a day | up to every 30 days |
| Steps | 8,000 a day | up to every 30 days |
| Workouts | 150 minutes in 7 days | up to every 30 days |

A day is **closed**, asking nothing, when a habit is frozen or not due, or when its data is missing.
Missing data is left out, never counted as a failure. Workouts are known from the first recorded one on.
Today counts only for what is already in: steps, workouts, and screen time wait for the day to end.

### Things done at least every 30 days

Days are read in turns of `every_days`, going back from the day asked about.

1. A turn is `done ÷ target`, at most 1. For a limit it is 1 within it and `target ÷ done` above it.
   A turn with some closed days asks for less and weighs less, in proportion.
2. Turns are averaged. A turn's weight halves every `max(30, 2 × every_days)` days, over six
   half-lives.
3. There is no score until the first full turn has passed.

### Things done less often

A trip every 90 days is judged by the last time: `100 × (1 − (days since ÷ (2 × every_days))²)`. That
is 100 on the day, 94 halfway, 75 when it is due again, and 0 after two turns: it slips slowly, then
jumps back when you do it again. Something never done has no score for its first turn.

### Extra effort

Doing more than asked adds points on top, so an area can pass 100. How many at most depends on
the area's focus, and the first bit of extra adds the most:

| Focus | 0 | 1 | 2 | 3 | 4 | 5 |
| ----- | - | - | - | - | - | - |
| At most | 0 | 4 | 8 | 15 | 30 | 50 |

`most × (1 − e^(−2 × over))`, times the thing's base from 0 to 1, where `over` is the average share done
above the full target. Limits, sleep, and rare things have no extra.

### Things that ended

A completed goal counts as 100 and its weight halves every 30 days. An archived habit or goal keeps
the score it had and fades the same way. Below 1% of its weight it is gone. When an area has only ended
things left, its score itself fades.

### Areas and the index

- An area's score is the average of its things' scores, weighed by importance (and what is left of
  an ended one). An importance as a percentage is its share of that sum.
- The index is `Σ(focus × score) ÷ Σ focus` over the areas that have a score. An archived area leaves the
  figure from the day it is archived.
- A `change` compares with 30 days before.

### Seasons

- A new season's focus arrives evenly over its first 30 days, starting from what it was.
- Seasons don't overlap: the next one ends the one before early. Days outside every season
  glide back to a focus of 3.
- **Your own season**: choose 1 to 3 main areas; they get 5 and the others 2. `focus` sets single
  areas from 0 to 5, over a preset, the main areas, or all at 3. At least one is above 0.
- `main` on an area's focus means it is above 3.

| Preset | Health | Fitness | Business | Fun | Relationships | An area of yours |
| ------ | - | - | - | - | - | - |
| Winter Arc | 3 | 5 | 5 | 1 | 2 | 2 |
| The Lock-In | 3 | 2 | 5 | 1 | 2 | 1 |
| Glow Up | 5 | 5 | 2 | 2 | 2 | 2 |
| Soft Life | 5 | 2 | 1 | 3 | 5 | 2 |
| Side Quest Season | 3 | 2 | 2 | 5 | 4 | 2 |
| In Balance | 3 | 3 | 3 | 3 | 3 | 3 |

### Links you don't have to make

A new database starts with time asleep (5) and Bad apps (2) in Health, workouts (5) and steps (3) in
Fitness. For every habit, open goal, and reading that counts nowhere yet, Atlas suggests an area from
the words in its name ("Call family" is Relationships), or none when nothing hints at one. `POST
/area-links/suggestions` accepts all that have an area, with importance 3, but for those left out.

### Energy

Each part is 0 to 100 and has a weight. The level is their weighted average; a part without enough data
is left out and named in `missing`. Without last night's sleep there is no level.

| Part | Weight | Score |
| ---- | ------ | ----- |
| Heart rate variability | 30 | 75 at your usual, 15 more or less per standard deviation; higher is better |
| Last night | 25 | time asleep ÷ [your sleep goal](habits.md#sleep-goal) on that day |
| Resting heart rate | 20 | as variability; lower is better |
| Last 7 nights | 15 | average time asleep ÷ the same goal |
| Bedtime | 5 | a point less for each minute off your usual, after the first 15 |
| Recent effort | 5 | steps of the last 3 days; less by the share above your usual |

"Usual" is the 28 days before, with at least 14 known. The weights are a starting point, not a medical
measure.

## API

Conventions: [api-conventions](../architecture/api-conventions.md).

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/areas` | Every area in order, archived ones too, with its sub-areas | implemented |
| `POST` | `/areas` | Add an area (`name`), last in order; 409 beyond 8 | implemented |
| `PATCH` | `/areas/{slug}` | `name`, `position`, `archived`; 409 below 3 or beyond 8 in use | implemented |
| `POST` | `/areas/{slug}/sub-areas` | Add a sub-area (`name`); answers with the area | implemented |
| `PATCH` | `/sub-areas/{sub_area_id}` | Rename it | implemented |
| `DELETE` | `/sub-areas/{sub_area_id}` | Delete it; what was in it stays in the area | implemented |
| `GET` | `/area-links` | Every link, with what it follows when you set no target (`usual`) | implemented |
| `POST` | `/area-links` | `area`, one of `habit` (slug), `goal` (id), `reading`; `importance` (3), `sub_area`, `target`, `every_days` | implemented |
| `PATCH` | `/area-links/{link_id}` | `importance`, `sub_area`, `target`, `every_days` | implemented |
| `DELETE` | `/area-links/{link_id}` | It no longer counts there, past days included | implemented |
| `POST` | `/area-links/left-out` | One of `habit`, `goal`, `reading`: it counts nowhere, and Atlas stops asking; 409 when it counts toward an area | implemented |
| `GET` | `/area-links/suggestions` | What counts nowhere, the area Atlas would choose, and whether you left it out (`left_out`) | implemented |
| `POST` | `/area-links/suggestions` | Link everything that has a suggested area | implemented |
| `GET` | `/season-presets` | The presets, with each area's focus and share | implemented |
| `GET` | `/seasons` | Every season, newest first, as of `as_of` | implemented |
| `POST` | `/seasons` | `preset`, or `name` with `main` (1 to 3 slugs); `focus` (`{slug: 0-5}`), `starts_on` (today), `days` (90), `description` | implemented |
| `PATCH` | `/seasons/{season_id}` | Any of these but the preset | implemented |
| `DELETE` | `/seasons/{season_id}` | Delete it | implemented |
| `GET` | `/views/prism` | The index, the areas, the lowest one, the season, energy, how many things wait for an area (`unlinked`), and `days` (90, 7 to 366) of trend | implemented |
| `GET` | `/views/prism/areas/{slug}` | One area: its links and sub-areas with scores, and its trend | implemented |
| `GET` | `/views/prism/seasons` | The last 8 seasons that started: scores on the first and last day, and the average index | implemented |
| `GET` | `/views/energy` | Today's level with its parts, and `days` (28, 1 to 366) of trend | implemented |

The views take `as_of`.

Code: `server/src/prism/`: `mod.rs` areas, `links.rs`, `seasons.rs`, `presets.rs`, `score.rs` the
rules, `life.rs` what they are worked out from, `energy.rs`, `views.rs`.

## Screens

The section is called Prism (Stats until 27 December 2026). Its first tab is the overview; This week, Sleep, Screen time,
and Health are the others ([navigation](../product/navigation.md)). Everything shown comes from the server; the wording is
in `web/src/lib/prism.ts`. A score is written whole; without one it is "—".

- **The figure** (`Figure.tsx`): a corner per area, in their order, with rings at 25, 50, 75 and 100. What an area does past
  100 is a lighter tint of your colour (`--over`); yellow is Energy's alone. An area without a score has a dashed point and the shape goes past it.
- **Overview** (`/prism`, `PrismPage.tsx`): cards.
  - *Not counted in any area yet*: one line until each thing has an area or is left out. A single thing with
    a suggested area takes one press ("Count it in Fitness"). **Choose where** lists them, each with its suggested area to
    change, or **Doesn’t count**; the ones without an answer stay as they are. Each is added with importance 3. What you
    left out can still be added on Balance.
  - *Balance*: the figure, the index, its change, the lowest area.
  - *The season*: its day, description, time left, focus as shares, and its last day or what comes next; its name opens Season. Without one,
    what a season is. The time left is a ring (`SeasonParts.tsx`): a line a day, clockwise from the top, the days
    gone faint, today in your colour, the days left bright and counted in the middle ("Last day" on the last). Past 90 days a line stands for
    more than one.
  - *Energy*: the level, a word for it, 28 days as bars; a press opens its parts, with a link to Health under them. The word is High from 80, Fair
    from 60, Low under it, then the part below 70 that takes the most points, if any ("Fair, heart rate above
    usual"; against a High it says "though your heart rate is above usual").
  - *Balance over 90 days*, *Sleep* and *Screen time* (Home's own low cards), and *Health*
    (`HealthCard.tsx`): resting heart rate, heart rate variability, and steps of the day shown, or that nothing has arrived yet. The
    Library has its own page and a card on This week.
- **Balance** (`/prism/balance`, `BalancePage.tsx`): the figure with corners to press; the areas as bars to 150 with a mark at
  100, "Main focus" on the season's main ones; the open area (`?area=`, the lowest at first); the last 30 days, 90 days, or
  year (`TrendCard.tsx`) with that area in your colour and your balance in ink; and the last seasons from their first day's index to their last.
  - *The open area*: its share of your balance, how many points are past 100 (what the lighter tint shows), and what counts in it with
    importance, share, and score. Minus and plus change the importance at once; scores follow after the last press,
    for past days too. A row keeps its place while you change it. Its parts (sub-areas) with their scores stand above.
  - *Edit*, on the areas (`AreasDialog.tsx`): add an area, move it in the order, and open one to rename it, change its
    parts, or archive it. The archived ones can be brought back. Each change is saved as you make it; the last three
    areas can't be archived, and a ninth can't be added.
  - *Add*, on the open area (`AddThingDialog.tsx`): everything that doesn't count there, what counts nowhere first.
  - *A thing's name* (`ThingDialog.tsx`): what it is asked for there (the usual, or your own amount and rhythm), its
    part of the area, the other areas it counts in, and **Stop counting in Fun**.
  - *On a phone* a line under the figure names the area you pressed, with its change and share, since the open
    area starts a screen further down; **What counts** goes there.
- **Season** (`/prism/season`, `SeasonPage.tsx`): always from today on, whatever day is chosen. The header then shows
  today and can't be changed here; the page says which day the others stay on, and going back returns to it.
  - *The running one* (`SeasonNow.tsx`): its day, description, time left as on the overview, focus, and last day. **Change** sets its name, length (from today's day
    on), and focus; the one waiting right behind it moves along. **End it** (quiet red in its window) makes yesterday its last day; before
    it has a week, it is deleted.
  - *Six presets*, each with the shape of its focus. The running one is only in the card above, so they are five then; the next one says
    when it starts.
  - *Make your own*: a name and up to three main areas (5, the others 2). **Full control** sets each area from 0 to 5 and the
    length from 30 to 180 days. What is shown is what is sent, as `focus`.
  - *The window* before it starts: **After Winter Arc** queues it for the day after the running one's planned end; **Start
    today** says how many days early that ends the running one. One season waits at a time: a new choice deletes the
    queued one, and starting today deletes one that started today, since two can't share a first day. The window says
    both. Pressing the queued one offers **Don't start it**.

On Home: [Energy and Balance](home.md#screens). On a phone the overview has one card,
**Seven-day averages** (`Averages.tsx`), in place of Energy, Sleep and Screen time: the mean of the last seven days that have a
figure, and the change from the mean of the seven days before ("↑ 12m", "as before", "no earlier week"). Each figure opens the same details as
on Home.

## Tests

- `server/src/prism/score.rs`, `energy.rs`, `links.rs`: the rules, beside the code
- `server/tests/scenarios/prism.jsonl`: every route
- `web/src/lib/prism.test.ts`: the wording, and your own season's focus
- `web/src/pages/prism/prism.test.tsx`: the three pages: what they show, Balance on a phone, counting things, importance, starting, queueing
  and replacing a season
- `web/src/components/prism/Averages.test.tsx`: the averages by date, and against the week before
- `server/src/port.rs` and `demo.rs`: export, import, and the demo year

`cargo atlas seed --year` loads [a made-up year](../architecture/cli.md#demo-data) to look at it with.

## Status

The server part and the screens are implemented. To come: importances suggested from your data; setting
the energy level yourself. A habit's own rule can't be rarer than monthly, so a rarer rhythm is set on
its link.
