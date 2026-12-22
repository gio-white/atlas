# Home

## Purpose

The single daily entry point, at `/`: what to do today, and where you stand. It merged the old
Home dashboard and the quest Today page ([redesign brief](../plans/redesign-brief.md) §5, phase 3),
and since December 2026 follows Giorgio's Cadence sketch: a hero with the time and the focus
tools, then a bento grid of cards, each a doorway into its section.

## Concepts

- **Block** — one self-contained part of Home. Each reads its own source and fails on its own:
  a block whose request fails says "Couldn't load this right now." and the rest still show.
- **Hero** — the top of Home, kept short so the cards' figures show on the first screen: a
  glass bento of three panes (the time, the date (also the *As of* picker) and a line for the
  day; the month; the orb), the focus tools, over a background you choose. Its settings stay on
  this device.
- **Orb** — a liquid glass orb in the hero that moves with sound: with a sound you pick, and
  with your voice while the header's **Speak** listens or answers; pressing it starts Speak. A
  small one floats on every page (**Floating orb**, below). Sound is only measured as levels in
  the browser; nothing is recorded, kept, or sent.
- **This week so far** — four numbers for the local Monday up to the end of the *As of* day,
  computed when Home loads and never stored.

## Data model

Home stores nothing on the server. On this device it keeps the hero background choice
(`atlas-home-background`: `dusk`, `sea`, `night`, `own`, or `plain`; default `dusk`) and your own
photo, shrunk to at most 2560px, in IndexedDB (database `atlas-focus`, store `images`, key
`home`; `web/src/lib/focusImageStore.ts`), and the orb's settings (`atlas-sphere`, the key kept from the point sphere it replaced, JSON:
`show` `everywhere` (default) | `home` | `off` (an older `on: false` reads as `off`), `source` `atlas` | `input` |
`share` (default atlas), and the last picked input's `deviceId`; `web/src/lib/homeSphere.ts`), and where the floating orb sits (`atlas-orb-place`, JSON `x` and `y`,
each 0 to 1 of the room it can move in; `web/src/lib/orbPlace.ts`). It reads sessions, tasks, habits, sleep, screen time, and the
library and challenges through their own endpoints (`GET /views/challenges`), plus
`GET /views/week-so-far`.

## Rules and calculations

`week_so_far` (`src/atlas/services/week.py`) returns, for the week from the local Monday to the
end of `as_of`, four of the numbers of Stats → This week (`week_numbers`,
[this week](this-week.md)), each by reusing its section's own calculation:

- **Sessions kept** — `sessions_kept` in `src/atlas/domain/quests.py`. Of the sessions starting
  in the week that are due an answer, how many were done. Due an answer: done, didn't happen
  (`missed`), or still planned after its end (unconfirmed). Cancelled sessions are left out, and
  so is a planned session that has not ended yet; a session marked done before its end counts as
  kept at once. With nothing due the number reads "—". Looking at a past *As of* day, "now" is
  the end of that day, so later answers do not count.
