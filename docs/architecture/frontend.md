# Frontend

Stack, hosting, routing, API client, and tooling for the React SPA in `web/`. Each page's
behaviour is in its feature doc under [domain/](../domain/); the route table is
[navigation](../product/navigation.md); tokens and theme are the
[design system](../product/design-system.md).

## Stack and hosting

The UI is a React SPA in `web/` (Vite, TypeScript, Tailwind, shadcn-style primitives). It is the only frontend. It consumes the HTTP API only. The server renders no HTML. When `web/dist` is present, a GET that no API route matches returns `index.html` (or the static file at that path); files in `assets/` carry a hash in their name, so they are sent with `Cache-Control: immutable`, and `index.html` with `no-cache`. Every answer over 1 kB is gzipped (`server/src/web/mod.rs`), about a quarter of the size for text; a 404 that an API route itself returns, such as an unknown id, is passed through as JSON. `/journal`, `/habits`, `/habits/week`, `/habits/challenges`, `/side-quests`, and `/side-quests/{id}` are both SPA pages and GET API routes, so a document navigation to those paths (`Sec-Fetch-Dest: document` or `Accept: text/html`) gets `index.html` while fetches still get JSON (`server/src/web/spa.rs`). Both answers on those paths carry `Vary: Accept, Sec-Fetch-Dest` and `Cache-Control: no-cache`; without them the browser hands the cached page to the page's own `fetch` of the same URL (the Habits page at `/habits` reads `GET /habits`) and fails to parse it. `/journal` and `/habits` are pages; `/habits/week` (once the Week tab, which `GET /habits/{slug}` also matches; a fetch of it still reaches the API) now redirects to `/habits` and stays in the list so that redirect is reached; `/side-quests` and `/side-quests/{id}` are now old addresses that the SPA redirects to `/quests/side-quests…`, and they stay in the list so that redirect is reached. `/habits/challenges` is a page whose address `GET /habits/{slug}` also matches. No other current page address is a GET API route: quest pages live under `/quests/…` (the API has no `/quests` prefix, and quest detail pages use `/quests/goals/:id` rather than the API's `/goals/{id}`), Prism under `/prism/…`, Settings under `/settings/…`, and Library under `/library/…`.

## Scope

