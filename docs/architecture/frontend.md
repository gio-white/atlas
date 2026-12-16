# Frontend

Stack, hosting, routing, API client, and tooling for the React SPA in `web/`. Each page's
behaviour is in its feature doc under [domain/](../domain/); the route table is
[navigation](../product/navigation.md); tokens and theme are the
[design system](../product/design-system.md).

## Stack and hosting

The UI is a React SPA in `web/` (Vite, TypeScript, Tailwind, shadcn-style primitives). It is the only frontend. It consumes the HTTP API only. FastAPI does not render HTML templates. When `web/dist` is present, a GET that no API route matches returns `index.html` (or the static file at that path); a 404 that an API route itself returns, such as an unknown id, is passed through as JSON. `/journal`, `/habits`, `/habits/week`, `/side-quests`, and `/side-quests/{id}` are both SPA pages and GET API routes, so a document navigation to those paths (`Sec-Fetch-Dest: document` or `Accept: text/html`) gets `index.html` while fetches still get JSON (`SPA_PATHS_SHADOWED_BY_API` in `src/atlas/api/spa.py`). Both answers on those paths carry `Vary: Accept, Sec-Fetch-Dest` and `Cache-Control: no-cache`; without them the browser hands the cached page to the page's own `fetch` of the same URL (the Habits page at `/habits` reads `GET /habits`) and fails to parse it. `/journal` and `/habits` are pages; `/habits/week` (once the Week tab, which `GET /habits/{slug}` also matches; a fetch of it still reaches the API) now redirects to `/habits` and stays in the list so that redirect is reached; `/side-quests` and `/side-quests/{id}` are now old addresses that the SPA redirects to `/quests/side-quests…`, and they stay in the list so that redirect is reached. No current page address is a GET API route: quest pages live under `/quests/…` (the API has no `/quests` prefix, and quest detail pages use `/quests/goals/:id` rather than the API's `/goals/{id}`), Stats under `/stats/…`, Settings under `/settings/…`, and Library under `/library/…`.

## Scope

