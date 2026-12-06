# Focus

## Purpose

A calm, full-screen space for working without distraction. You open it from anywhere in the app
and it takes over the whole screen, on a computer or a phone, with one simple tool at a time. It
is a tool, not a tracker: nothing about a focus session is saved.

## Concepts

- **Focus space**: the shared full-screen shell. It hides the rail, the tab bar, the header, and
  every badge, keeps the screen on, and has one way out.
- **Mode** (shown as a "tool"): what fills the space. Clock is built; Timer (with Pomodoro),
  Music, and Image come in later cycles and show as **Coming soon** until then.
- **Controls**: Exit, the mode switcher, and Full screen, in one row at the top.

## Data model

None on the server. The last mode you used is kept on this device (`localStorage` key
`atlas-focus-mode`); a mode that is not built yet is never kept or opened.

## Rules and calculations

- **Which mode opens**: the `?mode=` in the address if it names a built mode, else the last mode
  used on this device, else Clock (`resolveFocusMode` in `web/src/lib/focus.ts`).
- **Full screen**: the header's Focus button asks the browser for full screen in the same tap
  (browsers only allow it from a tap or key press). The Full screen control toggles it later.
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
- **Leaving**: Exit, or Esc, leaves full screen and goes back to the page Focus was opened from
  (kept in the link's state; Home when there is none, such as a page load at `/focus`). In full
  screen the browser takes the first Esc to leave full screen; the next one leaves Focus.
- **Clock**: hours and minutes as the device's locale writes them (24-hour, or 12-hour with AM /
  PM set smaller beside the time), and the date underneath ("Sunday 6 December"). It turns over
  on the minute and catches up as soon as the tab is visible again (`clockFace`,
  `msUntilNextMinute`).

## API

None. Focus reads and writes nothing on the server.

## Screens

- `/focus` (`web/src/pages/FocusPage.tsx`): the focus space, outside the app shell. The controls
  row: Exit focus (✕) on the left, the tool switcher (Clock · Timer · Music · Image, the active
  one in the accent; tools not built yet are dimmed and turned off, "Coming soon") in the middle,
  Full screen / Leave full screen on the right. The mode fills the rest of the screen.
- Clock (`web/src/components/focus/ClockMode.tsx`): the time in very large light numerals
  (scales with the screen width), the date beneath it in `muted`.
- Entry: the **Focus** button in the header on every page ([navigation](../product/navigation.md#shell)).
  It is an icon on phones and icon plus label on wider screens.
- Colours come from the theme tokens only (`canvas`, `ink`, `muted`, `surface`, `line`, `accent`),
  so the space follows the active theme and style.

## Tests

- `web/src/lib/focus.test.ts`: which mode opens, unbuilt modes never open, the clock face in a
  24-hour and a 12-hour locale, time to the next minute.
- `web/src/pages/FocusPage.test.tsx`: Clock is on and the other tools are turned off, Exit and
  Esc go back to the page Focus was opened from, the controls fade and come back on a tap.

## Status

Phase 1 of the focus space (December 2026): the shell and Clock are built. Next: Timer and
Pomodoro, Focus music, Focus image, and a way to set up spaces (waiting on a reference design).
Whether focus sessions are saved, for example against a quest or a habit, is an open question.
