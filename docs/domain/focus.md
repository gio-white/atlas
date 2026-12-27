# Focus

## Purpose

A calm, full-screen space for working without distraction. You open it from anywhere in the app
and it takes over the whole screen, on a computer or a phone, with one simple tool at a time. It
is a tool, not a tracker: nothing about a focus session is saved.

## Concepts

- **Focus space**: the shared full-screen shell. It hides the dock, the header, and
  every badge, keeps the screen on, and has one way out.
- **Mode** (shown as a "tool"): what fills the space: **Clock**, **Timer** (Pomodoro or a plain
  countdown), **Music** (ambient sounds), or **Image** (a calm picture). A tool stays mounted once
  opened, so a timer keeps counting and music keeps playing while another tool is on screen.
- **Block**: one stretch of a timer: a countdown, or a Pomodoro focus block, short break, or long
  break.
- **Controls**: Exit, the tool switcher, and Full screen, in one row at the top.

## Data model

None on the server, and focus sessions are not saved (the owner's decision, December 2026).
Preferences stay on this device in `localStorage`: `atlas-focus-mode` (last tool),
`atlas-focus-timer` (timer settings, JSON), `atlas-focus-sound` and `atlas-focus-volume`,
`atlas-focus-image` (which picture) and `atlas-focus-image-time` (`on` / `off`). The clock style
(`atlas-clock-style`) is shared with Home ([design system](../product/design-system.md#clock-face)). Your own image is
kept in IndexedDB (database `atlas-focus`, store `images`, key `own`; Home's background photo uses key `home` in the same store, [home](home.md#screens)), shrunk to at most 2560px on
its longest side as a JPEG.

## Rules and calculations

- **Which mode opens**: the `?mode=` in the address if it names a mode, else the last mode
  used on this device, else Clock (`resolveFocusMode` in `web/src/lib/focus.ts`).
- **Full screen**: the header's Focus button asks the browser for full screen in the same tap
  (browsers only allow it from a tap or key press), unless the app is already in full screen. The
  Full screen control, or F, toggles it later. Leaving Focus gives the screen back only if Focus
  took it: an app you had put in full screen yourself stays so
  (`web/src/components/shell/useFullscreen.ts`, [navigation](../product/navigation.md#shell)).
  Where the browser has no Fullscreen API (iPhone Safari), the control is hidden and the space
  still covers the whole app.
- **Screen stays on**: the space asks for a Screen Wake Lock when it opens and again each time
  the tab comes back into view (the browser drops the lock when the tab is hidden), and releases
  it when you leave. A browser without the API, or one that refuses (battery saver), lets the
  screen sleep as usual.
- **Controls fade**: they show on open and on any pointer movement, tap, or key press, and fade
  after 3 seconds without one (`CONTROLS_HIDE_MS`). A mouse resting on them, or keyboard focus
  inside them, keeps them up; a tap or click on them does not. The pointer is hidden while they
  are hidden.
- **Leaving**: Exit, Esc, or the browser's Back goes back to the page Focus was opened from
  (kept in the link's state; Home when there is none, such as a page load at `/focus`). In full
  screen the browser takes the first Esc to leave full screen; the next one leaves Focus.
- **Clock**: hours and minutes, 24-hour on every device, and the date underneath ("Tue 22 Dec"). It turns over
  on the minute and catches up as soon as the tab is visible again (`clockFace`,
  `msUntilNextMinute`).
- **Timer, Pomodoro** (`web/src/lib/focusTimer.ts`): focus 25 min, short break 5, long break 15,
  a long break after every 4th focus block, each adjustable (focus 5–120, short 1–30, long 5–60,
  every 2–8 rounds; steps of 1 up to 10 and 5 above). The first block is focus. When a block ends
  a soft three-note chime plays and the next block is readied, waiting for Start. **Skip** ends the
  block early and readies the next one (a skipped focus block counts toward the long break).
  The label reads "Focus · round 2 of 4", "Short break", or "Long break".
- **From a habit or a task**: a habit's **Start 25m focus** ([habits](habits.md#screens)) or a
  task's **Start focus** ([quests](quests.md#the-details)) opens
  `/focus?mode=timer&for=<name>&minutes=25` (`timerLinkFor`): Timer starts a Pomodoro focus
  block of that length at once and puts the name after the phase ("Focus · Meditate"). The
  length is not saved to your timer settings, and nothing about the block is recorded.
- **From a session**: **Start** on Home's dial ([home](home.md#screens)) adds `&session=<id>`
  (`sessionTimerLink`). The focus block is then exactly as long as the session (or what is left of
  it), 1 minute to 12 hours, under the line "Marks the session done at the end". When the time is up
  it calls `POST /time-blocks/{id}/complete` and says "Session done"; if that fails, "Couldn’t mark
  the session done. Answer it on Home." Skip leaves the session planned, Reset starts it over, and
  leaving Focus early changes nothing.
- **Timer, Countdown**: presets 5, 10, 15, 25, 45, 60 minutes, or 1–180 with the stepper. At zero
  it chimes, reads "Time’s up", and stops; Reset readies it again.
- **Time left** is always the block's end time minus now, so it stays right when the tab sleeps;
  it is rounded up and shows on the face as mm:ss ("04:59"), or h:mm:ss for a block of an hour
  or more, so the face keeps the same cards for the whole block (`formatTimerFace`); the tab title
  shows m:ss while running. Settings
  and the timer kind can only be changed while the timer is fresh (not started since Reset);
  changing them resets it. Space starts and pauses while Timer is on screen. Pause, Reset, and
  Skip fade with the controls while running; Start / Pause never does.
- **Music** (`web/src/lib/focusAudio.ts`): four sounds made in the browser with the Web Audio API,
  no files or streaming: Rain (pink noise, band-limited 400 Hz–7 kHz), Waves (brown noise under
  900 Hz swelling about every 11 seconds), Deep noise (brown noise under 1.2 kHz), White noise
  (softened above 9 kHz). Each is an 8-second stereo noise loop with a crossfaded seam. One plays
  at a time; picking a sound plays it; volume 5–100% (default 50%) fades smoothly. It is the
  orb's player (`web/src/lib/orbPlayer.ts`), so the sound carries on when you leave Focus and the
  floating orb stops it; when the orb is not on every page, leaving Focus stops it
  ([home](home.md)).
- **Image**: three built-in SVG scenes (Dusk, Sea, Night; artwork keeps its own colours) or your
  own photo ("Use your own", then "Replace" or remove). **Show the time** puts a large clock on
  top. The picker fades with the controls.

## API

Focus has no endpoints of its own and reads nothing. A timer started from a session calls
`POST /time-blocks/{id}/complete` once, when its time is up ([time blocks](time-blocks.md#api)).

## Screens

- `/focus` (`web/src/pages/FocusPage.tsx`): the focus space, outside the app shell. The controls
  row: Exit focus (✕) on the left, the tool switcher (Clock · Timer · Music · Image, the app's
  `Segmented` with an icon each from `md`; `?mode=` keeps it in the address) in the middle,
  Full screen / Leave full screen on the right, all 44px glass capsules. Behind the tools is the
  background you chose for Home, softened as on every page (`ChosenBackdrop`, `AmbientLight`). The
  space and each tool fade in over 320ms while the tool rises 10px (`focus.css`; still with
  reduced motion). A phone on its side gets tighter spacing (the `low` variant).
- Clock (`web/src/components/focus/ClockMode.tsx`): the time in very large on the shared clock face
  (flip cards by default, Home's glass ones made solid so a turning digit never
  shows through, [design system](../product/design-system.md#clock-face); scales with
  the screen, up to 16rem), a thin line that fills once a minute, and the date.
- Timer (`TimerMode.tsx`): Pomodoro / Countdown switch, the block label, the time left very large on
  the same clock face (each second flips), then how far along you are: while focusing, one piece per
  round up to the long break, finished rounds full and the current one filling; in a break one line
  in `good`, in a countdown one line in the accent. Then Reset, Start / Pause (the glowing play
  bead), Skip; while fresh, a glass panel with the settings steppers (or countdown presets
  and a stepper) underneath. The panel's place keeps a fixed height, also while hidden, so the face
  never moves when you switch Pomodoro / Countdown, change a setting, or press Start.
- Music (`MusicMode.tsx`): a glass player with a wave of bars, Play / Pause, the sound's name with
  Playing / Paused, and the volume; under it a glass tray with the four sounds, the warm pill gliding
  to the one chosen. The wave is drawn, not measured: it moves at a pace set for each sound (rain
  quick, waves slow) and rests when paused.
- Image (`ImageMode.tsx`, `scenes.tsx`): the picture over the whole screen, fading in when you change
  it, controls on top, and a glass tray at the bottom: a small view of each picture (Dusk, Sea,
  Night, Yours) with a tick on the one shown, **Show the time**, Use your own / Replace, and remove.
  The time over a picture uses the clock face’s `image` tone (dark glass cards, white digits) with
  the date under it.
- `/tools` (`web/src/pages/ToolsPage.tsx`, `components/focus/tools.css`), in the dock as **Tools**: a card per
  tool with its name and a small picture of it; one press opens that tool in the focus space.
- Entry: the Tools page, and the **Focus** button in the header on every page but Home
  ([navigation](../product/navigation.md#shell)).
- Colours come from the theme tokens and your colour, so the space follows the active theme.

## Tests

- `web/src/lib/focus.test.ts`: which mode opens, the clock face in a
  24-hour time in any locale, time to the next minute.
- `web/src/components/shell/FullscreenButton.test.tsx`: full screen on and off, F and when it is
  ignored, no button without browser support, leaving Focus gives back only the screen it took.
- `web/src/lib/focusTimer.test.ts`: start, pause, resume from the clock; a block ending readies
  the break; the long break after every fourth block; countdown stops at zero; skip; stored
  settings clamped; time left format and round label.
- `web/src/lib/focusAudio.test.ts`: noise levels, brown smoother than white, the loop seam.
- `web/src/lib/focusImageStore.test.ts`: shrinking a photo keeps its shape and never enlarges.
- `web/src/components/clock/ClockDigits.test.tsx`, `web/src/lib/clockStyle.test.ts`: one card per
  digit, only changed digits flip, reduced motion skips the flip, the style setting switches faces.
- `web/src/pages/ToolsPage.test.tsx`: a card per tool, each opening its own.
- `web/src/pages/FocusPage.test.tsx`: opens on Clock, switching tools and remembering the last
  one, a Pomodoro block running into a short break, Exit and Esc go back to the page Focus was opened from, the controls fade and come back on a tap; a session's timer runs its own length, marks it done, says when that failed, and leaves it alone on Skip.

## Status

Built (December 2026): the shell, Clock, Timer and Pomodoro, Music, and Image. Next: a way to set
up and manage spaces (waiting on a reference design from the owner). Focus sessions are not
saved, by decision; streaming music is out of scope for now.
