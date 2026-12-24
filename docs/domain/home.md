# Home

## Purpose

The single daily entry point, at `/`: what to do today, and where you stand. It merged the old
Home dashboard and the quest Today page ([redesign brief](../plans/redesign-brief.md) §5, phase 3),
and since December 2026 is a hero with your day on a dial, then a grid of cards, each a doorway
into its section ([decision 0031](../decisions/0031-home-is-the-day-on-a-dial.md)).

## Concepts

- **Block** — one self-contained part of Home. Each reads its own source and fails on its own:
  a block whose request fails says "Couldn't load this right now." and the rest still show.
- **Hero** — the top of Home: one quote a day, the day as a 24-hour dial with what comes next, the
  month, and the focus tools, over a background you choose. Its settings stay on this device.
- **Dial** — the day as a ring, midnight at the top: daylight, sleep, and sessions.
- **Orb** — a liquid glass orb that floats on every page (**Orb**, below) and moves with what it
  hears: a sound you pick, an input or a tab, or your voice while **Speak** listens. Sound is only
  measured as levels in the browser; nothing is recorded, kept, or sent.
- **This week so far** — four numbers for the local Monday up to the end of the *As of* day,
  computed when Home loads and never stored.

## Data model

Home stores one thing on the server, which goals are pinned to it (`goal.pin_rank`,
[quests](quests.md#containers-ambition-goal-milestone-side_quest)). On this device it keeps the hero background choice
(`atlas-home-background`: `dusk`, `sea`, `night`, `own`, or `plain`; default `dusk`) and your own
photo, shrunk to at most 2560px, in IndexedDB (database `atlas-focus`, store `images`, key
`home`; `web/src/lib/focusImageStore.ts`), whether the focus tools show (`atlas-home-tools`: `shown`,
the default, or `hidden`), the habits you chose for Home (`atlas-home-habits`, a JSON list of up to six
slugs; `web/src/lib/homeHabits.ts`), and the orb's settings (`atlas-sphere`, the key kept from the point sphere it replaced, JSON:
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

**The dial** (`web/src/lib/dayDial.ts`, drawn by the browser from facts it already has):

- 96 ticks, one per quarter of an hour, clockwise from midnight at the top. A tick is a session's
  when its quarter falls inside one, else sleep's when it falls between falling asleep and waking
  up, else day or night by the light (`dialTicks`). Cancelled sessions are left out.
- **Daylight** (`web/src/lib/daylight.ts`): sunrise and sunset from the NOAA solar equations, for the
  city your browser's time zone is named after (`Europe/Copenhagen`), so no location is asked for and
  nothing is sent. It can be off by some minutes elsewhere in the zone. For a zone it does not know,
  or a day with no sunrise or sunset, the ring shows no daylight and the bead counts 07:00 to 19:00
  as day.
- **What comes next** (`currentSession`): the session running now, else the next planned one today.
- Start times are written beside the ring, leaving out one that would touch another
  (`labelledStarts`).

**Habits on Home** (`homeHabits`): the ones you chose, in the Habits page's order; until you choose,
the first six, Priority first. A chosen habit that is archived is skipped.

## API

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/views/home` | Everything Home shows, in one answer: `today`, `sleep`, `screen`, `screen_days`, `habits_day`, `habits_week`, `freezes`, `habits`, `week`, `challenges`, `quests`, each what its own route gives (`as_of`). `services/home.py` | implemented |
| `GET` | `/views/week-so-far` | This week so far: `sessions_kept` / `sessions_total`, `habits_kept` / `habits_judged` / `habits_kept_share`, `sleep_average_minutes` / `sleep_nights`, `screen_score`, and `week_start` (`as_of`) | implemented |

Home reads everything through `GET /views/home`. When one part changes, or that request fails, it
calls the parts themselves: `GET /views/today`, `GET /views/habits/day`,
`GET /views/habits/week`,
`GET /freezes`, `GET /habits`, `GET /views/pinned-goals`, `GET /sleep/view`
(`days` from the Monday four weeks before the *As of* week through the *As of* day, 29–35),
`GET /screen/dashboard?period=day`, and `GET /screen/daily` once (from the Monday four weeks
before the *As of* week through the *As of* day, for the Screen time bars in both views), and the
write endpoints of the controls it reuses (session, with `POST /time-blocks/{id}/complete` also from
the timer a session starts, a habit's day and freezes, and
`PATCH /tasks/{id}` to tick off a goal's next step, and `PUT /goals/pinned`). This week's other days
come from `GET /views/plan` (the shown week).

## Screens

`web/src/pages/HomePage.tsx`; cards in `web/src/components/home/`, the hero in `HomeHero.tsx`
with its settings in `web/src/lib/homeHero.ts`. The background you pick fills the whole screen and
stays put while you scroll; the hero and the cards float over it, and the header floats over the
hero with no bar behind it. On Home the header holds only **Style**, **Speak** and **Add**: the
date (*As of*) sits beside the dial, and the focus tools replace the header's **Focus**, so each
appears once.

**Hero** (`HomeHero.tsx`), full width under the header:

- **Layout**: the quote on the picture itself, then two glass panes in one row from lg, 2 : 1, gap
  16px: your day and the month. Below lg the month goes under the day, and a phone has no month.
  Content fills the screen, 24px from its edges (16px on phones); from lg 96px stay free on the
  right for the focus tools while they show, and go back to the cards when they are hidden. The
  hero and the cards share those edges.
- **Quote** (`quoteOfTheDay` in `homeHero.ts`): one a day from a fixed list, with its author and the
  work it is from; only lines whose source is known. It has no pane, so it stays apart from the day,
  and keeps room for two lines so a longer one moves nothing. From md it sits beside the header's
  buttons. There is no greeting; the page's `h1` is "Home", for screen readers.
- **Panes** (`heroBento.css`, `.hero-pane`, on the shared glass tokens): the corners of every card
  (32px), blur 24px with saturation 140%, the panel tint (`--glass-panel-tint`), a 1px specular rim
  (`--glass-rim-top` / `--glass-rim-bottom`, drawn as inset shadows so it adds no size), a short
  glint in the middle of the top edge, and a soft drop shadow. The day pane has a faint warm light
  pool in its top-left corner. With Solid cards (Settings → Appearance) the panes do not blur.
- **Your day** (`DayDial.tsx`, `homeCards.css`):
  - *The ring*: a fine tick per quarter of an hour, 0 at the top and 6, 12, 18 inside. Ticks are
    brighter while it is light outside, blue where you slept, and longer in your colour where a
    session is; each session's start has a dot and its time outside the ring, as has your bedtime.
    The sun by day, the moon by night, sits at the time it is now, and the time stands in the middle
    (24-hour, turning over on the minute).
  - *Beside it*: the date, which is the *As of* control (`AsOfControl` with `variant="hero"`): it
    opens the [small calendar](calendar-view.md#screens), and on another day reads "As of 15 Dec
    2026" with **Back to today**. Then "Next, in 1h 45m" (or "Now, until 16:00"), the session, and
    **Start 1h**: it opens the [timer](focus.md#rules-and-calculations) for the session's length
    (what is left of one under way) and marks the session done when the time is up. With nothing
    left, "Nothing else planned / The rest of the day is yours".
  - *The day's sessions*, in time order, with the sunset (before dawn, the sunrise) between them.
    Each says "Done", "Didn’t happen", "To answer", or its length. Pressing one, there or on the
    ring, puts its name and hours in the middle; pressing it again, or the middle, brings the time
    back.
  - On another *As of* day: that day's sessions, its sunset, no sun or moon, no time to go and no
    Start. The middle still shows the time now.
- **Month pane** (`MiniMonth.tsx`): the month of the day Home shows, "DECEMBER 2026" in tracked
  capitals, then Monday-first weeks, always six rows so it keeps one height. Today is a glossy
  glass bead in your colour (the shared `.bead`, with a warm glow, `aria-current="date"`);
  the day Home shows, when it is not today, has a thin ring. Pressing the pane opens the large
  [calendar](calendar-view.md): on the day you press, or on the day Home shows from the heading
  (which has an expand icon) and anywhere else. A day lifts a little on hover and dips on press.
  A phone has no month pane; there the date's small calendar opens the same one. To show
  Home as of another day, use the date beside the dial, or **Show Home on this day** in the
  calendar.
- **Scrolled down**: once the time has scrolled off the top of the screen, the time stays in
  view without covering a card: from lg as a small glass tile above the focus tools at the right
  edge; below lg in a compact glass bar at the top centre (28px), with the focus tools beside it
  as icons. With the focus tools hidden, there is no tile from lg. The bar fades (and slides) in and out (`useScrolledPast`, an
  IntersectionObserver on the hero's panes); hidden, it is inert.
- **Focus tools** (`FocusTools.tsx`): one liquid glass rail with a tile per tool, **Clock**,
  **Timer**, **Music**, **Image**. From lg it is centred in the 96px kept free at the right edge,
  vertically centred, and fixed there: it never moves as you scroll. Below lg it is a row under the
  hero. Corners are concentric: 16px tiles, 6px of padding, a 22px rail. With a mouse the tiles are
  44px squares with only the icon; a soft highlight glides to the tile you point at or tab to and
  its name slides out to the left, over the page, so the rail keeps its size. On touch and below lg
  the name sits under the icon. A press sinks the tile. Each opens `/focus?mode=…` in that tool and
  asks for full screen in the same tap, like the header's Focus button on other pages
  ([focus](focus.md)). The tool used last has its icon in the accent. **Hide focus tools** among
  the orb's tools on Home, or Settings → Appearance → **Focus tools** (Shown or Hidden), takes the rail
  away and brings it back (`useFocusTools`).
- Behind everything, the background, under a light veil of the canvas colour so text stays
  readable. **Style** in the header (a palette icon, Home only; `StyleButton.tsx`) opens **Home background**: the three focus scenes (Dusk,
  Sea, Night), **Yours** once you have a photo, and **Plain** (no picture), each as a thumbnail;
  **Use your own photo** (or **Replace your photo**) and **Remove your photo**. A photo that
  cannot be read says "Couldn't use that image. Try a JPEG or PNG." Removing your photo while it
  is shown goes back to Dusk.

**Orb** (`components/orb/`; drawing in `GlassOrb.tsx`, numbers in `lib/glassOrb.ts`, the sound in
`lib/orbPlayer.ts`), on every page but Focus: a 56px liquid glass orb drawn on a 2D canvas
([decision 0025](../decisions/0025-canvas-glass-orb.md)), floating over the page, in the bottom right
corner until you move it. Home has no other orb.

- **Look**: a tinted glass body lit in its main colour on one side and a counter colour on the
  other, two wide ribbons of silk folding slowly over each other inside, a halo, a darker edge for
  thickness, and a specular highlight with a bright rim that leans toward the pointer.
- **Movement**: low sounds open the first ribbon, middle ones the second, high ones add a shimmer
  (`ORB_BANDS`, `spectrumBands`, 80 Hz to 8 kHz). The level is one 256-point analyser's RMS on a
  decibel scale (−50 dBFS is silence, −6 dBFS full; `loudness`), smoothed so the orb swells in
  ~140 ms and settles in ~620 ms (`LevelFollower`): it flows with the music and does not jump with
  it. It grows with the volume (1 + level × 0.18), and breathes 1.0 → 1.03 over 5 s at rest. Voice
  uses the capture's input level and the same three bands (`voiceLevel`, `voiceSpectrum`).
- **Colour says what it hears** (`orbTones`): your colour, quieter beside a dusk blue, at rest
  (`brandTones`); your colour with an Atlas sound; green while it follows an input or a tab
  (`FOLLOWING_TONES`); cyan-blue (#38BDF8, the Speak colour) while Speak listens; violet while Atlas
  works; then green, amber or red with the result. Colours cross-fade over about half a second.
- **Moving it**: drag it anywhere, or press Shift and an arrow key. It stays where you leave it,
  on this device, in the same part of the screen when the window changes. Dropped within 48px of
  a side it slides against it; it never rests on the header or the dock (`settle`,
  `placeToPoint`). **Back to the corner** among its tools undoes a move.
- **Pressing it**: the orb grows to 1.5, leans in from its corner and opens its tools on a **curved
  rail** (`OrbRail.tsx`, geometry in `lib/orbRail.ts`), while the page steps back behind a soft shade.
  The tools: **Talk to Atlas**, **Add to the Inbox**, **Focus timer**, **Sound**, **Sessions to
  answer** and **Habits left today** (each with how many, read for today whenever it opens:
  `useWaiting.ts`), on Home **Hide focus tools** / **Show focus tools**, and **Back to the corner**
  once you moved it. Focus timer and Sound put their choices on the same rail, with **Back**: 25, 45
  or 60 minutes, the clock, music and image, and first of all the session that is on or starts within
  the hour (`sessionTimerLink`). Sessions to answer goes to This week on Home.
- **Holding it** (280 ms) or pressing the right button opens the pages instead. Still holding, slide to
  one and let go. A press that moves more than 6px before that is a drag. While Atlas listens, a press
  sends what you said.
- **The rail swells with the tile you are on**: the tile grows to 1.36, its neighbours grow less and make
  room (`swell`), and the glass itself widens round it, with 7px of glass past a tile at rest and 16px
  past a grown one, so a tile never leaves the rail. The swell holds to the tile (`swellAt`) and runs
  along the glass to the next one as you move on. A soft light, and with a mouse the tile's name, glide
  along. The pointer needs only be near: from 62px
  inside the rail to 76px outside it, the nearest tile answers (`railPlace`, `nearestTile`). Everything
  runs on springs and motion values, so it can be turned around at any moment. On a touch screen the
  tiles are larger (52px, else 46px) with their names under the icons, and a phone that can gives a
  tick from tile to tile.
- **Where it opens**: toward the inside of the screen from wherever the orb is, on the widest bend that
  fits (284px from the orb with a mouse, 236px on touch, never under 184px), turned only as far as it
  takes for every tile to fit (`railLayout`). From the corner that is a sweep from the bottom left up to
  the right.
- **How it meets the page**: no rim. The glass is the page blurred behind a tint, both with soft edges,
  and the rail runs 104px past its last tiles while it fades away (`railOutline` draws the tint,
  `railGlass` masks the blur, `railFade` fades both).
- **With the keyboard**: Enter or Space opens the tools, Arrow up the pages; the arrows, Home and End
  move along the rail, Escape goes one step back, Tab closes it.
- **Sounds**: the four Atlas sounds (Rain, Waves, Deep noise, White noise, the same as Focus →
  Music, at its volume; press the playing one to stop it), **Follow an input** and **Follow a tab**. The
  rail stays open while you try them. An input opens **Follow an input** (`InputDialog.tsx`), the list of
  audio inputs (names show once one is allowed), with a note to pick a loopback (Stereo Mix on Windows,
  "Monitor of …" on Linux, a virtual cable on a Mac) to follow what the computer plays. A tab asks the
  browser to share one with its audio; the picture is dropped at once. While it follows, the rail offers
  **Stop following …**; ending the share stops it too. A refused permission, or a share without audio,
  says so at the bottom of the screen. Inputs and shares are only measured, never played back.
- **One player**: the orb and Focus → Music share it, so a sound carries on from page to page. When
  the orb is not on every page, leaving Home or Focus stops the sound, since nothing else on the
  page could.
- **Setting**: Settings → Appearance → **Orb**: Every page, Home only, or Off.
- **Cost**: the pixel ratio is capped at 2; it draws nothing while the tab is hidden, 20 frames a
  second at rest, and every frame with sound or voice, straight from the frame loop, never through
  React.
- **Less motion** (on Windows, Animation effects off): the orb does not breathe or zoom much (a
  third of the growth); its ribbons keep folding at a third of the pace and it shows life by a slow
  opacity pulse of its glow. It never freezes (Giorgio's Windows PC has this on).

**Cards**, in rows: **Sleep** and **Screen time** side by side from `md`; **This week** and **Habits**
side by side from `lg` (1.12 : 1); the Challenge event card while one runs; and **Quests**. On a phone
they are one column in that order. Each card is a pane of liquid glass over the background
(`HomeBlock`, [design system](../product/design-system.md#liquid-glass)), with no drawn edge; solid
surfaces inside it turn translucent and lose their outline. Every card has an icon and a title (one
line), which links into its section where there is one, and a small chip on the right. Cards in one
row share a height, and nothing in them moves another card. Once a Sleep or Screen time card is at
least 20rem wide inside (from `md`), its figure, with the change on one line under the caption and
Screen time's legend under that, sits on the left (11rem) and the bars (4.5rem tall, 4rem on a phone)
fill the rest beside it. In reading order:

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
3. **This week** (`WeekCard.tsx`) — the week's sessions as blocks. The chip reads "2 of 5 sessions
   kept" (Sessions kept, from This week so far) on the current week.
   - *Days*: a column per day, Monday to Sunday, once the card is 34rem wide, each 18rem tall and
     scrolling inside; narrower, a row per day. The *As of* day is tinted.
   - *Blocks*: one per session with its start time and task (`blockState`): filled in your colour
     when done, outlined when planned, **striped when it needs an answer** (its time has passed and
     you have not said whether it happened, `unconfirmed`), faint when it didn't happen. Cancelled
     sessions are left out.
   - *The row under the days* is about one session: the block you pressed, or, with none pressed,
     the oldest one that needs an answer, also from earlier weeks. That one asks "Did it happen?"
     with **Yes** (session done), **No** (didn't happen) and **Plan again** (opens the session
     dialog), and says how many more wait after it. A planned one has **Session done**. All but the
     asking one have a **More** menu: **Outcome achieved**, **Cancel session** (or **Didn't happen**
     once it has started), **Edit session** ([time blocks](time-blocks.md#screens)). With nothing
     to ask it says "Nothing waiting for an answer." It keeps one height.
   - The arrows (**Previous week**, **Next week**) move a week at a time; another week's heading is
     its range ("16–22 Nov 2026"). **Plan a session** opens the session dialog. The *As of* day's
     sessions come from `GET /views/today`, other days from `GET /views/plan`. There is no separate
     To confirm card.
4. **Habits** (`HabitsTodayBlock.tsx`, `HabitTiles.tsx`) — up to six habits as tiles, on
   `GET /views/habits/week` for the *As of* week. The chip "5 of 12 done" counts every habit of the
   day, not only the tiles.
   - *A tile*: a ring cut into one piece per day the habit's target asks for, filled as you do them,
     with the habit's icon inside (a check once done today, and the tile is tinted). Days past the target
     fill a second, thin gold ring outside it, with "+1" after "5 of 5" (`target.extra`,
     [habits](habits.md#target-and-pace)). The flame shows the streak from 2 up. The icon comes from
     the data the habit reads, else words in its name, else its time of day (`lib/habitIcon.ts`).
   - *Pressing the ring* ticks or unticks the *As of* day; a data habit's opens its day menu, and a
     day that asks nothing opens the habit. Right-click for the day's actions. *Pressing the name*
     opens the same detail as the Habits matrix in a window, or a bottom sheet on a phone
     (`HabitDetailDialog.tsx`, [habits](habits.md#screens)).
   - **Choose** turns the tiles into a list of every active habit to tick, up to six; **Ready** goes
     back. The choice stays on this device. **All habits** (from `sm`; the heading does the same)
     opens the Habits page.
   - If the week cannot load, the card falls back to the day's scheduled habits by time of day as
     compact rows (`HabitDayList` with `compact`). After a change Home reloads the cards habits move;
     a failed write shows its message in the card. Empty: "No habits yet" with **New habit**; none
     chosen: "No habits on Home. Press Choose to pick up to six."
5. **Challenge** (event card) — only while a challenge runs or waits for data, and for 3 days
   after one ends (`homeChallenges`, `HOME_RESULT_DAYS`), full width with an accent ring
   (`ChallengeBlock.tsx`): each challenge with its badge (in the tier's metal once earned), title,
   day line, completion in percent with the pace or "Gold earned", the tier bar, "Bronze so far ·
   Silver at 90%", and the reward ("You earned it: …" once earned). The heading ("Challenge" or
   "Challenges") links to `/habits/challenges` ([challenges](challenges.md#screens)).
6. **Quests** (`PinnedQuests.tsx`, words and places in `lib/pinnedQuests.ts`) — the goals you pinned,
   up to three, from `GET /views/pinned-goals` ([pinned goals](quests.md#pinned-goals-pinned_goals_view)).
   With none pinned, the first three active goals show.
   - *Streams*: this week's days with a session (done, planned, striped when they wait for an answer)
     run into each goal, and the goals into their ambition. A stream is as thick as the hours of the
     last three weeks (3 to 11px), and becomes cold blue dashes once a goal was quiet for more than a week.
     A goal's card has its place, progress, and "Done by 15 Mar, 5 weeks early", or why there is no
     forecast ("Going cold, 16 days"). Below 46rem of room the goals stack, their days above them and
     their ambition inside.
   - *The road* of the goal you press (the first until then): its title (a link to it on the map) and
     what success looks like; a line from the day it began to its date with its milestones, **Today**
     and **Your pace**. Dates sit in time; milestones have none of their own, so they are spread in order,
     finished ones before today. Then four figures: the forecast, the progress since Monday, the hours
     done of this week's planned ones, and the hours of the last six weeks as bars. Last its next step:
     a round tick (`PATCH /tasks/{id}` with `completed`, then Quests and today's sessions reload; "Couldn’t
     mark that done. Try again." when it fails), what finishing it adds, and **Start focus**.
   - **Prioritise** lists the pins: drag them or use the arrows, **Unpin** (one always stays), **Pin**
     another. Each change is saved at once (`PUT /goals/pinned`) and is the same on every device.
     **Ready** goes back. **Open the map** (from `sm`) goes to `/quests`.
   - Empty: "No goals yet." with **Add a goal**.

Home has no note: the journal stays at `/journal` ([journal](journal.md#screens)).

Opened again on the same day, Home starts from what it last showed on this device and reads again
behind it ([remembered views](../architecture/frontend.md#remembered-views)). Opened for the first time
that day, everything arrives together: `index.html` asks for `GET /views/home` beside the app's code
(`getHome`), so the answer is often there when the page is ([performance](../architecture/performance.md)).

Home reads again when you come back to its tab, and moves on to the new day at midnight. Every change made from Home reloads what it can move, so the cards follow: a session answered or
planned reloads every card; a habit ticked, frozen, or made reloads Habits, This week so far
(Habits kept), and the Challenge card; a next step ticked reloads Quests and today's sessions. A session's confirmation ("Session cancelled.") floats near the top of the
window and fades after five seconds (`StatusToast`), so the cards never move for it. Old addresses: `/today` redirects to `/`.

Route inventory with status: [navigation](../product/navigation.md).

## Tests

- `tests/services/test_week.py` — week so far: empty, sessions kept (done, didn't happen,
  unconfirmed, cancelled, later today, last week), a past *As of* day, sleep and screen from their own views
- `tests/domain/test_quests.py` — `sessions_kept`
- `tests/services/test_habit_views.py` — Habits kept the same on Home, This week, and the Habits page
- `web/src/lib/api.home.test.ts` — the early read is used once, for its own day only.
- `tests/api/test_views.py` — `GET /views/home` gives what each part's route gives; `GET /views/week-so-far`
- `web/src/components/home/StatusDetails.test.tsx` — the Sleep and Screen time detail windows
  open from the card's expand button: last night in full (in bed, bedtime, stages, goal met
  count, rhythm), today against the limit, top apps by minutes, the tip, and each window's link
  to its Stats page.
- `web/src/components/home/home.test.tsx` — the change labels and the seven-day span; Sleep (last
  night, change, a bar per day, Week view average over logged nights vs. last week with five week
  bars, empty, failing alone); Screen time (cap only for an active daily
  cap on all screen time, red over it, change from yesterday, the Good / Neutral / Bad split, the
  remembered Week view averaging days with screen time,
  empty); the
  sleep goal and screen limit sources, the top app, the goal line and a missing night's dash
- `web/src/lib/homeSphere.test.ts` — the orb's settings and their defaults, and older ones.
- `web/src/lib/orbPlace.test.ts` — the floating orb's place: the corner, dropping it, the sides, the
  dock, a smaller window, and an unreadable place.
- `web/src/components/orb/FloatingOrb.test.tsx` — its tools and their own choices, what waits today,
  the session that is on, holding and sliding to a page, the keyboard, adding to the Inbox, closing,
  sending while Atlas listens, moving it, hiding the focus tools on Home, and its setting.
- `web/src/lib/orbRail.test.ts` — every tile on the screen from nine places on three screens, the
  widest bend, the tile nearest the pointer, how tiles and glass swell together, the outline and mask.
- `web/src/components/home/PinnedQuests.test.tsx` — the days, streams, forecasts in words and the road's
  places; opening a goal, ticking its next step, pinning and ordering, a failed save, empty.
- `tests/services/test_pinned_goals.py` — which goals show, the checks on pins, a goal's figures.
- `web/src/lib/glassOrb.test.ts` — states and colours by sound and voice phase, RMS and the
  decibel scale, the level follower (fast rise, slow fall, any frame rate), breathing 1.0 → 1.03,
  1 + level × 0.18, voice lean, less motion (no breath, a third, never stopped, glow pulse),
  colour blending, easing, pixel ratio capped at 2.
- `web/src/lib/spectrum.test.ts` — log-spaced bands, every band at least one bin.
- `web/src/components/home/MiniMonth.test.tsx` — Monday-first six-week month, today an amber
  bead, the shown day's month and ring, opening the calendar from a day, the heading, and the pane.
- `web/src/components/home/HomeHero.test.tsx` — the quote and its author outside the panes, the two
  panes, no greeting, a day in the month opening the calendar, the date as the As of picker, the
  focus tools' rail, hiding it, and picking and remembering the background
- `web/src/components/home/DayDial.test.tsx` — the time in the middle, Start for the next session
  and for what is left of one, a session picked from the list and from the ring, nothing planned,
  another day
- `web/src/lib/dayDial.test.ts`, `web/src/lib/daylight.test.ts` — the ring's geometry, ticks, start
  labels, the session now or next; sunrise and sunset against known times
- `web/src/components/home/WeekCard.test.tsx` — a block's state, a block per session on its day,
  pressing one, asking about the oldest without an answer, moving a week at a time
- `web/src/lib/homeHero.test.ts` — background choices and their storage, the quote of the day, the
  focus tools' switch
- `web/src/lib/homeHabits.test.ts`, `web/src/lib/habitIcon.test.ts` — which habits show, never more
  than six, the stored choice; a habit's icon
- `web/src/lib/homeWeeks.test.ts` — the five Mondays, days to load, week averages over days with
  data only, the span labels, and the remembered Day / Week choice
- `web/src/components/home/HabitsTodayBlock.test.tsx` — the Habits card: what it loads, the
  one count beside a heading that opens the Habits page (no ring), the groups by time of day, reasons, progress, and
  streaks; ticking and unticking, then Home reloading; the row menu and Open habit keeping the As
  of date; a failed tick; New habit when there are none, and the not-scheduled wording; the tiles: ticking,
  the detail, the second ring and streak, choosing which show
- `web/src/components/quests/time/execution.test.tsx` — Home's sessions on This week: time range
  and path, Session done never completes the task, Outcome achieved from the More menu, a past session
  answered with Yes or No

## Status

Implemented (redesign brief phase 3; Cadence layout December 2026; sphere December 2026, replaced by the glass bento and orb 21 December 2026; Home
review round 2, 16 December 2026: short hero, four cards across, goal and limit lines, compact
To confirm, Quests tones, no note; Home rethink, 22 December 2026: the dial, one orb, the week of
blocks, habit tiles, [decision 0031](../decisions/0031-home-is-the-day-on-a-dial.md); the orb's curved rail and pinned quests,
24 December 2026, [decision 0034](../decisions/0034-curved-rail-and-pinned-goals.md)).
