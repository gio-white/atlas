- **2026-12-07 —** `habits-one-page` — Habits is one page over Home's chosen background, in
  liquid glass ([habits](../../domain/habits.md#screens), [decision 0013](../../decisions/0013-habits-one-page-week-calendar.md)).
  A panel on the left lists the tracked habits (time-of-day icon, how often, streak), archived
  habits, and New habit; picking one narrows the page to it (`?habit=`), picking it again shows
  all. The main element is the week's calendar (‹ This week ›): each day a bar that fills with
  colour (Done, In progress, To do today, Missed, Waiting, Frozen, Scheduled, Not scheduled),
  with each habit's week target ("4/7") and pace (Kept, On track, Behind, Missed) on the right.
  Under it, Completion stats: Kept this week against last week, check-ins, habits on track or
  the habit's pace, the longest or current streak, Kept last 4 weeks, each day's share, and the
  last 8 weeks. The Day and Week tabs are gone; `/habits/week` redirects to `/habits`. The week
  view adds `target` (`week_target`), `best_streak`, per-habit kept figures and trend, `days`,
  `kept_last_4_weeks`, and `trend`. Tests: `tests/domain/test_habits.py`,
  `tests/services/test_habit_views.py`, `web/src/lib/habitsPage.test.ts`,
  `web/src/pages/habits/HabitsPage.test.tsx`.
- **2026-12-08 —** `habits-month-view` — Habits gets a **Week / Month** switch
  ([habits](../../domain/habits.md#screens)). Month (`?view=month`, ‹ This month ›) shows every
  day of the month as a slimmer bar per habit, weeks in alternating soft tints (accent and cyan)
  with ISO week labels, the habit list narrowed to names, the month's target and pace, and stats
  for the month: Kept this month vs last month, a full-width days chart tinted by week, and the
  last 6 months. On a phone each habit's month is a small calendar. New `GET /views/habits/month`;
  both views now share one shape (`span`, `start`, `end`, `kept_previous`, trend items
  `{start, end, …}`), and `week_target` became `period_target` (a week counts in the month it
  ends in). Motion is softer app-wide: 300ms on a long ease-out by default
  ([decision 0014](../../decisions/0014-soft-motion.md)), and the Habits page fades a new week or
  month in and eases its layout. Tests: `tests/domain/test_habits.py`,
  `tests/services/test_habit_views.py`, `tests/api/test_app.py`,
  `web/src/lib/habitsPage.test.ts`, `web/src/pages/habits/HabitsPage.test.tsx`.
- **2026-12-09 —** `habit-flags` — Right-click a habit on the Habits page (long press on a phone)
  for its glass menu ([habits](../../domain/habits.md#screens)): flag it **Priority** (listed first),
  **Watch**, or **Steady**, answer or freeze the *As of* day, show only it, open it, or archive it.
  A flag shows as a badge on the habit's icon and a stripe of its colour, in the list and on the
  calendar. A day bar's right-click opens its day actions too. New `habit.flag` (schema 16,
  [migrations](../../architecture/migrations.md)), `PUT` / `DELETE /habits/{slug}/flag`, flags in
  export and import.
