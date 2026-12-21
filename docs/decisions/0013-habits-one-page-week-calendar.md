# 0013 — Habits is one page with a week calendar

Status: accepted (2026-12-07, Giorgio). The calendar's look (bars, the left list, red Missed) is superseded by [decision 0026](0026-habits-glass-matrix.md); one page, the target and pace, and the stats stand.

## Context

Habits had two tabs ([decision 0010](0010-habits-rebuilt-as-rules-marks-and-freezes.md)): Day
(`/habits`), a list of the day's habits with status icons, and Week (`/habits/week`), a grid of
small icons. Giorgio sent a reference layout and asked for one dedicated pane: the tracked
habits in a panel on the left, the weekly calendar as the main element with bars that fill with
colour instead of check and circle icons, each habit's weekly target and whether it is on time
beside the calendar, and fuller completion stats under it, across all habits by default and for
one habit when it is picked in the list.

## Decision

- `/habits` is one page; the Day and Week tabs are gone and `/habits/week` redirects to it. Home's
  Habits card keeps the day rows.
- The page sits over Home's chosen background with liquid glass panels
  ([decision 0012](0012-liquid-glass-navigation-and-home.md)).
- Each day is a bar filled with a colour per status. Missed is a soft red: the earlier rule that
  Not done is never red (habits brief §13) gives way to Giorgio's ask for colours that speak. The
  habit page's history keeps its own squares.
- The week target is computed on read from the existing rule (no new field): a daily habit's
  scheduled days, a weekly habit's week target, a monthly habit's month target. Pace (Kept, On
  track, Behind, Missed) compares Done days with a steady pace by now. A daily habit with one
  missed day is Behind, not Missed, until no day is left.
- Picking a habit in the list filters the calendar and the stats and is kept in the address
  (`?habit=`), so a reload or a shared link shows the same view.

## Consequences

- The week view (`GET /views/habits/week`) carries each habit's target and pace, best streak,
  kept figures, and 8-week trend, plus the week's day counts and trend, so the page computes
  nothing itself.
- The Day tab's week strip and its arrows are removed.
