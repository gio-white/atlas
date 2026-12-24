# Atlas docs

The knowledge base for Atlas, maintained alongside the code. A change in behavior and the
matching doc edit belong to the same commit: code and docs disagreeing is a bug, not a stale
doc. Commits that touch `src/` or `web/src/` without touching `docs/` are blocked
([docs-sync](development/docs-sync.md)).

How to install and run Atlas is in the root [README](../README.md).

## How to navigate

| Folder | Holds | Start with |
| ------ | ----- | ---------- |
| [product/](product/) | What Atlas is, how it is organised, how it should read and look | [vision](product/vision.md), [navigation](product/navigation.md) |
| [architecture/](architecture/) | How it is built: layers, tables, schema versions, API rules, frontend, CLI, config | [overview](architecture/overview.md) |
| [domain/](domain/) | One file per feature, all with the same headings | the feature you are changing |
| [data-sources/](data-sources/) | Data that arrives from devices, not from typing | [overview](data-sources/overview.md) |
| [development/](development/) | Setup, workflow, parallel branches, testing, the docs gate | [workflow](development/workflow.md) |
| [decisions/](decisions/) | Short records of choices that should not be re-argued | [0001](decisions/0001-local-first-single-user.md) |
| [changelog/](changelog/) | What landed, per cycle | [how fragments work](changelog/README.md) |
| [plans/](plans/) | Active plans and discussion briefs | [redesign brief](plans/redesign-brief.md), [open points](plans/open-points.md) |

Every `domain/*.md` file uses the same headings: **Purpose · Concepts · Data model · Rules and
calculations · API · Screens · Tests · Status**. For any feature you know where to look, and a
reviewer can check each heading against the code.

## Code → doc map

When you change a file on the left, re-read the docs on the right against your change and
update them in the same commit. The first matching row wins; patterns are shell globs relative
to the repository root. `.claude/hooks/docs_gate.py` reads this table to name the docs a
blocked commit should review, so keep it a plain two-column table.

