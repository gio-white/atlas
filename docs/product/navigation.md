# Navigation

The dock, the tabs inside each destination, every SPA route, and the redirects from old
addresses. Each route path in `web/src/App.tsx` must appear in a table below;
`web/src/docs-drift.test.ts` fails otherwise. Home and Habits are in the main
bundle; every other page is its own chunk, fetched when the browser is idle after the first screen.
Page behaviour is described in each feature's doc under [domain/](../domain/) (section
**Screens**).

The structure comes from the [redesign brief](../plans/redesign-brief.md) and
[decision 0007](../decisions/0007-five-destinations-on-a-rail.md); the dock that replaced the rail is [decision 0021](../decisions/0021-bottom-dock-navigation.md). The brief lands in phases;
this page describes what is built now. **Phases 1 (the shell), 2 (Settings), 3 (Home), 4 (Stats, now Prism), 5 (Library and Plan names, Not scheduled yet), and 7 (the visual pass: one accent, [design system](design-system.md#colour)) are built; phase 6 (habit links) has its API but no screen yet.** Other
pages keep their earlier content; the notes marked *until phase N* say what is still temporary.

## Destinations

Six destinations plus Settings. Labels, order, and addresses live in `web/src/lib/nav.ts`.

| Destination | Address | Tabs inside | Marked active on |
| ----------- | ------- | ----------- | ---------------- |
| Home | `/` | none | `/`, and `/journal` (Earlier notes, reached from Home) |
| Quests | `/quests` | Main quests · Side quests · Inbox · Plan | everything under `/quests` |
| Habits | `/habits` | Habits · Challenges (a centred glass switch) | everything under `/habits` and `/habit` |
| Prism | `/prism` | Overview · This week · Sleep · Screen time · Health | everything under `/prism`, with Balance and Season |
| Library | `/library` | Shelf · Videos · Books · Podcasts · Music · Insights | everything under `/library` |
| Tools | `/tools` | none | `/tools` |
| Settings | `/settings/appearance` | Appearance · Screen time setup · Devices · Claude · Metrics · All entries | everything under `/settings` |

`/habits` and `/habits/week` are also API addresses (the list of habits, and `GET /habits/{slug}`);
the server sends the SPA for a browser's page load there ([frontend](../architecture/frontend.md)).
The habits rebuild ([habits brief](../plans/habits-brief.md), [habits plan](../plans/habits-plan.md))
is complete. Its Day and Week tabs became one page in December 2026
([decision 0013](../decisions/0013-habits-one-page-week-calendar.md)): `/habits/week`, `/habit`,
and `/week` redirect to `/habits`.

## Shell

`web/src/components/Layout.tsx` and `web/src/components/shell/`.

- **Dock** (every screen size): no rail and no tab bar. A floating glass rail at the bottom centre,
  over the page above the safe area, holds the orb
  in its middle (below) and one icon per destination beside it: Home, Quests, Habits, then Prism, Library,
  Tools. Settings is in the orb's menu. Under 768px it is Home and Quests, then Habits and Prism, 66px tiles
  (56px on a screen of 360px or less) with the name under the icon, and Library and Tools are in the menu too. With the
  orb off it holds all six on every screen, then a hair-thin divider and Settings. There is
  no logo. Each icon sits on a 44px tile, 52px wide from 768px (36px without the orb on a screen of
  360px or less). The page you're on has its icon in
  your colour on a soft highlight, and carries `aria-current="page"`; the others are dim. When you
  change page the highlight glides to the new icon (it moves on the press, not when the page has
  loaded). Pointing at an icon plays its small motion (the roof lifts, the map unfolds, the arrows
  shift apart, the small prism inside the larger turns, the leaning book stands up, the timer's hand sweeps, the gear turns a quarter) and its name
  slides out above it, over the page; on a touch screen the motion plays when its page opens. Pressing a tile sinks it to 0.94 and it springs back past 1. Icons are house, map,
  repeat arrows, a prism (a hexagon in a hexagon), books, a timer, and a gear; none is a quest level icon (compass, flag, diamond,
  bookmark, scroll).
  - Keyboard: the dock is one tab stop (the page you're on, or the first icon when that
    page is only in the menu) and the orb the next; the arrow keys move between icons
    and wrap, Home and End jump to the ends, Enter opens. Focus shows a frosted ring.
  - Pages use the full width: 16px gutters on phones, 24px from 768px, and 112px at the bottom so a page's end can
    scroll clear of the dock.
- **Offline** (only while the computer is away or something waits to be sent): a glass capsule above
  the dock, "Offline · 2 to send". Pressing it lists what waits, with Try now
  ([without the computer](../architecture/offline.md)).
- **Hiding the dock**, the orb with it (`web/src/components/shell/Dock.tsx`, `web/src/lib/dock.ts`): Settings →
  Appearance → **Dock** is **Hide until needed** (the default) or **Always show**. Hidden, the
  dock slides down out of view and leaves a small glass handle at the bottom centre.
  - With a mouse it shows for 1.8 s when Atlas opens, then hides. It comes back when the
    pointer moves within 64px of the bottom, no further sideways than the dock plus 120px
    (or onto the bottom 6px anywhere), and hides 0.7 s after the pointer leaves that zone
    (which grows to 120px while shown, to cover the icons' labels).
  - On a touch screen it shows until you scroll down (past the first 80px), and comes back
    when you scroll up or reach the end of the page.
  - Anywhere, pressing the handle shows it, and tabbing into the dock shows it and keeps it
    while focus is inside. The hidden dock stays in the tab order and in the accessibility
    tree; the handle is for pointers only.
  - Reduce motion: it shows and hides without sliding; the highlight jumps instead of gliding, and
    icons do not play or sink.
- **What waits on Quests**: tasks still to sort and sessions that ended without an answer, both from
  `GET /views/inbox`, show as one number in a glossy amber glass bead on the Quests icon in the dock, the same as in
  the orb's menu. The Inbox tab has the tasks alone. In the dock a new count
  pops in and the old one collapses, and the bead lags a beat behind when the pill moves. It
  refreshes on every
  navigation and whenever a screen changes the Inbox or answers a session (the `atlas:inbox-changed` window event),
  and is hidden at zero. On the Inbox tab the badge keeps a two-digit slot while it loads or
  reads zero, so the centred tabs never slide ([layout stability](design-system.md#layout-stability)).
- **Section tabs** (in the header, `Header.tsx`; the pages in `SectionLayout`): on a tab of a
  destination with sub-pages (Quests, Habits, Prism, Library, Settings) the header's centre shows the
  tabs as a glass segmented control (`SegmentedNav`): one capsule, a segment per tab, and the
  same warm glass pill as the dock under the active tab, gliding when you switch. Quests sets
  **Plan** apart with a thin divider, and its **Inbox** tab carries the count. Habits' tabs are
  **Habits** and **Challenges**. Each tab has its own address, so links and the back button work.
  Below 64rem (a tablet, a phone) the page title makes room for them and they have shorter names (Main, Side, Week, Screen) and scroll sideways if they must. Balance and
  Season, opened from Prism's Overview, keep the tabs with Overview lit (`pages` in `lib/nav.ts`). Detail pages
  (a side quest, a habit) show no tabs. Every page sits over the background
  chosen for Home.
- **Page title** (`TitleTrail` in `Header.tsx`, from `pageTitle` in `web/src/lib/nav.ts`): every
  page but Home shows its title in the header, never in the page body. It is the destination's
  dock icon on a small warm glass bead, then the title in bold: the section's or destination's
  name (Quests, Habits, Prism, Settings, Library). A page inside another shows a trail, the page
  above as a quiet link, a chevron, then its own name: **Habits › Call family** (the habit's name, passed by the page with `useHeaderTitle`),
  **Home › Earlier notes**, **Prism › Balance** (beside the tabs, below 80rem, only its own name). A side quest shows its name large in the page itself, so the header
  holds only the way back up, each part a link with a chevron after it: **Quests › Side quests ›**.
  Pointing at the title plays the icon's motion. In the page body a page keeps its name only as a
  screen-reader heading (`PageHeader`, `HabitsHeader`), then its short
  description and actions. On a phone, where there are
  tabs, the title is for screen readers only.
- **Header on a phone** (`PhoneHeader.tsx`, under 48rem, [decision 0041](../decisions/0041-a-phone-has-its-own-arrangement.md)): one row, 68px
  high on every page: the section's tabs, or the title, and **Add** as a round + button. Home shows the date there. While
  another day is chosen the date and **Back to today** take the place of the tabs, except on Plan, which shows its own
  day. **Focus** and **Full screen** are in the orb's menu and on Tools; **Speak** is the orb, or a button here while the orb is off.
- **Header** from 48rem (`Header.tsx`): the same compact row on every page but Home: the date as a frosted capsule ("Mon,
  21 Dec 2026"), which is also the **As of** control; the page title and
  section tabs (above); **Focus**, **Full screen**, **Speak**, and **Add**. A fading hairline runs under it. On Home the date moves beside the
  dial (still the **As of** control; on a wide screen the month has it), so Home's header holds
  **Style**, **Full screen**, **Speak**, and **Add**. It sticks
  to the top on every page except Home, where it floats over the hero with no bar behind it;
  elsewhere it has the same frosted bar and fading hairline on every page, Habits included.
  - Pressing the date opens a [small calendar](../domain/calendar-view.md#screens) under it: pick
    a day, or **Open calendar** for the large one. While another date is chosen it reads
    "As of 7 Nov 2026" in the attention colour, with **Back to today** ("Today" on narrow
    screens). The date is kept in the address as `?on=`. On Season it is today's and can't be pressed; `?on=` stays
    for the other pages.
  - **Style** (Home only) is a palette icon, named "Style" on hover and to a screen reader; it
    opens Home's background picker ([home](../domain/home.md#screens)).
  - **Focus** opens the focus space ([focus](../domain/focus.md)) and, where the browser allows,
    full screen in the same tap. It is a round glass icon button, named "Focus" on hover and to
    a screen reader, and remembers the page you came from for Exit.
  - **Full screen** puts the whole app in full screen, and **Leave full screen** brings it back
    (`FullscreenButton.tsx`, `useFullscreen.ts`). It is a round glass icon button whose arrows point
    out, then in. **F** does the same, except while you type, with a modifier key, or with a dialog
    or menu open; Esc also leaves, as in any browser. Full screen lasts as you move between pages.
    The button is not shown where the browser has no full screen for pages (iPhone Safari).
  - **Speak** records a voice capture for the Inbox: a glowing cyan glass pill (solid cyan in
    light), red while it listens, with a floating panel under the header
    ([capture](../domain/capture.md#screens)).
  - **Add** (a quiet pill) opens a menu. First comes what
    the open page creates (`useHeaderAdd`): **Ambition** and **Goal** on Main quests, **Side quest**, **Habit**,
    **Challenge**, **Title** in the Library, **Session** on Plan (on a phone), **Metric** in Settings → Metrics. Then, everywhere, **Task** (a one-field dialog that adds the title to the Inbox,
    like the Inbox's own capture field) and **Entry** (the New entry dialog,
    [trackers and entries](../domain/trackers-and-entries.md#screens)).
- **A new day**: without `?on=`, an open tab moves on to the new day at midnight, or when you come
  back to it (`useToday`).
- **What follows you between destinations**: only the As of date (`?on=`). A page's own filters
  stay with that page.
- **The orb** is the middle of the dock on every page but Focus. A press speaks to Atlas. Drag it up,
  hold it, or press the right button, for its menu: every page and tab, the focus tools, sounds, Add and
  Settings, level by level, with Close and Back always in the same place ([home](../domain/home.md)).
- There is no profile dialog, avatar, logo, or "Home" link above page titles: the dock is always
  a reach away. The theme, colour, clock style, cards (Frosted or Solid), the orb (In the dock or Off), and dock (Hide until needed or Always show) are in Settings → Appearance.

## Routes

| Path | Page | Status |
| ---- | ---- | ------ |
| `/` | Home: a quote a day, the day as a 24-hour dial (the date as the As of picker, what comes next with Start, the day's sessions), the month, which opens the large [calendar](../domain/calendar-view.md), and on a wide screen Sleep, Screen time and Energy beside them, over a full-screen background you pick; then glass cards: Sleep, Screen time, This week (a block per session, asking about the ones without an answer), Habits (up to eight you choose, as square tiles), Quests (a line per pinned goal), Balance ([home](../domain/home.md)) | implemented |
| `/journal` | Earlier notes: the journal notes before today, newest first; no longer linked from Home since Home's note was removed (16 Dec 2026) ([journal](../domain/journal.md#screens)) | implemented |
| `/focus` | Focus: a full-screen space outside the shell (no dock or header) with one tool at a time: Clock, Timer (Pomodoro or Countdown), Music (ambient sounds made in the browser), Image (built-in scenes or your own photo); `?mode=` picks the tool; keeps the screen on, controls fade, Exit or Esc goes back to where you were ([focus](../domain/focus.md)) | implemented |
| `/quests` | Quests → Main quests: one ambition at a time as a map of streams (tasks into milestones into goals into the ambition), or everything as a nested table with a search (`?view=table`), with the details of the chosen item beside it (`#goal-4`); new ambition and guided new goal ([quests](../domain/quests.md#the-map)) | implemented |
| `/quests/side-quests` | Quests → Side quests: side quest cards with progress and standalone tasks; new side quest | implemented |
| `/quests/inbox` | Quests → Inbox: always-focused capture (Enter adds a title); each item can be edited, organized into any ambition, goal, milestone, chapter, or side quest (search picker), made standalone, turned into a new item, or archived ([quests](../domain/quests.md#screens)) | implemented |
| `/quests/plan` | Quests → Plan: tasks to place beside a week, or one day, of sessions by hour (`?on=` picks the day); drag a task or press it and then a time, drag a session to move it or its edge to change its length, click it to edit, complete, cancel, or delete; Google calendars show beside sessions and toggle per calendar ([calendars](../domain/calendars.md)). Returning from Google sign-in adds `?calendar=connected` or `?calendar=error&reason=…`, which the page reads once and removes ([time blocks](../domain/time-blocks.md#screens)) | implemented |
| `/quests/side-quests/:id` | One side quest: edit, completion, its chapters and direct tasks (the same tree as a milestone) | implemented |
| `/habits` | Habits, over Home's chosen background: the Habits · Challenges switch at the top; a glass panel listing the tracked habits (New habit at the bottom, archived habits above it; a row of chips on a phone), picking one narrows the page to it (`?habit=`, again to show all); the Monday–Sunday calendar of the `?on=` week (‹ This week ›), each day a bar filled with colour (tap to tick a habit you tick, or open that day's row menu), each habit's week target and pace on the right; Week / Month switches to the whole month (`?view=month`, ‹ This month ›, weeks in alternating tints); then Completion stats for the week or month, for all habits or the picked one ([habits](../domain/habits.md#screens)) | implemented |
| `/habits/challenges` | Habits → Challenges, over Home's chosen background: your running and upcoming challenges (badge, day line, completion and pace, tier bar, each habit and total, reward; Edit, Abandon, Delete), the catalog to join (Join asks the start, which habits are new or yours, which sessions count, a reward), and Badges from finished ones; Your own makes one with your own tiers ([challenges](../domain/challenges.md#screens)) | implemented |
| `/habit/:slug` | One habit: its rule in one line; the same detail its row opens on Habits (13 weeks, day note, target, trend); the last 14 days (each opens the row menu); upcoming and past freezes, each removable; Edit and Freeze… (not on an archived habit); Archive or Restore, and Delete (asks first) ([habits](../domain/habits.md#screens)) | implemented |
| `/prism` | Prism → Overview: Balance, the running season, Energy, your balance over 90 days, Sleep, Screen time, and Health as cards, each a doorway into its page; a line on habits, goals, and readings that count in no area yet ([prism](../domain/prism.md#screens)) | implemented |
| `/prism/balance` | Balance: the figure with a corner per area, every area as a bar, what counts in the open one (`?area=`) with its importance, the last 90 days, and the seasons compared ([prism](../domain/prism.md#screens)) | implemented |
| `/prism/season` | Season: the running one, the other ready ones, or your own; starts after the running one or today ([prism](../domain/prism.md#screens)) | implemented |
| `/prism/week` | Prism → This week: one Monday–Sunday week (`?on=` picks it; previous and next move by whole weeks) in five cards, Quests, Habits, Sleep, Screen time, and Library, each with one figure, its change from the same days last week, its seven days as bars, and Details folded below ([this week](../domain/this-week.md)) | implemented |
| `/prism/sleep` | Prism → Sleep, display-only: Week / Month / 90 days range, time asleep trend, bedtime and wake consistency, stage split, read-only nights list with No data gaps | implemented |
| `/prism/screen-time` | Prism → Screen time, display-only, by day, week, or month: score, each day, top apps, categories, devices, hours, comparison, trend, insights, cap status, all in Good / Neutral / Bad; a link to its setup in Settings | implemented |
| `/prism/health` | Prism → [Health](../domain/health.md): last night, heart, movement, and what else your devices measure. `?range=` keeps Week or 90 days | implemented |
| `/library` | Library → Shelf: In progress as large cards, then Wishlist and Finished lately as covers; add from a link or with Add title ([library](../domain/library.md#screens)) | implemented |
| `/library/:category` | One category (or `all`) as covers or a list, with search, filters (`?status=`) and sorting; a title opens its details, with Edit for the form | implemented |
| `/library/insights` | Library → Insights, by day, week, or month: finished by kind and tag, recently finished | implemented |
| `/tools` | Tools: the focus space's Clock, Timer, Music and Image as cards with a small picture each; one press opens it full screen ([focus](../domain/focus.md#screens)) | implemented |
| `/settings/appearance` | Settings → Appearance: theme (dark or light), colour, clock style (Flip or Plain, live previews), cards (Frosted or Solid), orb (In the dock or Off), and dock (Hide until needed or Always show); on a phone also the Home background, which a wider screen picks with Style on Home; all kept on this device | implemented |
| `/settings/entries` | Settings → All entries: every entry by day with metric and date filters and Hide automatic data (on by default); edit value, day, note; delete ([history](../domain/history.md)) | implemented |
| `/settings/screen-time` | Settings → Screen time setup: Good / Bad / Neutral per category, each app's category, daily caps ([screen time](../domain/screen-time.md#screens)) | implemented |
| `/settings/devices` | Settings → Devices: your iPhone's connection, what it sent, your past from a Health file, device names | implemented |
| `/settings/claude` | Settings → Claude: the command that connects Claude Code, what Claude can do, and what it changed ([Claude](../domain/claude.md#screens)) | implemented |
| `/settings/metrics` | Settings → Metrics: the metrics you manage, in plain words; New metric opens a window; edit and archive ([trackers and entries](../domain/trackers-and-entries.md#screens)) | implemented |

## Redirects

Old addresses still work. `Redirect` (`web/src/components/shell/Redirect.tsx`) keeps ids, the
query string (so the As of date and filters survive), and the hash.

| Path | Goes to |
| ---- | ------- |
| `/stats` | `/prism` (Prism was called Stats until 27 December 2026) |
| `/stats/week` | `/prism/week` |
| `/stats/sleep` | `/prism/sleep` |
| `/stats/screen-time` | `/prism/screen-time` |
| `/stats/health` | `/prism/health` |
| `/settings` | `/settings/appearance` |
| `/week` | `/habits` (the old habit week grid) |
| `/habits/week` | `/habits` (the old Week tab) |
| `/habit` | `/habits` |
| `/side-quests` | `/quests/side-quests` |
| `/side-quests/:id` | `/quests/side-quests/:id` |
| `/quests/ambitions/:id` | `/quests#ambition-:id` (the map with it chosen; an address with `#milestone-7` keeps it) |
| `/quests/goals/:id` | `/quests#goal-:id` (the same) |
| `/inbox` | `/quests/inbox` |
| `/calendar` | `/quests/plan` |
| `/sleep` | `/prism/sleep` |
| `/screen` | `/prism/screen-time` |
| `/health` | `/prism/health` |
| `/adventure` | `/` (Adventure is removed) |
| `/entertainment/*` | `/library/*` (the home, a category, and Insights) |
| `/history` | `/settings/entries` |
| `/today` | `/` (the quest Today page merged into Home) |
| `/catalog` | `/settings/metrics` (Catalog is removed) |
| `/area/:slug` | `/settings/metrics` (areas are removed) |

Any other unknown address goes to Home.

## What was removed

Catalog and area pages are gone ([decision 0008](../decisions/0008-areas-removed-metrics-carry-an-origin.md)).
Metrics are managed in Settings → Metrics, habits are created and edited on the Habits pages, and
quests on the quest pages. Settings shows only sections that work; there are no placeholders.
