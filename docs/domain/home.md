# Home

## Purpose

The single daily entry point, at `/`: what to do today, and where you stand. It merged the old
Home dashboard and the quest Today page ([redesign brief](../plans/redesign-brief.md) §5, phase 3),
and since December 2026 follows Giorgio's Cadence sketch: a hero with the time and the focus
tools, then a bento grid of cards, each a doorway into its section.

## Concepts

- **Block** — one self-contained part of Home. Each reads its own source and fails on its own:
  a block whose request fails says "Couldn't load this right now." and the rest still show.
- **Hero** — the top of Home: the time, the date, a line for the day and the month on the left,
  the point sphere on the right, the focus tools, over a background you choose. Its settings stay
  on this device.
- **Sphere** — a sphere of points beside the clock that moves with sound: in **Music** with a
  sound you pick, in **Voice** with the header's voice capture. Sound is only measured as levels
  in the browser; nothing is recorded, kept, or sent.
- **This week so far** — four numbers for the local Monday up to the end of the *As of* day,
  computed when Home loads and never stored.

## Data model

Home stores nothing on the server. On this device it keeps the hero background choice
(`atlas-home-background`: `dusk`, `sea`, `night`, `own`, or `plain`; default `dusk`) and your own
photo, shrunk to at most 2560px, in IndexedDB (database `atlas-focus`, store `images`, key
`home`; `web/src/lib/focusImageStore.ts`), and the sphere's settings (`atlas-sphere`, JSON:
`on` (default true), `mode` `music` | `voice` (default music), `source` `atlas` | `input` |
`share` (default atlas), and the last picked input's `deviceId`; `web/src/lib/homeSphere.ts`). It reads sessions, tasks, habits, the journal, sleep, screen time, and the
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
`GET /freezes`, `GET /habits`, `GET /journal`, `GET /views/main-quests`, `GET /sleep/view`
(`days` from the Monday four weeks before the *As of* week through the *As of* day, 29–35),
`GET /screen/dashboard?period=day`, and `GET /screen/daily` once (from the Monday four weeks
before the *As of* week through the *As of* day, for the Screen time bars in both views), and the
write endpoints of the controls it reuses (session, journal, and a habit's day and freezes).

## Screens

`web/src/pages/HomePage.tsx`; cards in `web/src/components/home/`, the hero in `HomeHero.tsx`
with its settings in `web/src/lib/homeHero.ts`. The background you pick fills the whole screen and
stays put while you scroll; the hero and the cards float over it, and the header (date / *As of*,
Focus, Add) floats over the hero with no bar behind it.

**Hero** (`HomeHero.tsx`), full width under the header:

- On the left from lg (centred above the sphere below lg): "Good evening, Alex" (the page's `h1`), the time, large (68px on phones, 96px from md;
  112px from lg when the sphere is off), on the shared clock face (flip cards by default, [design system](../product/design-system.md#clock-face); the device’s 12- or 24-hour style,
  turning over each minute), the date ("Monday, December 7"), a
  short rule, and the line of the day: one of a fixed list of short lines, the same all day and
  the next one tomorrow (`lineOfTheDay`). The time and date are always now, also on another
  *As of* day. Under them, from md, the month (`MiniMonth.tsx`): its name, then Monday-first
  weeks, always six rows so it keeps one height, today in a filled accent circle
  (`aria-current="date"`).
- **Sphere** (`HeroSphere.tsx`, drawing in `PointSphere.tsx`), on the right from lg, centred
  under the clock below lg (260px on phones, 340px from md, 440px from lg); off when Settings →
  Appearance → **Home sphere** is Off, and then the clock is centred as before. About 5,200
  points (2,600 in a box under 520px) spread evenly over a sphere (a Fibonacci lattice,
  `spherePoints`), drawn with three.js on a transparent canvas in its own chunk, loaded after
  the page; no WebGL, no sphere. Near points are larger and brighter than far ones. It tumbles
  gently in 3D: one turn in about 20 s around its upright axis (about 30 s in Voice, faster
  while Atlas thinks), while its tilt and roll sway slowly at their own paces. At rest it only
  breathes, under 1%.
  - Under it, a **Music / Voice** switch, then one fixed-width slot (it never moves the switch):
    - *Music* (accent colours): a play / stop button and the sound's name, which opens a menu:
      the four Atlas sounds (Rain, Waves, Deep noise, White noise, the same as Focus → Music,
      sharing its last sound and volume), **An input…** and **A tab or screen…**. Picking one
      starts it. An input opens **Follow an input**, the list of audio inputs (names show once
      one is allowed), with a note to pick a loopback (Stereo Mix on Windows, "Monitor of …" on
      Linux, a virtual cable on a Mac) to follow what the computer plays. A tab or screen asks
      the browser to share one with its audio; the picture is dropped at once, and with no audio
      it says "Nothing to hear: turn on “Share audio” when you pick." A refused permission says
      "Couldn’t get that sound. Check the browser’s permission." Ending the share stops it.
      Inputs and shares are only measured, never played back; Atlas sounds play to the speakers.
    - *Voice* (cyan): tapping the sphere does what **Speak** does (start, or stop and send) and
      the slot follows the capture: "Tap the sphere to talk", "Listening… tap to send",
      "Working on it…", then "Done. It’s in the Inbox", "Kept in the Inbox" or "That didn’t
      work" for the six seconds the header shows its result.
  - How it reacts (`spectrum.ts`, `homeSphere.ts`): the sound is split into 24 bands spaced
    evenly on a log scale from 60 Hz to 8 kHz (`spectrumBands`). Each band belongs to a band of
    the sphere: lows at the equator, highs at the poles (both hemispheres), blended between
    neighbours, with a soft weight around the sphere so a band swells in gentle lobes rather
    than a hard ring. Each band's push (`SpectrumFollower`) is 30% its loudness against its own
    recent peak (halving in ~4 s) and 70% how far it sits above its average of the last ~1.5 s,
    from −0.3 (quieter than usual: the band draws in a little) to 1 (a clear rise). Each band is
    a spring with a damper (`BandSprings`: stiffness 28, damping 7.5, so it eases out with a small
    overshoot and settles), tied to its neighbours by a softer spring (coupling 22) like a
    membrane; at full push it moves its points out 11% of the radius. The whole sphere also
    swells by the bands' average. Voice: while you speak, your microphone is split the same way
    (`voiceSpectrum`), so mostly the middle latitudes move. Voice waits calmer (slower turn);
    while Atlas works it turns faster in violet (`--sphere-think`); then its core turns green,
    amber or red with the result, and cyan again after. Colours glide over ~0.4 s
    (`sphereTones`, `sphereMotion`).
  - **Scrolling**, from lg: the sphere is fixed behind the cards (above the background). Over
    the first 420px it glides (eased at both ends, `dockProgress`) to its dock: 75% of its
    size, centred 120px plus half its docked width in from the right edge (clear of the focus
    tools), at the middle of the screen, a little faded; the cards scroll up over it. Transform
    only, written at most once a frame; the switch below it scrolls away with the hero. Below
    lg it scrolls with the page.
  - **Cost**: it draws nothing while the tab is hidden or, below lg, while it is off screen;
    docked with nothing to react to it draws 30 frames a second. With reduce motion (on Windows,
    Animation effects off) it keeps turning and reacting at half the pace and half the reach,
    since a frozen sphere has no purpose (Settings → Appearance → Home sphere turns it off), and
    it jumps to its dock halfway instead of gliding.
- **Scrolled down**: once the time has scrolled off the top of the screen, a compact glass bar
  stays at the top centre with the time (28px); below lg the focus tools sit in it as icons,
  beside the time. The bar fades (and slides) in and out (`useScrolledPast`, an
  IntersectionObserver on the hero's time); hidden, it is inert.
- **Focus tools**, from lg docked at the right edge of the screen, vertically centred, and fixed
  there: they never move as you scroll (a centred row under the time below lg): one liquid glass tile per
  focus tool, **Clock**, **Timer**, **Music**, **Image**, rectangular with soft corners and showing
  only the icon. Pointing at a tile, or tabbing to it, slides the tool's name out beside the
  icon; on a touch screen, where nothing hovers, the name sits under the tile. The name is the
  link's accessible name. Each opens `/focus?mode=…` in that tool and asks for full screen in the
  same tap, like the header's Focus button ([focus](focus.md)). The tool used last has its icon
  in the accent.
- Behind everything, the background, under a light veil of the canvas colour so text stays
  readable. **Style** in the header (a palette icon, Home only; `StyleButton.tsx`) opens **Home background**: the three focus scenes (Dusk,
  Sea, Night), **Yours** once you have a photo, and **Plain** (no picture), each as a thumbnail;
  **Use your own photo** (or **Replace your photo**) and **Remove your photo**. A photo that
  cannot be read says "Couldn't use that image. Try a JPEG or PNG." Removing your photo while it
  is shown goes back to Dusk.

**Cards**, in a grid (`md`: two columns). From `lg`, the first cards form a **field of view** in three columns: Sleep over Screen time on the left, This week in the centre (a little wider), Habits on the right; then To confirm, then the Challenge event card while one runs, then Quests and the note in a second grid. Each card is a pane of liquid glass
over the background (`HomeBlock` with `Glass` `panel`, [design system](../product/design-system.md#liquid-glass));
solid surfaces inside it, such as a session row, turn translucent. Every card has
an icon and a title, which links into its section where there is one, and a small chip on the
right. In reading order (the order on a phone):

- **Field of view** (`FieldOfView.tsx`, `.fov-*` in `index.css`): at the top of Home the left
  and right columns turn inward, hinged on their inner edges (18°, with perspective), like the
  screens of a cockpit around the centre panel, which sits 12px higher. As you scroll they turn
  flat, gentle at both ends (a smootherstep, `tiltFor`), and are fully flat once the field has
  risen to 72px from the top of the screen (over 320–720px of scrolling). The panels don't
  track the scroll position 1:1: each frame the shown tilt moves part of the way toward it
  (`followTilt`, a 160ms time constant), so a flick of the wheel turns them softly. One number,
  `--fov` (1 tilted, 0 flat), is written at most once a frame, and the panels follow it with
  transforms only, so the layout never changes.
- **Card sizes** in the field: Sleep and Screen time keep their own height (they never stretch
  to fill the row) and so set the row's height; This week fills that height; Habits takes
  exactly that height too and never grows it (`h-0 min-h-full`), its list scrolling inside with
  the last rows fading at the bottom edge (`.scroll-fade`). Below lg each card has its natural
  height. Below `lg` the grid is flat from the start and nothing
  listens to scroll. With reduce motion the panels don't turn: they are tilted at the top and
  flat once you have scrolled halfway (`tiltFor` with `lessMotion`).

1. **Sleep** (blue; `StatusBlocks.tsx`) — a **Day / Week** switch in the heading (one device
   setting per card, `atlas.home.view.sleep`; Day until you choose; `web/src/lib/homeWeeks.ts`).
   Both views share one box (`StableSwap`), so the card is as tall as its taller view and
   switching never moves the card below (Screen time does the same).
   - *Day*: time asleep last night (caption "Last night"), the change from the night before
     ("↑ 32m / vs. night before", "Same"), and a bar per night for the seven days ending on the
     *As of* day, that day in the lighter blue; a day without data has an empty track. Each bar
     is labelled "Tue: 7h 13m" / "Tue: no data" for screen readers. Empty: "No sleep data for
     last night."
   - *Week*: this week's average night (caption "Average of 3 nights this week"), the change from
     last week's average ("vs. last week"), and a bar per week for the five calendar weeks
     (Monday to Sunday) ending with the *As of* week, that week in the lighter blue. Each bar is
     named by its span on two lines ("23–29" over "Nov", "30–6" over "Nov–Dec") and labelled
     "23–29 Nov: 7h 2m average" / "no data" for screen readers. Empty: "No sleep data this week
     yet."
   - **Week average**: the mean of `asleep_minutes` over the nights in that week, up to the *As
     of* day, that have data. A night without data is left out, never counted as zero (the
     same rule as **Sleep, average** above). A week with no nights has no average and an empty
     track.

   Links to Stats → Sleep. Display-only, like Sleep.
2. **Screen time** (cyan) — the same **Day / Week** switch (`atlas.home.view.screen`).
   - *Day*: today's total (caption "Today"), then "of 3h / daily cap" while an active daily cap
     on all screen time exists (the total red once over it), else the change from yesterday
     ("↓ 42m / vs. yesterday"). Then the last seven days as bars split into Good, Neutral, and
     Bad (`data-good` / `data-neutral` / `data-bad`) with a legend. Empty: "No screen time data
     yet today."
   - *Week*: this week's average day (caption "Average of 4 days this week"), the change from
     last week's average ("vs. last week"; the daily cap is not shown), and the five weeks as
     bars named like Sleep's, each split into the average Good, Neutral, and Bad minutes.
     Empty: "No screen time data this week yet."
   - **Week average**: the mean of each day's total (and of its Good, Neutral, and Bad minutes)
     over the days in that week, up to the *As of* day, with any screen time. Days with none
     are left out. This differs from the Stats dashboard's `daily_average`, which divides by
     every elapsed day.

   Links to Stats → Screen time.
3. **This week** (`WeekCard.tsx`; the centre of the field of view on `lg`, where its day tiles sit above the day's sessions; side by side once the card is 36rem wide) — the chip reads "5 of 7 kept" (Sessions kept, from This week
   so far) on the current week. Monday to Sunday as day tiles with a dot on each day that has
   sessions; the *As of* day is chosen to start with, and choosing another tile shows that day's
   sessions. The arrows (**Previous week**, **Next week**) move a week at a time; another week's
   heading is its range ("16–22 Nov 2026"), and coming back lands on the *As of* day. Each
   session shows its task, "09:00–10:30 · path", and its state once answered; **Session done**
   (calendar check) while planned, and a **More** menu with **Outcome achieved**, **Cancel
   session** (or **Didn't happen** once it has started), and **Edit session**
   ([time blocks](time-blocks.md#screens)). The *As of* day's sessions come from
   `GET /views/today`, other days from `GET /views/plan`. Empty: "No sessions today." / "No
   sessions on this day." **Plan a session**, beside the day's name, opens the session dialog. The
   day's sessions keep one height (11rem) and scroll inside, so neither the button nor the cards
   below move as you choose days.
4. **Habits** (habits brief §10, `HabitsTodayBlock.tsx`; on `lg` the right column of the field of view) — the chip reads "3 of 6 done"; a ring with the share done and
   "3 still to go." / "All done for the day."; then the *As of* day's scheduled habits by time of
   day (Morning first) as compact rows (`HabitDayList` with `compact`): status icon, name, the
   period figure ("1/2") and the streak ("12d", "4w", "2mo"; read out in full). They act as the
   Habits page's day bars do: the icon ticks a habit you tick (and unticks it), the name opens the row menu
   (Mark done, Mark not done, Use data again, Freeze this day / Unfreeze, Open habit). After a
   change Home reloads the cards habits move; a failed write shows its message in the card. Empty: "No habits yet"
   with **New habit**; with habits but none scheduled: "No habits scheduled today." ("…on this
   day." for another *As of* day).
5. **To confirm** — only when there are unconfirmed sessions, full width, right after the
   field so the field sits straight under the hero: "1 session to confirm" / "n sessions to
   confirm", each with **Session done** and **Didn't happen** (`QuestBlocks.tsx`).
   **Challenge** (event card) — only while a challenge runs or waits for data, and for 3 days
   after one ends (`homeChallenges`, `HOME_RESULT_DAYS`), full width with an accent ring
   (`ChallengeBlock.tsx`): each challenge with its badge (in the tier's metal once earned), title,
   day line, completion in percent with the pace or "Gold earned", the tier bar, "Bronze so far ·
   Silver at 90%", and the reward ("You earned it: …" once earned). The heading ("Challenge" or
   "Challenges") links to `/habits/challenges` ([challenges](challenges.md#screens)).
6. **Quests** (chip "3 active") — active goals in the order of Main quests (each ambition's
   goals, then independent ones), at most four, each a link to its quest map with the goal
   icon, title, "Next: …" (or its milestone count), progress as a percentage and a bar. Empty:
   "No goals yet." with **Add a goal**. Links to `/quests`.
7. **Note for today** — four lines that keep their size, and a row under them that keeps
   its height. **Save note** (in that row once you change the text; or Ctrl/⌘+Enter) writes
   today's journal note (`POST /journal` the first time, then
   `PATCH /entries/{id}`) and shows "Saved". **Earlier notes** opens `/journal`
   ([journal](journal.md#screens)) (`NoteBlock.tsx`).

Every change made from Home reloads what it can move, so the cards follow: a session answered or
planned reloads every card; a habit ticked, frozen, or made reloads Habits, This week so far
(Habits kept), and the Challenge card; a note saved reloads the note. A session's confirmation ("Session cancelled.") floats near the top of the
window and fades after five seconds (`StatusToast`), so the cards never move for it. Old addresses: `/today` redirects to `/`.

Route inventory with status: [navigation](../product/navigation.md).

## Tests

- `tests/services/test_week.py` — week so far: empty, sessions kept (done, didn't happen,
  unconfirmed, cancelled, later today, last week), a past *As of* day, sleep and screen from their own views
- `tests/domain/test_quests.py` — `sessions_kept`
- `tests/services/test_habit_views.py` — Habits kept the same on Home, This week, and the Habits page
- `tests/api/test_views.py` — `GET /views/week-so-far`
- `web/src/components/home/home.test.tsx` — the change labels and the seven-day span; Sleep (last
  night, change, a bar per day, Week view average over logged nights vs. last week with five week
  bars, empty, failing alone); Screen time (cap only for an active daily
  cap on all screen time, red over it, change from yesterday, the Good / Neutral / Bad split, the
  remembered Week view averaging days with screen time,
  empty); Quests (order, limit, count, progress, next action, empty); Note for today (first
  write, then amend; grows when focused)
- `web/src/lib/homeSphere.test.ts` — sphere settings and their defaults, sound bands,
  the spectrum follower (quiet sources move, steady sound hums, a drop contracts), the band springs (ease out, small overshoot, stable on slow frames, half reach), colours and motion by mode and phase, docking progress.
- `web/src/components/home/PointSphere.test.ts` — points on the unit sphere, lows at the equator and highs at the poles, fewer on small boxes.
- `web/src/lib/spectrum.test.ts` — log-spaced bands, every band at least one bin.
- `web/src/components/home/MiniMonth.test.tsx` — Monday-first six-week month, today marked.
- `web/src/components/home/HomeHero.test.tsx` — the sphere's Music / Voice switch and its Off
  setting; the greeting, the focus tool glass tiles and
  their links with the last tool's icon in the accent, picking and remembering the background
- `web/src/components/home/FieldOfView.test.tsx` — the tilt from the top to flat, its easing
  and scroll range, tilted-then-flat with less motion; tilting only on wide screens
- `web/src/components/home/WeekCard.test.tsx` — the day tiles and dots, another day's sessions
  from the plan, moving a week at a time
- `web/src/lib/homeHero.test.ts` — background choices and their storage, the line of the day
- `web/src/lib/homeWeeks.test.ts` — the five Mondays, days to load, week averages over days with
  data only, the span labels, and the remembered Day / Week choice
- `web/src/components/home/HabitsTodayBlock.test.tsx` — the Habits card: what it loads, the
  count beside a heading that opens the Habits page, the groups by time of day, reasons, progress, and
  streaks; ticking and unticking, then Home reloading; the row menu and Open habit keeping the As
  of date; a failed tick; New habit when there are none, and the not-scheduled wording
- `web/src/components/quests/time/execution.test.tsx` — Home's sessions on This week: time range
  and path, Session done never completes the task, Outcome achieved from the More menu, To
  confirm answered as done or as didn't happen
- `web/src/lib/greeting.test.ts`

## Status

Implemented (redesign brief phase 3; Cadence layout December 2026; sphere December 2026).