Implemented: night app shell (a rail of destinations, a bottom tab bar on narrow screens, section tabs, and a header with the As of date and Add; [navigation](../product/navigation.md#shell)), typed `fetch` client, Home dashboard, Habits (a temporary read-only list during the [habits rebuild](../domain/habits.md#screens)), Screen Time, Library, Settings (Appearance, Screen time setup, Devices, Metrics, All entries), the quest screens (Main quests, Ambition, the goal quest map, Side quests, Side quest, Inbox, and the task drawer; [quests](../domain/quests.md#screens)), and Plan, the week of sessions with its tray of tasks to place and Google calendars beside it ([time blocks](../domain/time-blocks.md#screens), [calendars](../domain/calendars.md)). The SPA does not recompute streaks, score, heatmaps, sleep consistency, library counts, or quest progress, eligibility, chapter state, or next action.

Routing: `web/src/App.tsx` writes every route with its full path, also inside a section, so each reads as the address it is and the docs drift test can match it against [navigation](../product/navigation.md). A section (`SectionLayout`) is a pathless layout route that renders the destination title, its tabs, and the page, and passes the shell context (`useShell`: the As of date, display name, Inbox count) on to it. `web/src/lib/nav.ts` is the one list of destinations and tabs; `nav.test.ts` checks that each has a route. `Redirect` sends an old address to its new one, keeping ids and the query string.

Shared code worth knowing: `web/src/components/settings/` holds configuration panels that load their own data and take an optional `onChanged` (Screen Time and data sources); the Settings pages under `web/src/pages/settings/` render them; `web/src/lib/labels.ts` maps value types, aggregations, and directions to the words people see; `web/src/components/sleep/` holds the Sleep page charts; `web/src/lib/freshness.ts` formats "Last updated …" from a record's `created_at`. `web/src/lib/api.ts` has no functions that write sleep nights or screen sessions ([decision 0004](../decisions/0004-device-data-is-display-only.md)). Its **Quests** section is the complete typed client for every quest and time-block endpoint (types `Ambition`, `QuestGoal`, `QuestMilestone`, `SideQuest`, `Chapter`, `QuestTask`, `TimeBlock`, and the view shapes; functions such as `createQuestTask`, `organizeTask`, `promoteTask`, `completeQuestGoal(id, override)`, `createTimeBlock`, `completeTimeBlock`, `getMainQuests`, `getGoalTree`, `getInbox`, `getTodayQuests`, `getPlan`). Goal and task names carry a `Quest` prefix (`QuestGoal`, `listQuestTasks`) so they never read as the removed shapes. Q2 and Q3 build on it without adding functions. The SPA never recomputes quest progress, eligibility, chapter state, or next action; it shows what the API returns.

## Tooling

Home (with the session controls it shares with Plan), the Habits pages, and a few small pages (Earlier notes, Health, Appearance) are in the main bundle. Every other page (the quest pages, This week, Sleep, Screen time, the Library pages, and every Settings page except Appearance) is a `React.lazy` route in `App.tsx`, so it loads in its own chunk; `Layout` and `SectionLayout` wrap the page outlet in `Suspense` with the `PageLoading` skeleton. Once the first screen is up and the browser is idle, `App.tsx` fetches every page chunk ahead of time (`lazyPage` keeps each loader; `requestIdleCallback`), so opening a page or switching a tab does not wait for its code. The main bundle is about 325 kB.

Package manager is pnpm (`web/pnpm-lock.yaml`, `packageManager` in `web/package.json`). Biome is the only linter and formatter (`web/biome.json`). Never npm, yarn, ESLint, Prettier, or oxlint. Dev: `cd web && pnpm install && pnpm dev` on `:5173`; Vite proxies API prefixes to `127.0.0.1:8000`. Document navigations (`Accept: text/html` or `Sec-Fetch-Dest: document`) to paths under an API prefix (`/journal`, and the old addresses `/screen`, `/sleep`, `/library`, `/side-quests`, which the SPA then redirects) still get the SPA; the proxy also forwards the quest API prefixes (`/ambitions`, `/goals`, `/milestones`, `/side-quests`, `/chapters`, `/tasks`, `/time-blocks`) the capture ones (`/captures`, `/capture-items`, `/notes`), and the challenge ones (`/challenges`, `/challenge-catalog`). If the API is down, the proxy returns JSON `{detail}` instead of an HTML 502, and review pages keep their chrome with that message. Prod: `cd web && pnpm build` then `atlas serve` serves API and `web/dist` together. Frontend gates: `pnpm lint`, `pnpm test`, `pnpm build`. Vitest runs in Node by default; a component test that renders React opts into the DOM with a `// @vitest-environment jsdom` comment at the top of its file (for example `web/src/pages/displayOnly.test.tsx`).

## Remembered views

Opening a page, going back to one, or flipping a toggle never drops back to the loading skeleton
once the page has been shown in this tab. `web/src/lib/viewCache.ts` keeps the last answer of
each read view in memory, by a key made of the view and what picks it (`sleep:week:2026-12-16`,
`screen:day:2026-12-16`, `habits:week:…`, `home:…`, `plan:<monday>`, `quest:goal:7`,
`tree:goal-7`; at most 64, the oldest dropped first). `useRememberedView(key)` is the page's
`useState` for its view: it opens on the remembered answer, and when the key changes (a new
period, range, date, or item) it shows the remembered answer for the new key or, when there is
none yet, keeps the last value on screen until the fresh one arrives. The page still asks the
server every time and replaces what it shows with the answer, so nothing computed is kept or
judged in the browser, and a reload of the tab starts empty. Pages that use it: Home, Habits, a
habit's page, Challenges, Plan, This week, Sleep, Screen time, Library insights, and the quest
pages through `useQuestView(load, message, cacheKey)`. Vitest clears the views after each test
(`web/src/test/setup.ts`).