- **Habits kept** — `habits_kept` in `src/atlas/services/habit_views.py`: across active habits,
  min(Done, target) over the target from Monday to `as_of` (`habits_kept` / `habits_judged`). A
  daily habit counts finished days, and today once it is Done; a weekly or monthly habit counts the
  whole target of its period. With no target the number reads "—"
  ([habits](habits.md#day-results-streaks-and-habits-kept)).
- **Sleep, average** — `average_asleep` of the sleep view over the days from Monday to `as_of`
  ([sleep](sleep.md)): nights without data are left out.
- **Screen score** — the week's score from the screen dashboard ([screen time](screen-time.md)).

## API

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/views/week-so-far` | This week so far: `sessions_kept` / `sessions_total`, `habits_kept` / `habits_judged` / `habits_kept_share`, `sleep_average_minutes` / `sleep_nights`, `screen_score`, and `week_start` (`as_of`) | implemented |

Home also calls `GET /views/today`, `GET /views/plan` (the shown week), `GET /views/habits/day`,
`GET /freezes`, `GET /habits`, `GET /views/main-quests`, `GET /sleep/view`
(`days` from the Monday four weeks before the *As of* week through the *As of* day, 29–35),
`GET /screen/dashboard?period=day`, and `GET /screen/daily` once (from the Monday four weeks
before the *As of* week through the *As of* day, for the Screen time bars in both views), and the
write endpoints of the controls it reuses (session, a habit's day and freezes, and
`PATCH /tasks/{id}` to tick off a goal's next step).

## Screens

`web/src/pages/HomePage.tsx`; cards in `web/src/components/home/`, the hero in `HomeHero.tsx`
with its settings in `web/src/lib/homeHero.ts`. The background you pick fills the whole screen and
stays put while you scroll; the hero and the cards float over it, and the header floats over the
hero with no bar behind it. On Home the header holds only **Style**, **Speak** and **Add**: the
date (*As of*) sits under the clock, and the focus tools replace the header's **Focus**, so each
appears once.

**Hero** (`HomeHero.tsx`), full width under the header:

- **Layout** (since 21 December 2026, Giorgio's Liquid Glass bento): three glass panes in one
  row from lg, 1.6 : 1 : 1, gap 16px: the clock pane, the month, the orb. From md the clock pane
  spans the row and the month and orb sit side by side under it; on phones the month is left out
  and the orb pane is a short row (orb beside its player), so Sleep still starts near the first
  screen. With the orb off (Settings → Appearance → **Orb**) the clock pane and the month
  share the row. Panes are 19rem tall from md, so nothing moves as the time or sound changes.
  Content fills the screen, 24px from its left edge (16px on phones), with room on the right for
  the focus tools. The hero, the cards, and the header share that edge.
- **Panes** (`heroBento.css`, `.hero-pane`, on the shared glass tokens): the corners of every card (32px), blur 24px
  with saturation 140%, the panel tint (`--glass-panel-tint`, about `rgba(28, 30, 36, 0.58)` in
  dark), a 1px specular rim (`--glass-rim-top` / `--glass-rim-bottom`: white 18% along the top,
  6% along the bottom in dark, drawn as inset shadows so it adds no size), a short glint in the
  middle of the top edge, and a soft drop shadow. The clock pane has a faint warm light pool in
  its top-left corner. With Solid cards (Settings → Appearance) the panes do not blur.
- **Clock pane**: "Good evening, Alex" (the page's `h1`, ink at 70%), the time on the shared clock
  face (flip cards by default, [design system](../product/design-system.md#clock-face); 24-hour on
  every device, turning over each minute) at 52px on phones, 72px from md and 84px
  from xl, on translucent glass tiles (`tone="glass"`: white at 17 → 8% in dark, a crisp split
  line), then the date and the line of the day. The date is the *As of* control (`AsOfControl`
  with `variant="hero"`): a frosted pill with a calendar icon, "Monday, 21 December 2026", the
  same format as the header on other pages; pressing it opens the
  [small calendar](calendar-view.md#screens), and on another day
  it reads "As of 15 Dec 2026" with **Back to today**. The line of the day is one of a fixed list
  of short lines, the same all day and the next one tomorrow (`lineOfTheDay`), set large and bold.
  The time is always now, also on another *As of* day.
- **Month pane** (`MiniMonth.tsx`): the month of the day Home shows, "DECEMBER 2026" in tracked
  capitals, then Monday-first weeks, always six rows so it keeps one height. Today is a glossy
  glass bead in your colour (the shared `.bead`, with a warm glow, `aria-current="date"`);
  the day Home shows, when it is not today, has a thin ring. Pressing the pane opens the large
  [calendar](calendar-view.md): on the day you press, or on the day Home shows from the heading
  (which has an expand icon) and anywhere else. A day lifts a little on hover and dips on press.
  A phone has no month pane; there the date's small calendar opens the same one. To show
  Home as of another day, use the date under the clock, or **Show Home on this day** in the
  calendar.
- **Orb pane** (`HeroOrb.tsx`; the orb is `components/orb/LiveOrb.tsx`, drawing in `components/orb/GlassOrb.tsx`,
  numbers in `lib/glassOrb.ts`, the sound in `lib/orbPlayer.ts`): a liquid
  glass orb drawn on a 2D canvas (no WebGL, no extra chunk; it replaced the three.js point sphere,
  [decision 0025](../decisions/0025-canvas-glass-orb.md)), with a player under it. The orb is a
  tinted glass body lit in its main colour on one side and a counter colour on the other, three
  ribbons of fine strands turning slowly inside (each follows one part of the sound: low, mid,
  high), a halo, a darker edge for thickness, and a specular highlight with a bright rim.
  - **States**: resting, your colour greyed with slate (`brandTones` in `lib/brand.ts`), breathing 1.0 → 1.03 over 5 s.
    With a sound playing, your colour, growing with the volume
    (1 + level × 0.18), its ribbons turning and rippling faster. While the header's **Speak**
    listens, cyan-blue (#38BDF8, the Speak colour), leaning in a little and quickening and growing
    with your voice; while Atlas works, violet; then green, amber or red with the result. Colours
    cross-fade over about half a second (`orbState`, `orbTones`, `orbScale`, `orbPace`,
    `orbGlow`).
  - **Sound**: one 256-point analyser (`SphereListener`): its RMS each frame on a decibel scale
    (−50 dBFS is silence, −6 dBFS full; `loudness`), smoothed so it swells in ~60 ms and settles
    in ~350 ms (`LevelFollower`), and three log bands from 80 Hz to 8 kHz (`spectrumBands`) for
    the ribbons. Voice uses the capture's input level and the same three bands of your voice
    (`voiceLevel`, `voiceSpectrum`).
  - **Pointer**: pointing at the orb or dragging across it leans its highlight toward the pointer
    (eased, ~0.2 s); it drifts back when the pointer leaves. **Pressing the orb** starts Speak, or
    sends what you said while it listens (`toggleVoice`); it is a button named "Talk to Atlas" /
    "Send what you said", and it dips slightly on press.
  - **Player**: a frosted pill under the orb, one width so nothing moves: a glowing peach play /
    pause button, the sound's name, which opens a menu: the four Atlas sounds (Rain, Waves, Deep
    noise, White noise, the same as Focus → Music, sharing its last sound and volume; White noise
    when none was picked), **An input…** and **A tab or screen…**, and five small live waveform
    bars that follow the same level and bands as the orb. Picking one starts it. An input opens
    **Follow an input**, the list of audio inputs (names show once one is allowed), with a note
    to pick a loopback (Stereo Mix on Windows, "Monitor of …" on Linux, a virtual cable on a Mac)
    to follow what the computer plays. A tab or screen asks the browser to share one with its
    audio; the picture is dropped at once, and with no audio it says "Nothing to hear: turn on
    “Share audio” when you pick." A refused permission says "Couldn’t get that sound. Check the
    browser’s permission." Ending the share stops it. Inputs and shares are only measured, never
    played back; Atlas sounds play to the speakers. While Speak listens, works, or shows its
    result, the pill shows what it is doing instead: "Listening…", "Working on it…",
    then "Done. It’s in the Inbox", "Kept in the Inbox" or "That didn’t work".
  - **Cost**: the canvas's pixel ratio is capped at 2; it draws nothing while the tab is hidden
    (`visibilityState`) or the orb is off screen. The orb, ribbons and bars are written straight
    from the frame loop, never through React.
  - **Less motion** (on Windows, Animation effects off): the orb does not breathe or zoom much
    (a third of the growth); its ribbons keep drifting at a third of the pace and it shows life by
    a slow opacity pulse of its glow. It never freezes (Giorgio's Windows PC has this on).
- **Floating orb** (`components/orb/FloatingOrb.tsx`, on every page but Focus): the same orb at
  56px, floating over the page, in the bottom right corner until you move it.
  - **Moving it**: drag it anywhere, or press Shift and an arrow key. It stays where you leave it,
    on this device, in the same part of the screen when the window changes. Dropped within 48px of
    a side it slides against it; it never rests on the header or the dock (`settle`,
    `placeToPoint`). **Back to the corner** in its menu undoes a move.
  - **Pressing it** opens a menu: **Talk to Atlas**, **Start a focus timer** (25 minutes),
    **Open Focus**, and the four sounds (press the playing one to stop it). A press that moves more
    than 6px is a drag and opens nothing. While Atlas listens, a press sends what you said.
  - **One player**: the large orb, the floating orb and Focus → Music share it, so a sound carries
    on from page to page. When the orb is not on every page, leaving Home or Focus stops the sound,
    since nothing else on the page could.
  - On Home it stays too, beside the large orb: both show the same sound and voice.
  - **Setting**: Settings → Appearance → **Orb**: Every page, Home only, or Off.
  - **Cost**: at rest it draws 20 frames a second; with sound or voice, every frame.
- **Scrolled down**: once the time has scrolled off the top of the screen, the time stays in
  view without covering a card: from lg as a small glass tile above the focus tools at the right
  edge; below lg in a compact glass bar at the top centre (28px), with the focus tools beside it
  as icons. The bar fades (and slides) in and out (`useScrolledPast`, an
  IntersectionObserver on the hero's time); hidden, it is inert.
- **Focus tools** (`FocusTools.tsx`): one liquid glass rail with a tile per tool, **Clock**,
  **Timer**, **Music**, **Image**. From lg it is centred in the 96px kept free at the right edge,
  vertically centred, and fixed there: it never moves as you scroll. Below lg it is a row under the
  hero. Corners are concentric: 16px tiles, 6px of padding, a 22px rail. With a mouse the tiles are
  44px squares with only the icon; a soft highlight glides to the tile you point at or tab to and
  its name slides out to the left, over the page, so the rail keeps its size. On touch and below lg
  the name sits under the icon. A press sinks the tile. Each opens `/focus?mode=…` in that tool and
  asks for full screen in the same tap, like the header's Focus button on other pages
  ([focus](focus.md)). The tool used last has its icon in the accent.
- Behind everything, the background, under a light veil of the canvas colour so text stays
  readable. **Style** in the header (a palette icon, Home only; `StyleButton.tsx`) opens **Home background**: the three focus scenes (Dusk,
  Sea, Night), **Yours** once you have a photo, and **Plain** (no picture), each as a thumbnail;
  **Use your own photo** (or **Replace your photo**) and **Remove your photo**. A photo that
  cannot be read says "Couldn't use that image. Try a JPEG or PNG." Removing your photo while it
  is shown goes back to Dusk.

**Cards**, in a grid. First your day at a glance, **Sleep**, **Screen time**, **This week**, and
**Habits**: one column on a phone; from `md` Sleep and Screen time are wide and stacked one above
the other, with This week and Habits side by side under them; from `xl` three columns (widths
1.3 : 1.35 : 1.05), Sleep over Screen time on the left and This week and Habits each as tall as
the two stacked cards. Then To confirm, the Challenge event card while one
runs, and Quests, each full width. Each card is a pane of liquid glass over the background
(`HomeBlock`, [design system](../product/design-system.md#liquid-glass)),
with no drawn edge; solid surfaces inside it, such as a session row, turn translucent and lose
their outline. Every card has an icon and a title (one line), which links into its section where
there is one, and a small chip on the right. In reading order (the order on a phone):

- **Card sizes** from `xl`: there are two rows of one fixed height (14rem each).
  Sleep and Screen time fill one row each; This week and Habits span both. Once a Sleep or
  Screen time card is at least 20rem wide inside (from `md`), its figure, with the change on
  one line under the caption and Screen time's legend under that, sits on the left (11rem) and
  the bars (4.5rem tall, 4rem on a phone) fill the rest beside it. This week's sessions and
  the Habits list scroll inside, the last rows fading at the bottom edge (`.scroll-fade`), so no
  card grows, shrinks, or pushes another. Below `xl` each card has its natural height.

1. **Sleep** (blue; `StatusBlocks.tsx`) — a **Day / Week** switch in the heading (one device
   setting per card, `atlas.home.view.sleep`; Day until you choose; `web/src/lib/homeWeeks.ts`).
   Both views share one box (`StableSwap`), so the card is as tall as its taller view and
   switching never moves the card below (Screen time does the same).
   - **Sleep goal** (`sleepGoal`): the value of an active "time asleep, at least" habit, else 7h.
     A dashed line crosses the bars at the goal, labelled "7h goal" under it at the right; every bar is
     blue, sleep's tone, also under the goal: the line shows which nights fell short. The bars scale to at least 9h.
   - *Day*: time asleep last night (caption "Last night"), the change from the night before
     ("↑ 32m / vs. night before", "Same"), and a bar per night for the seven days ending on the
     *As of* day, that day in the brighter tone; a past day without data shows a dash in its
     empty track. Each bar
     is labelled "Tue: 7h 13m" / "Tue: no data" for screen readers. Empty: "No sleep data for
     last night."
   - *Week*: this week's average night (caption "Average of 3 nights this week"), the change from
     last week's average ("vs. last week"), and a bar per week for the five calendar weeks
     (Monday to Sunday) ending with the *As of* week, that week in the brighter tone. Each bar is
     named by its span on two lines ("23–29" over "Nov", "30–6" over "Nov–Dec") and labelled
     "23–29 Nov: 7h 2m average" / "no data" for screen readers. Empty: "No sleep data this week
     yet."
   - **Week average**: the mean of `asleep_minutes` over the nights in that week, up to the *As
     of* day, that have data. A night without data is left out, never counted as zero (the
     same rule as **Sleep, average** above). A week with no nights has no average and an empty
     track.

   - **Details** (`SleepDetails` in `StatusDetails.tsx`): the expand button at the right of the
     heading ("Sleep details"), or a press anywhere on the card's body, opens a window. *Last
     night*: Asleep (red under the goal, with the change from the night before), In bed, Went to
     bed, Woke up, and the night's stages as one bar with each stage's minutes. *Last 7 nights*
     and *Weekly average*: the card's two sets of bars, taller, each bar's value above it (from
     `sm`), with "Goal met 5 of 6 nights" and the seven nights' average. *Rhythm*, over every
     night the card reads ("Since 23 Nov"): usual bedtime and wake time with their spread and
     how steady they are (as on Stats → Sleep), the average night, and the goal. At the bottom
     **Open Sleep** goes to Stats → Sleep. The window is built only while open.

   Links to Stats → Sleep. Display-only, like Sleep.
2. **Screen time** (cyan) — the same **Day / Week** switch (`atlas.home.view.screen`).
   - *Day*: today's total (caption "Today · most: Instagram 48m", the app used most today,
     `topAppLabel`; just "Today" with none), then "of 3h / daily cap" while an active daily cap
     on all screen time exists, else the change from yesterday ("↓ 42m / vs. yesterday"). Then the
     last seven days as bars split into Good, Neutral, and Bad (`data-good` / `data-neutral` /
     `data-bad`) with a legend; a past day without data shows a dash.
   - **Limit** (`screenLimit`): an active daily cap on all screen time, else an active "screen
     time, at most" habit. In the Day view a dashed line crosses the bars at it ("3h limit"), and
     the total is red once over it. With neither there is no line. Empty: "No screen time data
     yet today."
   - *Week*: this week's average day (caption "Average of 4 days this week"), the change from
     last week's average ("vs. last week"; the daily cap is not shown), and the five weeks as
     bars named like Sleep's, each split into the average Good, Neutral, and Bad minutes.
     Empty: "No screen time data this week yet."
   - **Week average**: the mean of each day's total (and of its Good, Neutral, and Bad minutes)
     over the days in that week, up to the *As of* day, with any screen time. Days with none
     are left out. This differs from the Stats dashboard's `daily_average`, which divides by
     every elapsed day.
   - **Details** (`ScreenDetails`): the same expand button ("Screen time details") or a press on
     the body opens a window. *Today*: today's total (red over the limit, with the change from
     yesterday), the Limit ("40m left" / "20m over" / "None set"), this week's and last week's
     average day, and today split into Good, Neutral, and Bad as one bar with minutes. *Most
     used today*: the top five apps, each with its category, minutes, and a bar against the top
     app in its kind's colour. *Last 7 days* and *Weekly average*: the card's bars, taller, with
     each bar's value, the limit line on the days. *Tip*: the dashboard's first insight. At the
     bottom **Open Screen time** goes to Stats → Screen time.

   Links to Stats → Screen time.
3. **This week** (`WeekCard.tsx`; on `xl` its day tiles sit above the day's sessions; side by side once the card is 36rem wide) — the chip reads "5 of 7 sessions kept" (Sessions kept, from This week
   so far) on the current week. Monday to Sunday as day tiles, each with two thin bars in your colour: soft, the
   share of that day's scheduled habits done (from the Habits card's read, `HabitsDay.week`, so
   only on the *As of* week); strong, the minutes of sessions planned that day, full at 4h
   (`plannedMinutesByDay`, cancelled sessions left out); the *As of* day is chosen to start with, and choosing another tile shows that day's
   sessions. The arrows (**Previous week**, **Next week**) move a week at a time; another week's
   heading is its range ("16–22 Nov 2026"), and coming back lands on the *As of* day. Each
   session shows its task, "09:00–10:30 · path", and its state once answered; **Session done**
   (calendar check) while planned, and a **More** menu with **Outcome achieved**, **Cancel
   session** (or **Didn't happen** once it has started), and **Edit session**
   ([time blocks](time-blocks.md#screens)). The *As of* day's sessions come from
   `GET /views/today`, other days from `GET /views/plan`. Empty: "No sessions today." / "No
   sessions on this day." **Plan a session**, beside the day's name, opens the session dialog. The
   day's sessions keep one height (11rem; filling the card on `xl`) and scroll inside, so neither the button nor the cards
   below move as you choose days.
4. **Habits** (habits brief §10, `HabitsTodayBlock.tsx`) — the chip "3 of 6 done" is the card's only total; then a
   **mini matrix** (`HabitsMiniMatrix.tsx`, on `GET /views/habits/week` for the *As of* week,
   read with the day): a row of weekday letters, then one small glass row per habit (Priority
   first) with its name, the week's days as small pills in the Habits matrix's style (Done peach
   with a check, today outlined), and a small target ring. A tap on a day acts as on the Habits
   page (a habit you tick toggles, a data habit's day opens its menu; right-click for the day's
   actions); a tap on a name opens the same detail as the Habits matrix (heatmap, note, target,
   trend, Start 25m focus) in a centred glass window, or a bottom sheet on a phone
   (`HabitDetailDialog.tsx`, [habits](habits.md#screens)). If the week cannot load, the card
   falls back to the day's scheduled habits by time of day as compact rows (`HabitDayList` with
   `compact`): status icon, name with the period's progress, and the streak. After a
   change Home reloads the cards habits move; a failed write shows its message in the card. Empty: "No habits yet"
   with **New habit**; with habits but none scheduled: "No habits scheduled today." ("…on this
   day." for another *As of* day).
5. **To confirm** — only when sessions from **earlier days** still need an answer (the *As of* day's own are answered
   in This week, so none shows twice), full width, right after the cards above, with the chip "1 session" / "3 sessions". One compact line each (two columns from lg,
   three from 2xl): the day and time ("Tue 15 Dec / 20:00–21:00"), the task, **Done**, and icon
   buttons **Didn't happen** and **Edit session** (`QuestBlocks.tsx`).
   **Challenge** (event card) — only while a challenge runs or waits for data, and for 3 days
   after one ends (`homeChallenges`, `HOME_RESULT_DAYS`), full width with an accent ring
   (`ChallengeBlock.tsx`): each challenge with its badge (in the tier's metal once earned), title,
   day line, completion in percent with the pace or "Gold earned", the tier bar, "Bronze so far ·
   Silver at 90%", and the reward ("You earned it: …" once earned). The heading ("Challenge" or
   "Challenges") links to `/habits/challenges` ([challenges](challenges.md#screens)).
6. **Quests** (chip "3 active") — active goals in the order of Main quests (each ambition's
   goals, then independent ones), at most four, two per row from md, in the Quests page's level
   tones (`LEVEL_TONES`): the goal icon on its goal-tone square, the ambition's name above the
   title in the ambition tone, the progress as a percentage and a bar in the goal tone, and a
   link to its quest map. Under the bar its next step, "Next: Write a CLI…", with a round tick
   (**Done: …**) that marks that task done (`PATCH /tasks/{id}` with `completed`) and reloads
   Quests and today's sessions; a failed write says "Couldn’t mark that done. Try again." A
   goal with no next step shows its milestone count. Empty: "No goals yet." with **Add a
   goal**. Links to `/quests`.

Home has no note: the journal stays at `/journal` ([journal](journal.md#screens)).

Every change made from Home reloads what it can move, so the cards follow: a session answered or
planned reloads every card; a habit ticked, frozen, or made reloads Habits, This week so far
(Habits kept), and the Challenge card; a next step ticked reloads Quests and today's sessions. A session's confirmation ("Session cancelled.") floats near the top of the
window and fades after five seconds (`StatusToast`), so the cards never move for it. Old addresses: `/today` redirects to `/`.

Route inventory with status: [navigation](../product/navigation.md).

## Tests

- `tests/services/test_week.py` — week so far: empty, sessions kept (done, didn't happen,
  unconfirmed, cancelled, later today, last week), a past *As of* day, sleep and screen from their own views
- `tests/domain/test_quests.py` — `sessions_kept`
- `tests/services/test_habit_views.py` — Habits kept the same on Home, This week, and the Habits page
- `tests/api/test_views.py` — `GET /views/week-so-far`
- `web/src/components/home/StatusDetails.test.tsx` — the Sleep and Screen time detail windows
  open from the card's expand button: last night in full (in bed, bedtime, stages, goal met
  count, rhythm), today against the limit, top apps by minutes, the tip, and each window's link
  to its Stats page.
- `web/src/components/home/home.test.tsx` — the change labels and the seven-day span; Sleep (last
  night, change, a bar per day, Week view average over logged nights vs. last week with five week
  bars, empty, failing alone); Screen time (cap only for an active daily
  cap on all screen time, red over it, change from yesterday, the Good / Neutral / Bad split, the
  remembered Week view averaging days with screen time,
  empty); Quests (order, limit, count, progress, next action, ticking the next step, empty); the
  sleep goal and screen limit sources, the top app, the goal line and a missing night's dash
- `web/src/lib/homeSphere.test.ts` — the orb's settings and their defaults, and older ones.
- `web/src/lib/orbPlace.test.ts` — the floating orb's place: the corner, dropping it, the sides, the
  dock, a smaller window, and an unreadable place.
- `web/src/components/orb/FloatingOrb.test.tsx` — its menu, sending while Atlas listens, moving
  without opening the menu, showing on Home beside the large orb, and its setting.
- `web/src/lib/glassOrb.test.ts` — states and colours by sound and voice phase, RMS and the
  decibel scale, the level follower (fast rise, slow fall, any frame rate), breathing 1.0 → 1.03,
  1 + level × 0.18, voice lean, less motion (no breath, a third, never stopped, glow pulse),
  colour blending, easing, pixel ratio capped at 2.
- `web/src/lib/spectrum.test.ts` — log-spaced bands, every band at least one bin.
- `web/src/components/home/MiniMonth.test.tsx` — Monday-first six-week month, today an amber
  bead, the shown day's month and ring, opening the calendar from a day, the heading, and the pane.
- `web/src/components/home/HomeHero.test.tsx` — the three glass panes, the orb's player and its
  Off setting, pressing the orb starts Speak, pressing a day in the month opens the calendar, which can set As of; the date as the As of picker; the greeting, the focus tools' rail and
  their links with the last tool's icon in the accent, picking and remembering the background
- `web/src/components/home/WeekCard.test.tsx` — planned minutes per day, the day tiles, another day's sessions
  from the plan, moving a week at a time
- `web/src/lib/homeHero.test.ts` — background choices and their storage, the line of the day
- `web/src/lib/homeWeeks.test.ts` — the five Mondays, days to load, week averages over days with
  data only, the span labels, and the remembered Day / Week choice
- `web/src/components/home/HabitsTodayBlock.test.tsx` — the Habits card: what it loads, the
  one count beside a heading that opens the Habits page (no ring), the groups by time of day, reasons, progress, and
  streaks; ticking and unticking, then Home reloading; the row menu and Open habit keeping the As
  of date; a failed tick; New habit when there are none, and the not-scheduled wording
- `web/src/components/quests/time/execution.test.tsx` — Home's sessions on This week: time range
  and path, Session done never completes the task, Outcome achieved from the More menu, To
  confirm answered as done or as didn't happen
- `web/src/lib/greeting.test.ts`

## Status

Implemented (redesign brief phase 3; Cadence layout December 2026; sphere December 2026, replaced by the glass bento and orb 21 December 2026; Home
review round 2, 16 December 2026: short hero, four cards across, goal and limit lines, compact
To confirm, Quests tones, no note).