Implemented: night app shell (a bottom navigation dock that hides until needed, section tabs, and a header with the As of date and Add; [navigation](../product/navigation.md#shell)), typed `fetch` client, Home dashboard, Habits (a temporary read-only list during the [habits rebuild](../domain/habits.md#screens)), Screen Time, Library, Settings (Appearance, Screen time setup, Devices, Claude, Metrics, All entries), the quest screens (Main quests, Ambition, the goal quest map, Side quests, Side quest, Inbox, and the task drawer; [quests](../domain/quests.md#screens)), and Plan, the week of sessions with its tray of tasks to place and Google calendars beside it ([time blocks](../domain/time-blocks.md#screens), [calendars](../domain/calendars.md)). The SPA does not recompute streaks, score, heatmaps, sleep consistency, library counts, or quest progress, eligibility, chapter state, or next action.

Routing: `web/src/App.tsx` writes every route with its full path, also inside a section, so each reads as the address it is and the docs drift test can match it against [navigation](../product/navigation.md). A section (`SectionLayout`) is a pathless layout route that renders the destination title, its tabs, and the page, and passes the shell context (`useShell`: the As of date, display name, Inbox count) on to it. `web/src/lib/nav.ts` is the one list of destinations and tabs; `nav.test.ts` checks that each has a route. `Redirect` sends an old address to its new one, keeping ids and the query string.

Shared code worth knowing: `web/src/components/settings/` holds configuration panels that load their own data and take an optional `onChanged` (Screen Time and data sources); the Settings pages under `web/src/pages/settings/` render them; `web/src/lib/labels.ts` maps value types, aggregations, and directions to the words people see; `web/src/components/sleep/` holds the Sleep page charts; `web/src/lib/freshness.ts` formats "Last updated …" from a record's `created_at`. `web/src/lib/api.ts` has no functions that write sleep nights or screen sessions ([decision 0004](../decisions/0004-device-data-is-display-only.md)). Its **Quests** section is the complete typed client for every quest and time-block endpoint (types `Ambition`, `QuestGoal`, `QuestMilestone`, `SideQuest`, `Chapter`, `QuestTask`, `TimeBlock`, and the view shapes; functions such as `createQuestTask`, `organizeTask`, `promoteTask`, `completeQuestGoal(id, override)`, `createTimeBlock`, `completeTimeBlock`, `getMainQuests`, `getGoalTree`, `getInbox`, `getTodayQuests`, `getPlan`). Goal and task names carry a `Quest` prefix (`QuestGoal`, `listQuestTasks`) so they never read as the removed shapes. Q2 and Q3 build on it without adding functions. The SPA never recomputes quest progress, eligibility, chapter state, or next action; it shows what the API returns.

## Tooling

Home (with the session controls it shares with Plan) and the Habits page are in the main bundle. Every other page is a `React.lazy` route in `App.tsx`, so it loads in its own chunk; `Layout` and `SectionLayout` wrap the page outlet in `Suspense` with the `PageLoading` skeleton. Once the first screen is up and the browser is idle, `App.tsx` fetches every page chunk ahead of time (`lazyPage` keeps each loader; `requestIdleCallback`), so opening a page or switching a tab does not wait for its code. A page whose chunk has arrived renders straight away instead of through `React.lazy`, which would still suspend for a moment on its first render and flash the skeleton. The main bundle is about 555 kB, 175 kB gzipped.

Package manager is pnpm (`web/pnpm-lock.yaml`, `packageManager` in `web/package.json`). Biome is the only linter and formatter (`web/biome.json`). Never npm, yarn, ESLint, Prettier, or oxlint. Dev: `cd web && pnpm install && pnpm dev` on `:5173`; Vite proxies API prefixes to `127.0.0.1:8000`. Document navigations (`Accept: text/html` or `Sec-Fetch-Dest: document`) to paths under an API prefix (`/journal`, and the old addresses `/screen`, `/sleep`, `/library`, `/side-quests`, which the SPA then redirects) still get the SPA; the proxy also forwards the quest API prefixes (`/ambitions`, `/goals`, `/milestones`, `/side-quests`, `/chapters`, `/tasks`, `/time-blocks`) the capture ones (`/captures`, `/capture-items`, `/notes`), and the challenge ones (`/challenges`, `/challenge-catalog`). If the API is down, the proxy returns JSON `{detail}` instead of an HTML 502, and review pages keep their chrome with that message. Prod: `cd web && pnpm build` then `cargo atlas serve` serves API and `web/dist` together. Frontend gates: `pnpm lint`, `pnpm test`, `pnpm build`. Vitest runs in Node by default; a component test that renders React opts into the DOM with a `// @vitest-environment jsdom` comment at the top of its file (for example `web/src/pages/displayOnly.test.tsx`).

## Keeping a page current

- `useNewest` (`web/src/lib/useNewest.ts`): when several reads overlap, only the newest one's
  answer is shown, so a slow read never puts back what a later change moved. Home, Habits, a
  habit's page, Plan, and the quest pages use it (Home per source).
- `useReturn` (`useReturn.ts`): reads again when you come back to the tab, or when the computer
  answers after being away. Home, Habits, a habit's page, and Plan use it. `useBack` is the second half alone, for the quest
  pages and the Inbox. On Home a source that fails then keeps what it showed.
- `useToday` (`useToday.ts`): today's date, turning over at midnight and when the tab comes back,
  so an open tab moves on to the new day (`Layout`'s *As of* without `?on=`).

## Without the computer

Every read in `lib/api.ts` is also saved on the device and used when the computer can't be reached,
and a few changes wait to be sent: [without the computer](offline.md).

## Choices kept on the device

`web/src/lib/devicePreference.ts` is the one way to `localStorage`: `readStored` / `writeStored` for a
plain value, and `devicePreference(key, parse, format)` for one the app follows at once in every
tab (your colour, cards, clock style, dock, orb). Storage that is blocked or full
falls back to the default.

## Dates

`formatDate(date, options)` (`lib/dates.ts`) is the one way to write a date in words. It keeps each
`Intl.DateTimeFormat`: making one costs far more than using it (500 dates: 39 ms, 0.65 ms kept), and
`toLocaleDateString` makes one every time.

## Fonts

The first paint waits for six font files (`FIRST_FACES` in `main.tsx`). The build asks for them in
`index.html` (`preloadFirstFonts` in `vite.config.ts`), so they arrive with the stylesheet instead of
after it. Change both lists together.

## Remembered views

Opening a page, going back to one, or flipping a toggle never drops back to the loading skeleton
once the page has been shown in this tab. `web/src/lib/viewCache.ts` keeps the last answer of
each read view in memory, by a key made of the view and what picks it (`sleep:week:2026-12-16`,
`screen:day:2026-12-16`, `habits:week:…`, `home:…`, `plan:<monday>`, `quest-map`,
`tree:goal-7`; at most 64, the oldest dropped first). `useRememberedView(key)` is the page's
`useState` for its view: it opens on the remembered answer, and when the key changes (a new
period, range, date, or item) it shows the remembered answer for the new key or, when there is
none yet, keeps the last value on screen until the fresh one arrives. The page still asks the
server every time and replaces what it shows with the answer, so nothing is judged in the browser.
A reload starts empty, except for Home: its last complete answer for today is also kept on the device
(`keepOnDevice`, `atlas-last-view` in `localStorage`, one view at most), so opening the app starts from
it. Its key holds the date and it carries the build (`__BUILD_ID__`), so neither yesterday's Home nor
one of another shape is opened ([decision 0032](../decisions/0032-rust-for-hot-calculations.md)). Pages that use it: Home, Habits, a
habit's page, Challenges, Plan, This week, Sleep, Screen time, Library insights, and the quest
pages through `useQuestView(load, message, cacheKey)`. The keys and the reads behind the main pages live in `web/src/lib/pageViews.ts` (`viewKey`, `loadHabitsPage`, `loadChallengesPage`, `loadPlanPage`, `loadPrismPage`, `loadBalancePage`, `loadSeasonPage`), shared by the pages and the preload.

An answer that arrives for a key the page has left is remembered under that key and changes
nothing on screen. Home keeps what it reads anyway for the pages that open on it (the week for
Habits, the plan, and the shell's Inbox), so the preload does not read them again.

About a second after the shell first shows a date, once the browser is idle, `Layout` reads the main pages' views for that date in the background, one after another (`preloadPageViews`: Main quests, Habits, Plan, Side quests, Inbox, This week, Sleep, Screen time, Challenges, Prism, Balance, each as the page opens by default), and remembers them, so the first visit to each page also opens on content (Giorgio's choice, 2026-12-16). A view already remembered is skipped, and a failed read is left to the page. It costs about ten small requests each time Atlas opens or the date changes. Vitest clears the views after each test
(`web/src/test/setup.ts`).

## What the page may load

`server/src/web/spa.rs` sends the page with a Content-Security-Policy: scripts only from Atlas's own
files, plus the inline theme script in `web/index.html` by its hash (worked out when the page is
served, so it can be edited freely); requests only to Atlas; pictures from any site, since Library
posters are linked where they were found. A new inline `<script>` works as long as it has no
attributes; a script, font, or request to another site is blocked and shows in the browser console.
