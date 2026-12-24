# Parallel work

How several feature branches run at the same time without colliding. Taken from §1.3–1.4 of
the [November restructure plan](../plans/2026-11-restructure.md); the plan's track names (T1–T6)
are the owners below. When a new plan defines new tracks, update the ownership table here. The server's files named below
(`src/atlas/…`) are the Python ones of that time; today's are in the [overview](../architecture/overview.md#modules).

## Rules that keep branches from colliding
1. **File ownership.** Each track edits only the files it owns (table below). If a track needs a
   change in a file it does not own, it writes it down under "Handoffs" in its PR, and the
   owner (or T6) makes it.
2. **Shared files are edited only in your own feature's lines.** These are touched by several
   tracks: `web/src/lib/api.ts`, `server/src/lib.rs`, `server/src/db/schema.sql`, `server/src/db/tables.rs`,
   `server/src/home.rs`. Add or remove only the lines for your
   feature, never reorder or reformat others', and rebase on `main` before merging.
3. **One schema change per wave.** Only T2 bumps the database schema in wave 1 (to version 11).
   T5 takes version 12 in wave 2. T3 makes no schema change (the pipeline comes later).
4. **Docs per feature.** After T1, each feature has its own doc file. A track edits its own
   domain docs and adds a changelog fragment (`docs/changelog/unreleased/<branch>.md`) instead
   of appending to a shared log, so changelog entries never conflict.
5. **Seed data by function.** In `src/atlas/services/seed.py`, T2 edits only `_areas()`, and T4
   only `_habits()`.

## File ownership

> The table is the November tracks' and is kept as their record. Some files it names are gone
> (`sections.ts`, `ProfileDialog.tsx`, the Area, Catalog, and quest Today pages, the old Home
> cards, `docs/domain/life-areas.md`, and the old habit card, form, and pages, which the
> [habits rebuild](../plans/habits-brief.md) replaced with `web/src/components/habits/` and
> `web/src/pages/habits/`):
> the [redesign brief](../plans/redesign-brief.md) replaced track T2 and runs as one branch, in
> phases, so it needs no ownership split.

| Files | Owner |
| ----- | ----- |
| `docs/**` structure, `CLAUDE.md`, `.claude/rules/**`, `.claude/hooks/**`, `.claude/skills/docs-sync/**` | T1 |
| `web/src/components/Layout.tsx`, `web/src/App.tsx`, `web/src/lib/sections.ts`, `web/src/pages/{AreaPage,CatalogPage,SectionPage}.tsx`, new `web/src/pages/SettingsPage.tsx`, `web/src/components/ProfileDialog.tsx`, `web/src/components/habits/HabitFormDialog.tsx` (area picker only), new `web/src/lib/labels.ts`, `src/atlas/services/areas.py`, `src/atlas/services/metrics.py`, `src/atlas/db/models.py` + `engine.py` (wave 1), `docs/product/navigation.md`, `docs/domain/life-areas.md` | T2 |
| `web/src/pages/{SleepPage,ScreenPage,EntriesPage}.tsx`, `web/src/components/home/{SleepCard,ScreenTimeCard,Charts}.tsx`, `web/src/components/screen/**`, new `web/src/components/settings/{ScreenTimeSettings,DataSourcesSettings}.tsx`, `src/atlas/services/{sleep,screen,entries}.py` (filters only), `docs/domain/{sleep,screen-time,history}.md`, `docs/data-sources/**` | T3 |
| `web/src/components/{LogDialog,LogForm}.tsx`, `web/src/components/home/HomeCards.tsx`, `web/src/components/habits/HabitCard.tsx`, `web/src/pages/{HabitsPage,HabitPage}.tsx`, `src/atlas/services/habits.py` (labels only), `docs/domain/{habits,home}.md` | T4 |
| Replaced by the quest plan: Q2 owns `web/src/pages/quests/*` (except Today and Calendar) and `web/src/components/quests/*` (except `time/`); Q3 owns `web/src/pages/quests/{TodayPage,CalendarPage}.tsx`, `web/src/components/quests/time/*`, and the Home card ([quests-plan §7](../plans/quests-plan.md#7-delivery-three-prs-two-of-them-in-parallel)) | T5 |
| Everything still unowned, plus cross-cutting sweeps | T6 |

Ownership changes from the plan's decisions (§7):

- T4 also owns: `web/src/components/habits/HabitFormDialog.tsx` (area picker),
  `src/atlas/services/habits.py` (`create_habit` area), the header bell in
  `web/src/components/Layout.tsx` (removal only), and the wording in
  `web/src/pages/SectionPage.tsx`.
- T2 keeps the rest of `Layout.tsx`, `App.tsx`, `sections.ts`, Area, Catalog, and Settings for
  later.

## Changelog fragments

Each branch writes `docs/changelog/unreleased/<branch>.md` instead of editing the year file.
See [changelog](../changelog/README.md).