| Code | Docs |
| ---- | ---- |
| `src/atlas/domain/buckets.py` | `docs/domain/trackers-and-entries.md` |
| `src/atlas/domain/rollup.py` | `docs/domain/trackers-and-entries.md` |
| `src/atlas/domain/habits.py` | `docs/domain/habits.md` |
| `src/atlas/domain/caps.py` | `docs/domain/screen-time.md` |
| `src/atlas/domain/habit_sources.py` | `docs/domain/habits.md` |
| `src/atlas/domain/habit_migration.py` | `docs/domain/habits.md`, `docs/architecture/migrations.md` |
| `src/atlas/domain/quests.py` | `docs/domain/quests.md`, `docs/domain/time-blocks.md` |
| `src/atlas/domain/screen.py` | `docs/domain/screen-time.md` |
| `src/atlas/domain/sleep.py` | `docs/domain/sleep.md` |
| `src/atlas/domain/library*.py` | `docs/domain/library.md` |
| `src/atlas/domain/calendars.py` | `docs/domain/calendars.md` |
| `src/atlas/domain/challenge*.py` | `docs/domain/challenges.md` |
| `src/atlas/domain/capture.py` | `docs/domain/capture.md` |
| `src/atlas/domain/when.py` | `docs/domain/capture.md` |
| `src/atlas/domain/phone.py` | `docs/domain/phone.md`, `docs/data-sources/phone-format.md` |
| `src/atlas/domain/instants.py` | `docs/architecture/data-model.md` |
| `src/atlas/domain/*` | `docs/architecture/overview.md` |
| `src/atlas/db/models.py` | `docs/architecture/data-model.md`, the feature's `docs/domain/*.md` (Data model) |
| `src/atlas/db/engine.py` | `docs/architecture/migrations.md` |
| `src/atlas/db/*` | `docs/architecture/overview.md` |
| `src/atlas/services/metrics.py` | `docs/domain/trackers-and-entries.md` |
| `src/atlas/services/entries.py` | `docs/domain/trackers-and-entries.md`, `docs/domain/history.md` |
| `src/atlas/services/habits.py` | `docs/domain/habits.md` |
| `src/atlas/services/habit_supports.py` | `docs/domain/habits.md`, `docs/domain/quests.md` |
| `src/atlas/services/quests.py` | `docs/domain/quests.md` |
| `src/atlas/services/time_blocks.py` | `docs/domain/time-blocks.md` |
| `src/atlas/services/day_figures.py` | `docs/domain/calendar-view.md`, `docs/domain/this-week.md` |
| `src/atlas/services/week.py` | `docs/domain/this-week.md`, `docs/domain/home.md` |
| `src/atlas/services/quest_views.py` | `docs/domain/quests.md`, `docs/domain/time-blocks.md` |
| `src/atlas/services/journal.py` | `docs/domain/journal.md` |
| `src/atlas/services/life.py` | `docs/domain/journal.md` |
| `src/atlas/services/screen.py` | `docs/domain/screen-time.md`, `docs/data-sources/screen-time.md` |
| `src/atlas/services/sleep.py` | `docs/domain/sleep.md`, `docs/data-sources/sleep.md` |
| `src/atlas/services/phone.py` | `docs/domain/phone.md`, `docs/data-sources/phone-format.md`, `docs/data-sources/iphone-shortcut.md` |
| `src/atlas/services/phone_history.py` | `docs/domain/phone.md` |
| `src/atlas/services/health.py` | `docs/domain/phone.md` |
| `src/atlas/services/public_web.py` | `docs/domain/library.md` |
| `src/atlas/services/library*.py` | `docs/domain/library.md` |
| `src/atlas/services/habit_data.py` | `docs/domain/habits.md` |
| `src/atlas/services/habit_views.py` | `docs/domain/habits.md`, `docs/domain/home.md`, `docs/domain/this-week.md` |
| `src/atlas/services/home.py`, `src/atlas/api/routers/home.py`, `src/atlas/api/home_schemas.py` | `docs/domain/home.md`, `docs/architecture/performance.md` |
| `web/index.html` | `docs/architecture/performance.md` |
| `src/atlas/services/habit_results.py` | `docs/domain/habits.md`, `docs/architecture/native.md` |
| `src/atlas/services/native_rows.py` | `docs/architecture/native.md` |
| `src/atlas/native/*`, `native/*` | `docs/architecture/native.md` |
| `src/atlas/services/port.py` | `docs/architecture/migrations.md` |
| `src/atlas/services/quest_port.py` | `docs/architecture/migrations.md` |
| `src/atlas/services/port_fields.py` | `docs/architecture/migrations.md` |
| `src/atlas/services/seed.py` | `docs/architecture/cli.md` |
| `src/atlas/services/seed_quests.py` | `docs/architecture/cli.md`, `docs/domain/quests.md` |
| `src/atlas/services/calendars.py` | `docs/domain/calendars.md` |
| `src/atlas/services/calendar_push.py` | `docs/domain/calendars.md` |
| `src/atlas/services/google_api.py` | `docs/domain/calendars.md` |
| `src/atlas/services/challenges.py` | `docs/domain/challenges.md` |
| `src/atlas/services/capture*.py` | `docs/domain/capture.md`, `docs/decisions/0017-local-models-for-capture.md` |
| `tools/speech_server.py`, `tools/bench_capture.py` | `docs/domain/capture.md` |
| `src/atlas/services/notes.py` | `docs/domain/capture.md` |
| `src/atlas/services/*` | `docs/architecture/overview.md` |
| `src/atlas/api/guard.py` | `docs/architecture/api-conventions.md`, `docs/decisions/0033-who-may-talk-to-atlas.md` |
| `src/atlas/api/days.py` | `docs/architecture/api-conventions.md` |
| `src/atlas/api/deps.py` | `docs/architecture/api-conventions.md` |
| `src/atlas/api/routers/entries.py` | `docs/domain/trackers-and-entries.md` |
| `src/atlas/api/routers/metrics.py` | `docs/domain/trackers-and-entries.md` |
| `src/atlas/api/routers/habits.py` | `docs/domain/habits.md` |
| `src/atlas/api/routers/freezes.py` | `docs/domain/habits.md` |
| `src/atlas/api/routers/quests.py` | `docs/domain/quests.md` |
| `src/atlas/api/routers/time_blocks.py` | `docs/domain/time-blocks.md` |
| `src/atlas/api/routers/quest_views.py` | `docs/domain/quests.md`, `docs/domain/time-blocks.md` |
| `src/atlas/api/routers/views.py` | `docs/domain/habits.md`, `docs/domain/home.md`, `docs/domain/this-week.md`, `docs/domain/calendar-view.md` |
| `src/atlas/api/routers/screen.py` | `docs/domain/screen-time.md`, `docs/data-sources/screen-time.md` |
| `src/atlas/api/routers/sleep.py` | `docs/domain/sleep.md`, `docs/data-sources/sleep.md` |
| `src/atlas/api/routers/phone.py`, `src/atlas/api/phone_schemas.py` | `docs/domain/phone.md`, `docs/data-sources/phone-format.md` |
| `src/atlas/api/routers/journal.py` | `docs/domain/journal.md` |
| `src/atlas/api/routers/library.py` | `docs/domain/library.md` |
| `src/atlas/api/routers/port.py` | `docs/architecture/cli.md`, `docs/architecture/migrations.md` |
| `src/atlas/api/routers/calendars.py` | `docs/domain/calendars.md` |
| `src/atlas/api/calendar_schemas.py` | `docs/domain/calendars.md` |
| `src/atlas/api/routers/challenges.py` | `docs/domain/challenges.md` |
| `src/atlas/api/challenge_schemas.py` | `docs/domain/challenges.md` |
| `src/atlas/api/routers/captures.py` | `docs/domain/capture.md` |
| `src/atlas/api/routers/notes.py` | `docs/domain/capture.md` |
| `src/atlas/api/capture_schemas.py` | `docs/domain/capture.md` |
| `src/atlas/api/spa.py` | `docs/architecture/frontend.md` |
| `src/atlas/api/*` | `docs/architecture/api-conventions.md` |
| `src/atlas/cli/*` | `docs/architecture/cli.md` |
| `src/atlas/settings.py` | `docs/architecture/configuration.md` |
| `web/src/App.tsx` | `docs/product/navigation.md` |
| `web/src/components/Layout.tsx` | `docs/product/navigation.md` |
| `web/src/lib/nav.ts` | `docs/product/navigation.md` |
| `web/src/components/shell/*` | `docs/product/navigation.md`, `docs/product/design-system.md` |
| `web/src/components/shell/AsOfControl.tsx` | `docs/domain/calendar-view.md`, `docs/product/navigation.md` |
| `web/src/pages/HomePage.tsx` | `docs/domain/home.md` |
| `web/src/components/calendar/*` | `docs/domain/calendar-view.md` |
| `web/src/lib/calendar.ts` | `docs/domain/calendar-view.md` |
| `web/src/components/home/MiniMonth.tsx` | `docs/domain/home.md`, `docs/domain/calendar-view.md` |
| `web/src/components/home/WeekCard.tsx` | `docs/domain/home.md`, `docs/domain/time-blocks.md` |
| `web/src/components/home/HabitTiles.tsx` | `docs/domain/home.md`, `docs/domain/habits.md` |
| `web/src/components/home/PinnedQuests.tsx` | `docs/domain/home.md`, `docs/domain/quests.md` |
| `web/src/components/home/ChallengeBlock.tsx` | `docs/domain/home.md`, `docs/domain/challenges.md` |
| `web/src/components/home/*` | `docs/domain/home.md` |
| `web/src/components/glass/*` | `docs/product/design-system.md` |
| `web/src/lib/glassMap.ts` | `docs/product/design-system.md` |
| `web/src/pages/habits/ChallengesPage.tsx` | `docs/domain/challenges.md`, `docs/product/navigation.md` |
| `web/src/components/challenges/*` | `docs/domain/challenges.md` |
| `web/src/lib/challenges.ts` | `docs/domain/challenges.md` |
| `web/src/pages/habits/*` | `docs/domain/habits.md`, `docs/product/navigation.md` |
| `web/src/components/habits/*` | `docs/domain/habits.md` |
| `web/src/pages/quests/InboxPage.tsx` | `docs/domain/capture.md`, `docs/domain/quests.md` |
| `web/src/components/capture/*` | `docs/domain/capture.md` |
| `web/src/lib/capture.ts` | `docs/domain/capture.md` |
| `web/src/lib/voice.ts` | `docs/domain/capture.md` |
| `web/src/pages/quests/PlanPage.tsx` | `docs/domain/time-blocks.md`, `docs/product/navigation.md` |
| `web/src/pages/quests/*` | `docs/domain/quests.md`, `docs/product/navigation.md` |
| `web/src/components/quests/time/*` | `docs/domain/time-blocks.md` |
| `web/src/components/quests/map/*` | `docs/domain/quests.md` |
| `web/src/components/quests/*` | `docs/domain/quests.md` |
| `web/src/lib/questMap.ts` | `docs/domain/quests.md` |
| `web/src/lib/quests.ts` | `docs/domain/quests.md` |
| `web/src/pages/JournalPage.tsx` | `docs/domain/journal.md` |
| `web/src/pages/SleepPage.tsx` | `docs/domain/sleep.md` |
| `web/src/pages/ScreenPage.tsx` | `docs/domain/screen-time.md` |
| `web/src/components/screen/*` | `docs/domain/screen-time.md` |
| `web/src/pages/Library*.tsx` | `docs/domain/library.md` |
| `web/src/components/library/*` | `docs/domain/library.md` |
| `web/src/pages/EntriesPage.tsx` | `docs/domain/history.md` |
| `web/src/components/sleep/*` | `docs/domain/sleep.md` |
| `web/src/lib/sleep.ts` | `docs/domain/sleep.md` |
| `web/src/components/settings/*` | `docs/domain/screen-time.md`, `docs/data-sources/overview.md` |
| `web/src/lib/freshness.ts` | `docs/domain/sleep.md`, `docs/domain/screen-time.md` |
| `web/src/lib/habits.ts` | `docs/domain/habits.md` |
| `web/src/lib/habitsPage.ts` | `docs/domain/habits.md` |
| `web/src/lib/habitFlags.ts` | `docs/domain/habits.md` |
| `web/src/lib/habitMatrix.ts` | `docs/domain/habits.md` |
| `web/src/components/habits/matrix/*` | `docs/domain/habits.md`, `docs/domain/home.md` |
| `web/src/lib/motion.ts` | `docs/product/design-system.md`, `docs/decisions/0026-habits-glass-matrix.md` |
| `web/src/lib/useMediaQuery.ts` | `docs/domain/habits.md` |
| `web/src/lib/habitForm.ts` | `docs/domain/habits.md` |
| `web/src/pages/HealthPage.tsx` | `docs/product/navigation.md` |
| `web/src/pages/FocusPage.tsx` | `docs/domain/focus.md`, `docs/product/navigation.md` |
| `web/src/components/focus/*` | `docs/domain/focus.md` |
| `web/src/components/shell/useFullscreen.ts`, `FullscreenButton.tsx` | `docs/product/navigation.md`, `docs/domain/focus.md` |
| `web/src/lib/focus*.ts` | `docs/domain/focus.md` |
| `web/src/lib/homeHero.ts` | `docs/domain/home.md` |
| `web/src/lib/homeHabits.ts` | `docs/domain/home.md` |
| `web/src/lib/habitIcon.ts` | `docs/domain/home.md` |
| `web/src/lib/dayDial.ts` | `docs/domain/home.md` |
| `web/src/lib/daylight.ts` | `docs/domain/home.md` |
| `web/src/lib/homeSphere.ts` | `docs/domain/home.md` |
| `web/src/lib/spectrum.ts` | `docs/domain/home.md` |
| `web/src/lib/glassOrb.ts` | `docs/domain/home.md` |
| `web/src/lib/orbPlace.ts` | `docs/domain/home.md` |
| `web/src/lib/orbRail.ts` | `docs/domain/home.md` |
| `web/src/lib/pinnedQuests.ts` | `docs/domain/home.md`, `docs/domain/quests.md` |
| `web/src/lib/orbPlayer.ts` | `docs/domain/home.md`, `docs/domain/focus.md` |
| `web/src/components/orb/*` | `docs/domain/home.md` |
| `web/src/lib/voiceSignal.ts` | `docs/domain/capture.md`, `docs/domain/home.md` |
| `web/src/lib/homeWeeks.ts` | `docs/domain/home.md` |
| `web/src/components/clock/*` | `docs/product/design-system.md`, `docs/domain/focus.md`, `docs/domain/home.md` |
| `web/src/lib/clockStyle.ts` | `docs/product/design-system.md` |
| `web/src/lib/cardSurface.ts` | `docs/product/design-system.md` |
| `web/src/lib/dock.ts` | `docs/product/navigation.md`, `docs/product/design-system.md` |
| `web/src/pages/ThisWeekPage.tsx` | `docs/domain/this-week.md` |
| `web/src/lib/thisWeek.ts` | `docs/domain/this-week.md` |
| `web/src/pages/settings/MetricsPage.tsx` | `docs/domain/trackers-and-entries.md` |
| `web/src/pages/settings/ScreenTimeSetupPage.tsx` | `docs/domain/screen-time.md` |
| `web/src/pages/settings/DevicesPage.tsx` | `docs/domain/phone.md`, `docs/domain/screen-time.md`, `docs/data-sources/overview.md` |
| `web/src/components/settings/PhoneSettings.tsx`, `web/src/lib/phone.ts` | `docs/domain/phone.md` |
| `web/src/pages/settings/*` | `docs/product/navigation.md` |
| `web/src/lib/labels.ts` | `docs/product/ux-writing.md`, `docs/domain/trackers-and-entries.md` |
| `web/src/components/LogDialog.tsx` | `docs/domain/trackers-and-entries.md` |
| `web/src/components/LogForm.tsx` | `docs/domain/trackers-and-entries.md` |
| `web/src/components/ui/*` | `docs/product/design-system.md` |
| `web/src/index.css` | `docs/product/design-system.md` |
| `web/src/lib/brand.ts` | `docs/product/design-system.md`, `docs/domain/home.md` |
| `web/src/lib/period.ts` | `docs/domain/screen-time.md`, `docs/domain/library.md` |
| `web/src/components/stats/*` | `docs/domain/this-week.md`, `docs/domain/screen-time.md`, `docs/domain/library.md` |
| `web/src/lib/theme.ts` | `docs/product/design-system.md` |
| `web/src/lib/timeBlocks.ts` | `docs/domain/time-blocks.md` |
| `web/src/lib/planDrag.ts` | `docs/domain/time-blocks.md` |
| `web/src/lib/freeTime.ts` | `docs/domain/time-blocks.md` |
| `web/src/lib/useNow.ts` | `docs/domain/time-blocks.md` |
| `web/src/lib/library.ts` | `docs/domain/library.md` |
| `web/src/lib/api.ts` | `docs/architecture/frontend.md` |
| `web/src/lib/devicePreference.ts` | `docs/architecture/frontend.md` |
| `web/src/lib/useNewest.ts` | `docs/architecture/frontend.md` |
| `web/src/lib/useReturn.ts` | `docs/architecture/frontend.md` |
| `web/src/lib/useToday.ts` | `docs/architecture/frontend.md`, `docs/product/navigation.md` |
| `web/src/lib/dates.ts` | `docs/architecture/frontend.md` |
| `web/vite.config.ts` | `docs/architecture/frontend.md` |
| `web/src/lib/viewCache.ts` | `docs/architecture/frontend.md` |
| `web/src/lib/pageViews.ts` | `docs/architecture/frontend.md` |
| `web/src/test/*` | `docs/architecture/frontend.md` |
| `web/src/*` | `docs/architecture/frontend.md`, `docs/product/ux-writing.md` (any user-facing text) |
| `src/*` | `docs/architecture/overview.md` |

Every commit that changes behaviour also adds or edits its branch's changelog fragment in
[changelog/unreleased/](changelog/unreleased/).
