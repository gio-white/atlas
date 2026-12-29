# Without the computer

Atlas runs on your computer. The phone reaches it over Tailscale, so when the computer sleeps, is
off, or the phone has no network, there is nobody to ask. The app still opens, shows what it last
saved, and keeps a few kinds of change to send later. Why it works this way:
[decision 0039](../decisions/0039-the-phone-keeps-a-copy.md).

All of it needs the browser's `caches` and service workers, which only a secure address has:
`localhost`, or the `https://….ts.net` address that `tailscale serve` gives. At a plain `http://`
address on the network Atlas works as a web page, without any of this.

## On the Home Screen

`web/public/manifest.webmanifest`, `apple-touch-icon.png`, the `icon-*.png` files, and the `meta` tags
in `web/index.html` let a phone install it: in Safari, Share → Add to Home Screen. It then opens full
screen, under its own icon (the day dial). The page runs to the edges of the screen
(`viewport-fit=cover`), so anything fixed to the bottom adds `env(safe-area-inset-bottom)`, and the
body keeps clear of the notch when the phone lies on its side. `theme-color` follows the theme
(`lib/theme.ts`).

## The app's own files

`web/src/service-worker.js` keeps the page and every file in `assets/`; the build writes it to
`dist/service-worker.js` with the list of files and the build's name (`serviceWorker` in
`web/vite.config.ts`). Fonts for alphabets Atlas is not written in are left out.

- **The page** comes from the computer when it answers within 1.5 seconds, so an update shows on the
  next open. Otherwise, or when Tailscale answers 502, 503 or 504 in its place, the kept page is used.
- **Files in `assets/`** come from the kept copy: their names change when their content does.
- **Data** never goes through it.

It is registered in a built app only (`keepAppFiles`), never by the dev server.

## What you see

`web/src/lib/offline.ts`, used by every read in `lib/api.ts`:

- Each good answer to a `GET` is saved on the device under its address, at most 200, oldest dropped
  first. `/phone`, `/export`, `/import` and `/calendars` are never saved. Each build has its own
  copies, since the shapes may change.
- A read that fails, or has no answer after 2.5 seconds, asks for `/favicon.svg` (2.5 seconds at
  most). If that answers, the read is only slow and is waited for. If not, the computer is **away**:
  saved answers are used at once from then on.
- While away it looks again every 15 seconds, when you open the app, when the phone gets a network,
  and when you press **Try now**.
- Six seconds after opening, and when you come back to the app, at most every ten minutes,
  `saveForOffline` (`lib/pageViews.ts`) reads what no page has asked for yet: Habits (week and month)
  with each habit's pane and page, this week's Plan, the Inbox's captures and notes, the Library, Prism with Balance and Season,
  Health in its three ranges,
  and **tomorrow's** Home and Habits.

**Which day opens** (`useShownDay`): today, if its Home is saved. It was saved the day before, so the
next morning opens on its own day with nothing ticked. After more than a day away, the last day the
computer was seen, marked *As of* as any other past day.

Not saved unless you opened them: Library insights, other weeks and days, and the Settings pages that read
data. They say that the computer can't be reached.

## What you can change

`web/src/lib/waiting.ts` keeps these on the device (`atlas-waiting` in `localStorage`), in the order
you did them:

| Change | From |
| ------ | ---- |
| A habit's day: done, not done, or your answer taken back | Home, Habits, a habit's page |
| A habit's note for a day | a habit's pane |
| A new task for the Inbox | Add → Task |
| A typed capture | the Inbox |

They clash with nothing on the computer. Everything else (completing or moving a task, sessions,
freezes, voice, settings) says that it can't be saved, as before.

- A habit's day or note waits once: a later answer takes the place of the one before.
- Saved pages show waiting ticks and notes as you left them (`asYouLeftIt`), by the same rule that
  shows a tick before the server has judged it (`paintedResult`). Streaks, targets and Habits kept
  stay as the server last gave them. Home is saved whole, so after a tick its cards are read from that
  one answer (`loadHome`).
- When the computer answers, they are sent one at a time, oldest first; then the open page reads again
  (`useBack`). If it falls silent halfway, the rest stays.
- One that the server refuses (a habit deleted meanwhile) is set aside and named in the list, and the
  rest goes on.
- Each carries an `x-atlas-once` name, so a change whose answer got lost is not made twice
  ([API conventions](api-conventions.md#done-once)).
- A capture and a task get the time they are sent, not the time they were written.

## What it says

`components/shell/OfflineNote.tsx`: a glass capsule above the dock, "Offline · 2 to send", over the
page so nothing moves. Pressing it says when the computer was last seen and lists what waits, with
**Try now**. After sending, a short message near the top: "Everything you did offline is saved."

## Tests

`web/src/lib/offline.test.ts` (computer off, silent, behind Tailscale, answers lost, refusals),
`web/src/pages/HomePage.offline.test.ts` (Home's cards after a tick),
`web/src/components/shell/OfflineNote.test.tsx`, `server/src/web/once.rs`. The service worker has no
automatic test: after changing it, build, open Atlas, stop the server, and open it again.
