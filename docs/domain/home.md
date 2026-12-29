# Home

## Purpose

The single daily entry point, at `/`: what to do today, and where you stand. It merged the old
Home dashboard and the quest Today page ([redesign brief](../plans/redesign-brief.md) §5, phase 3),
and since December 2026 is a hero with your day on a dial, then a grid of cards, each a doorway
into its section ([decision 0031](../decisions/0031-home-is-the-day-on-a-dial.md)). Its wide layout,
square habit tiles and one-line quests are [decision 0037](../decisions/0037-designs-start-in-the-playground.md).

## Concepts

- **Block** — one self-contained part of Home. Each reads its own source and fails on its own:
  a block whose request fails says "Couldn't load this right now." and the rest still show.
- **Hero** — the top of Home: one quote a day, the day as a 24-hour dial with what comes next, and
  the month, over a background you choose. On a wide screen Sleep and Screen time are in it too. Its
  settings stay on this device.
- **Dial** — the day as a ring, midnight at the top: daylight, sleep, and sessions.
- **Orb** — a liquid glass orb in the middle of the dock (**Orb**, below) and moves with what it
  hears: a sound you pick, an input or a tab, or your voice while **Speak** listens. Sound is only
  measured as levels in the browser; nothing is recorded, kept, or sent.
- **This week so far** — four numbers for the local Monday up to the end of the *As of* day,
  computed when Home loads and never stored.

## Data model

Home stores one thing on the server, which goals are pinned to it (`goal.pin_rank`,
[quests](quests.md#containers-ambition-goal-milestone-side_quest)). On this device it keeps the hero background choice
(`atlas-home-background`: `dusk`, `sea`, `night`, `own`, or `plain`; default `dusk`) and your own
photo, shrunk to at most 2560px, in IndexedDB (database `atlas-focus`, store `images`, key
`home`; `web/src/lib/focusImageStore.ts`), the habits you chose for Home (`atlas-home-habits`, a JSON list of up to eight
slugs; `web/src/lib/homeHabits.ts`), and the orb's settings (`atlas-sphere`, the key kept from the point sphere it replaced, JSON:
`show` `everywhere` (default) | `off` (an older `on: false` reads as `off`, `home` as `everywhere`), `source` `atlas` | `input` |
`share` (default atlas), and the last picked input's `deviceId`; `web/src/lib/homeSphere.ts`), and that its menu has been opened once (`atlas-orb-found`), after which
the small arrow over it is gone. It reads sessions, tasks, habits, sleep, screen time, and the
library and challenges through their own endpoints (`GET /views/challenges`), plus
`GET /views/week-so-far`.

## Rules and calculations

`so_far` (`server/src/days.rs`) returns, for the week from the local Monday to the
end of `as_of`, four of the numbers of Prism → This week (`week_numbers`,
[this week](this-week.md)), each by reusing its section's own calculation:

- **Sessions kept** — `Kept` in `server/src/quests/sessions.rs`. Of the sessions starting
  in the week that are due an answer, how many were done. Due an answer: done, didn't happen
  (`missed`), or still planned after its end (unconfirmed). Cancelled sessions are left out, and
  so is a planned session that has not ended yet; a session marked done before its end counts as
  kept at once. With nothing due the number reads "—". Looking at a past *As of* day, "now" is
  the end of that day, so later answers do not count.
- **Habits kept** — `Kept` in `server/src/habits/views.rs`: across active habits,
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
the first eight, Priority first. A chosen habit that is archived is skipped. `homeTiles` places them:
eight places from 80rem, six below. Up to six tiles are three by two, more are four by two. When there
are more habits than places (or you chose more than fit), the last place is a link that says how many
are left out.

## API

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/views/home` | Everything Home shows, in one answer: `today`, `sleep`, `screen`, `screen_days`, `habits_day`, `habits_week`, `freezes`, `habits`, `week`, `challenges`, `quests`, `prism`, `energy`, each what its own route gives (`as_of`), the last two with 7 days of trend. `server/src/home.rs` | implemented |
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
date (*As of*) sits beside the dial, or in the month on a wide screen. The focus tools are on their
own page, [Tools](focus.md#screens). All of this is from 48rem; a phone has [its own arrangement](#on-a-phone).

**Hero** (`HomeHero.tsx`), full width under the header:

- **Layout**: the quote on the picture itself, then glass panes. From lg (64rem) they are one row,
  gap 20px, in the shares 0.98 : 1.72 : 1.12: the month, your day, and Sleep above Screen time
  above Energy (`StatusStack`). Below lg your day comes first with the month under it, and Sleep, Screen time and Energy are
  cards of their own. Content fills the screen, 24px from its edges.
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
  - *Beside it*: the date (from lg only on another day, in the pane's top right corner, since the month
    beside it marks today), which is the *As of* control (`AsOfControl` with `variant="hero"`): it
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
  the day Home shows, when it is not today, is on the warm glass pill of a chosen tab. Pressing the pane opens the large
  [calendar](calendar-view.md): on the day you press, or on the day Home shows from the heading
  (which has an expand icon) and anywhere else. A day lifts a little on hover and dips on press.
  A phone has no month pane; there the date's small calendar opens the same one. To show
  Home as of another day, use the date beside the dial, or **Show Home on this day** in the
  calendar.
- **Sleep, Screen time and Energy** (`StatusStack.tsx`, from lg): low cards (`StatusLine.tsx`), one above the other, as tall
  as the row. Each has its heading (a link to its page), the day's figure, one note and seven
  small bars, each named by its weekday's first letter. Sleep's note is the goal and the change from the night
  before ("goal 7h, ↓ 32m vs. Mon"); Screen time's is the limit ("of 3h", the figure red once
  over it) or the change from yesterday. Without data: "—" with "No data for last night" / "No data yet
  today"; one that failed says "Couldn't load this right now." A press anywhere else on the card
  opens the detail window described under **Cards**. There is no Day / Week switch here; the window has
  the weeks.
  - *Energy* (`EnergyLine.tsx`): this morning's [energy level](prism.md#energy), a word for it with what pulls
    it down ("Fair, after a short night"), and the last seven days on a scale to 100. Its window lists each
    part's score beside what it is compared with, the part that counts most first. Narrower than lg it is the
    same low card under Screen time.
- Behind everything, the background, under a light veil of the canvas colour so text stays
  readable. **Style** in the header (a palette icon, Home only; `StyleButton.tsx`; on a phone **Choose** in Settings → Appearance) opens **Home background**: the three focus scenes (Dusk,
  Sea, Night), **Yours** once you have a photo, and **Plain** (no picture), each as a thumbnail;
  **Use your own photo** (or **Replace your photo**) and **Remove your photo**. A photo that
  cannot be read says "Couldn't use that image. Try a JPEG or PNG." Removing your photo while it
  is shown goes back to Dusk.

**Orb** (`components/orb/`; drawing in `GlassOrb.tsx`, numbers in `lib/glassOrb.ts`, the sound in
`lib/orbPlayer.ts`), on every page but Focus: a liquid glass orb drawn on a 2D canvas
([decision 0025](../decisions/0025-canvas-glass-orb.md)), in the middle of the dock and a little larger than
it (68px, 62px on a phone; [decision 0040](../decisions/0040-the-orb-is-the-middle-of-the-dock.md)). It hides
and comes back with the dock, which stays while its menu is open and while Atlas listens or works.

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
- **Pressing it** speaks to Atlas, as **Speak** in the header does ([capture](capture.md#screens)): it rises
  a little and grows while Atlas listens, and another press sends what you said.
- **Dragging it up** (70px, 60px on a phone), holding it (260 ms) or pressing the right button opens its
  **menu**. On the way up it follows the finger and grows, and the menu starts to open round it; let go
  sooner and it returns to the dock. It opens straight above the dock: on a phone at the bottom of the
  screen, near the thumb, otherwise a little below the middle (`wheelCentre`). The page fades
  away and leaves the soft background picture. Still holding, slide to a section and let go, all in one movement; or let go and press.
- **The menu** (`OrbWheel.tsx`, places in `lib/orbWheel.ts`, contents in `useOrbMenu.tsx`): sections round the
  orb, clockwise from the lower left. They are one pane of glass with no rim and no lines, which runs far past
  them and fades into the page. A section answers over its whole face. Under the pointer or the focus
  light in its area's colour shines out of the orb onto the section, without an edge, the icon grows a
  little, and the others make room. It is one beam: from section to section it turns the short way round
  on a spring (`nearestTurn`) while its colour changes, and fades out when you point at nothing. A phone that can gives a tick from section to section. It can be
  turned around at any moment.
- **It has to keep up with a finger** on any computer: every part of the menu is drawn once and then only moves,
  scales and fades (`transform` and `opacity`). It uses no `filter`, `backdrop-filter` or shape that changes.
  While it shows, glass on the page stops blurring, and while it is open the page itself is not drawn
  (`data-orb` in `index.css`); Home gets the soft picture the other pages have behind them
  (`ChosenBackdrop`). With the dock hidden the orb is not drawn either.
- **First level**: Quests (what waits in the Inbox and the sessions to answer), Habits (those left
  today), Prism, Library, Tools, Sound, Add, and Settings. The counts are read for today whenever it
  opens (`useWaiting.ts`). Settings goes to its page; the others open their own sections:
  - Quests, Habits, Prism and Library: the section's tabs (`SECTIONS` in `lib/nav.ts`), with Balance and Season after Prism's Overview. While sessions wait
    for an answer, Quests has **To answer**, which goes to This week on Home.
  - Tools: Clock, Timer, Music, Image and **All tools**. Timer opens one more level: 25, 45 or 60 minutes,
    and first of all the session that is on or starts within the hour (`sessionTimerLink`).
  - Sound: below.
  - Add: what the open page creates (`useHeaderAdd`), then Task and Entry, as in the header.
- **Going inside**: the area you choose runs into the orb, which takes its colour and shows its icon and
  name, and its sections open.
- **Back and Close** have a fixed place at the bottom of the menu: **Close**, a light red, has all of it on
  the first level; inside an area **Back**, grey, takes the left half, so Close is always found in the same
  place. Back goes one level up, as does pressing the orb there or dragging it down. A press outside the menu
  closes it. On the way up from the dock the finger crosses Close, so Back and Close answer only once
  another section has.
- **With the keyboard**: on the orb, Enter or Space speaks and Arrow up opens the menu; the arrows, Home and
  End move round it, Escape goes one level up, Tab closes it.
- **Sounds**: the four Atlas sounds (Rain, Waves, Deep noise, White noise, the same as Focus →
  Music, at its volume; press the playing one to stop it; it keeps a faint light, as does Sound), **Follow an input** and **Follow a tab**. The
  menu stays open while you try them. An input opens **Follow an input** (`InputDialog.tsx`), the list of
  audio inputs (names show once one is allowed), with a note to pick a loopback (Stereo Mix on Windows,
  "Monitor of …" on Linux, a virtual cable on a Mac) to follow what the computer plays. A tab asks the
  browser to share one with its audio; the picture is dropped at once. While it follows, the menu offers
  **Stop following …**; ending the share stops it too. A refused permission, or a share without audio,
  says so at the bottom of the screen. Inputs and shares are only measured, never played back.
- **One player**: the orb and Focus → Music share it, so a sound carries on from page to page. When
  the orb is off, leaving Focus stops the sound, since nothing else on the page could.
- **Setting**: Settings → Appearance → **Orb**: In the dock, or Off. Off, the dock holds every page and Settings
  ([navigation](../product/navigation.md#shell)).
- **Cost**: the pixel ratio is capped at 2; it draws nothing while the tab is hidden, 20 frames a
  second at rest, and every frame with sound or voice, straight from the frame loop, never through
  React.
- **Less motion** (on Windows, Animation effects off): the orb does not breathe or zoom much (a
  third of the growth), and its menu fades in place; its ribbons keep folding at a third of the pace and it shows life by a slow
  opacity pulse of its glow. It never freezes (Giorgio's Windows PC has this on).

**Cards**, in rows: below `lg` **Sleep** and **Screen time**, side by side from `md` (from `lg` they are
in the hero); **This week** and **Habits** side by side from `lg` (1.42 : 1, or 1.12 : 1 while Habits has
four columns); the Challenge event card while one runs; and **Quests**. A phone
has [its own order](#on-a-phone). Each card is a pane of liquid glass over the background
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
   - **Sleep goal**: `goal` in the sleep view, [your sleep habit's](habits.md#sleep-goal), else 7h.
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
     how steady they are (as on Prism → Sleep), the average night, and the goal. At the bottom
     **Open Sleep** goes to Prism → Sleep. The window is built only while open.

   Links to Prism → Sleep. Display-only, like Sleep.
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
     are left out. This differs from the Screen time page's `daily_average`, which divides by
     every elapsed day.
   - **Details** (`ScreenDetails`): the same expand button ("Screen time details") or a press on
     the body opens a window. *Today*: today's total (red over the limit, with the change from
     yesterday), the Limit ("40m left" / "20m over" / "None set"), this week's and last week's
     average day, and today split into Good, Neutral, and Bad as one bar with minutes. *Most
     used today*: the top five apps, each with its category, minutes, and a bar against the top
     app in its kind's colour. *Last 7 days* and *Weekly average*: the card's bars, taller, with
     each bar's value, the limit line on the days. *Tip*: the dashboard's first insight. At the
     bottom **Open Screen time** goes to Prism → Screen time.

   Links to Prism → Screen time.
3. **This week** (`WeekCard.tsx`) — the week's sessions as blocks. The chip reads "2 of 5 sessions
   kept" (Sessions kept, from This week so far) on the current week.
   - *Days*: a column per day, Monday to Sunday, once the card is 30rem wide, each 18rem tall and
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
4. **Habits** (`HabitsTodayBlock.tsx`, `HabitTiles.tsx`) — up to eight habits as square tiles, on
   `GET /views/habits/week` for the *As of* week. The chip "5 of 12 done" counts every habit of the
   day, not only the tiles.
   - *A tile*: a ring cut into one piece per day the habit's target asks for, filled as you do them,
     with the habit's icon inside (a check once done today, and the tile is tinted). Days past the target
     fill a second, thin, lighter ring outside it, with "+1" after "5 of 5" (`target.extra`,
     [habits](habits.md#target-and-pace)). The flame shows the streak from 2 up. The icon comes from
     the data the habit reads, else words in its name, else its time of day (`lib/habitIcon.ts`).
   - *Pressing the ring* ticks or unticks the *As of* day; a data habit's opens its day menu, and a
     day that asks nothing opens the habit. Right-click for the day's actions. *Pressing the name*
     opens the same detail as the Habits matrix in a window, or a bottom sheet on a phone
     (`HabitDetailDialog.tsx`, [habits](habits.md#screens)).
   - *The grid* is three by two, or four by two from 80rem when there are more than six tiles
     (`homeTiles`, above). The last tile is then "+4 / All habits" when some are left out, and opens the
     Habits page, as the heading does.
   - **Choose** turns the tiles into a list of every active habit to tick, up to eight; **Ready** goes
     back. The choice stays on this device. The card keeps its width until you are done.
   - If the week cannot load, the card falls back to the day's scheduled habits by time of day as
     compact rows (`HabitDayList` with `compact`). After a change Home reloads the cards habits move;
     a failed write shows its message in the card. Empty: "No habits yet" with **New habit**; none
     chosen: "No habits on Home. Press Choose to pick up to eight."
5. **Challenge** (event card) — only while a challenge runs or waits for data, and for 3 days
   after one ends (`homeChallenges`, `HOME_RESULT_DAYS`), full width with an accent ring
   (`ChallengeBlock.tsx`): each challenge with its badge (in the tier's metal once earned), title,
   day line, completion in percent with the pace or "Gold earned", the tier bar, "Bronze so far ·
   Silver at 90%", and the reward ("You earned it: …" once earned). The heading ("Challenge" or
   "Challenges") links to `/habits/challenges` ([challenges](challenges.md#screens)).
6. **Quests** (`PinnedQuests.tsx`, a line in `GoalLine.tsx`, words and places in `lib/pinnedQuests.ts`) — the goals you pinned,
   up to three, from `GET /views/pinned-goals` ([pinned goals](quests.md#pinned-goals)).
   With none pinned, the first three active goals show.
   - *A line per goal*, with everything at once and nothing to open: its progress in a ring; its title
     (a link to it on the map) with "Done by 15 Mar, 5 weeks early", or why there is no forecast
     ("Going cold, 16 days"); its road; the hours of finished sessions in the last six weeks as bars
     (this week's done and planned hours on hover and for screen readers); and its next step.
   - *The road* runs from the day it began to its date, with its milestones and a glass bead for today;
     under it the milestone ahead and the date. Dates sit in time; milestones have none of their own, so
     they are spread in order, finished ones before today.
   - *The next step*: a tick (`PATCH /tasks/{id}` with `completed`, then Quests and today's sessions
     reload; "Couldn’t mark that done. Try again." when it fails), its title (what finishing it adds on
     hover), and **Start focus**. "No next step yet" without one.
   - A goal quiet for more than a week turns cold blue. Below 38rem of room the parts of a line stand
     under each other; the bars show from 46rem.
   - **Prioritise** lists the pins: drag them or use the arrows, **Unpin** (one always stays), **Pin**
     another. Each change is saved at once (`PUT /goals/pinned`) and is the same on every device.
     **Ready** goes back. **Open the map** (from `sm`) goes to `/quests`.
   - Empty: "No goals yet." with **Add a goal**.
7. **Balance** (`BalanceCard.tsx`), beside Quests from lg and under it when narrower — the figure with a corner per area,
   the [index](prism.md#areas-and-the-index) and its change in 30 days, the lowest area, and the running season's
   name. All of it leads to `/prism/balance`. Without data the corners read "no score".

Home has no note: the journal stays at `/journal` ([journal](journal.md#screens)).

Opened again on the same day, Home starts from what it last showed on this device and reads again
behind it ([remembered views](../architecture/frontend.md#remembered-views)). Opened for the first time
that day, everything arrives together: `index.html` asks for `GET /views/home` beside the app's code
(`getHome`), so the answer is often there when the page is ([performance](../architecture/performance.md)).

Home reads again when you come back to its tab, and moves on to the new day at midnight. Every change made from Home reloads what it can move, so the cards follow: a session answered or
planned reloads every card; a habit ticked, frozen, or made reloads Habits, This week so far
(Habits kept), the Challenge card, and Balance; a next step ticked reloads Quests and today's sessions. A session's confirmation ("Session cancelled.") floats near the top of the
window and fades after five seconds (`StatusToast`), so the cards never move for it. Old addresses: `/today` redirects to `/`.

Route inventory with status: [navigation](../product/navigation.md).

### On a phone

Under 48rem Home is `PhoneHome.tsx` ([decision 0041](../decisions/0041-a-phone-has-its-own-arrangement.md)): about half as
long, from the same request. In order:

1. **Now**: the dial, small and without its list (`DayDial compact`), beside what is on or next and **Start**.
2. **Did it happen?**: the oldest session without an answer, with **Yes**, **No** and **Plan again**, and how many more wait.
3. **Habits**: the tiles, three by two, and the Challenge event card while one runs.
4. **This week**: a bar per day for what it holds, filled as far as it is done. Press a day for its sessions.
5. **Sleep, Screen time, Energy** (`PhoneFigures.tsx`): three figures in one card; each opens its detail window.
6. **Quests**: a pinned goal per line with its progress and next step, to tick or to start. **Prioritise** picks them.
7. **Balance**: the figure, your balance as a number and the lowest area, leading to its page.
8. The quote.

The header holds the date and Add. The background is picked in Settings → Appearance.

## Tests

Scenarios are whole conversations with the server ([testing](../development/testing.md)).

- `demo` scenario — `GET /views/home` and its parts on several days; `quests` for pins
- `server/src/quests/pinned.rs` — forecasts
- `web/src/lib/api.home.test.ts` — the early read is used once, for its own day only.
- `web/src/components/home/StatusDetails.test.tsx` — the Sleep and Screen time detail windows
  open from the card's expand button: last night in full (in bed, bedtime, stages, goal met
  count, rhythm), today against the limit, top apps by minutes, the tip, and each window's link
  to its page.
- `web/src/components/home/home.test.tsx` — the change labels and the seven-day span; Sleep (last
  night, change, a bar per day, Week view average over logged nights vs. last week with five week
  bars, empty, failing alone); Screen time (cap only for an active daily
  cap on all screen time, red over it, change from yesterday, the Good / Neutral / Bad split, the
  remembered Week view averaging days with screen time,
  empty); the
  sleep goal and screen limit sources, the top app, the goal line and a missing night's dash
- `web/src/lib/homeSphere.test.ts` — the orb's settings and their defaults, and older ones.
- `web/src/lib/orbWheel.test.ts` — the menu fits four screens and opens low on a phone, sections fill it without
  a gap also while one is wider, Close keeps its place, every section answers over its whole face, and the
  light turns the short way round.
- `web/src/components/orb/DockOrb.test.tsx` — speaking and sending with a press, dragging up and sliding to an
  area, letting go too soon, holding, Back and Close, the keyboard, what waits today, the session that is
  on, and adding.
- `web/src/components/home/PinnedQuests.test.tsx` — forecasts in words and the road's
  places; a goal's line, a quiet goal, ticking its next step, a failed tick, pinning and ordering, a failed save, empty.
- `web/src/components/home/StatusStack.test.tsx` — the low cards: figure, note, bars, the limit, the
  detail window, no data, a failed read, Energy
- `web/src/lib/glassOrb.test.ts` — states and colours by sound and voice phase, RMS and the
  decibel scale, the level follower (fast rise, slow fall, any frame rate), breathing 1.0 → 1.03,
  1 + level × 0.18, voice lean, less motion (no breath, a third, never stopped, glow pulse),
  colour blending, easing, pixel ratio capped at 2.
- `web/src/lib/spectrum.test.ts` — log-spaced bands, every band at least one bin.
- `web/src/components/home/MiniMonth.test.tsx` — Monday-first six-week month, today an amber
  bead, the shown day's month and ring, opening the calendar from a day, the heading, and the pane.
- `web/src/components/home/HomeHero.test.tsx` — the quote and its author outside the panes, the two
  panes, no greeting, a day in the month opening the calendar, the order of the panes, the date as the As of
  picker, and picking and remembering the background
- `web/src/components/home/DayDial.test.tsx` — the time in the middle, Start for the next session
  and for what is left of one, a session picked from the list and from the ring, nothing planned,
  another day
- `web/src/lib/dayDial.test.ts`, `web/src/lib/daylight.test.ts` — the ring's geometry, ticks, start
  labels, the session now or next; sunrise and sunset against known times
- `web/src/components/home/WeekCard.test.tsx` — a block's state, a block per session on its day,
  pressing one, asking about the oldest without an answer, moving a week at a time
- `web/src/lib/homeHero.test.ts` — background choices and their storage, the quote of the day
- `web/src/lib/homeHabits.test.ts`, `web/src/lib/habitIcon.test.ts` — which habits show, never more
  than eight, the grid and the link to the rest, the stored choice; a habit's icon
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
- `web/src/components/home/PhoneHome.test.tsx` — a phone's question about the oldest session without an answer

## Status

Implemented (redesign brief phase 3; Cadence layout December 2026; sphere December 2026, replaced by the glass bento and orb 21 December 2026; Home
review round 2, 16 December 2026: short hero, four cards across, goal and limit lines, compact
To confirm, Quests tones, no note; Home rethink, 22 December 2026: the dial, one orb, the week of
blocks, habit tiles, [decision 0031](../decisions/0031-home-is-the-day-on-a-dial.md); the orb's curved rail (replaced) and pinned quests,
24 December 2026, [decision 0034](../decisions/0034-curved-rail-and-pinned-goals.md); three wide rows, square
habits, a line per goal, 27 December 2026, [decision 0037](../decisions/0037-designs-start-in-the-playground.md); the orb in the dock with its menu round
it, 27 December 2026, [decision 0040](../decisions/0040-the-orb-is-the-middle-of-the-dock.md)).
The phone's own arrangement, 28 December 2026, [decision 0041](../decisions/0041-a-phone-has-its-own-arrangement.md).
Balance and Energy came with [Prism](prism.md)'s screens the same day. Open notes for the next draft are in
[design changes](../development/design-changes.md#open-notes).
