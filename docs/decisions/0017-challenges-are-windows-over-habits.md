# 0017 — Challenges are windows over habits, joined from a catalog

Status: accepted (2026-12-15, Giorgio).

## Context

Giorgio asked for challenges: like a time-limited event in a game, complete certain kinds of
activity over a set period and keep track of it, without making Atlas redundant. Habits already
judge repeated activity day by day (rules, marks, data sources, periods, targets, pace); Quests
hold one-off outcomes. The analysis listed nine decisions
([challenges analysis](https://claude.ai/artifact/8e75bCyqLRXPbBdbCESDQd)); Giorgio answered
them and then refined them.

## Decision

- A challenge is a fixed window (start and end date) over **habits** and **running totals**
  (session time on a quest item or every session, a metric's sum). It lives under Habits
  (`/habits/challenges`) and shows on Home as an event card; it is not a sixth destination.
- Its habits are ordinary habits: one tick counts for both. Joining makes the habits it asks for
  (archived when it ends), or counts habits you already have instead.
- Challenges come mainly from a **catalog** whose author sets everything, tiers included; your
  own challenges are the second option, with tiers you set. Joining copies the entry, and the
  challenge keeps the entry's key, so a shared or community catalog can be added later. Atlas
  stays single-user ([decision 0001](0001-local-first-single-user.md)).
- The result is **tiers** (Bronze, Silver, Gold, Platinum, Diamond at the author's thresholds)
  over the average of each habit's and total's completion, given once the last day is over. No
  "Out of reach" state.
- A challenge is due every day of its window: **freezes do not apply**. A freeze-aware option
  may come later.
- A challenge carries a badge (shown in the earned tier's metal), a difficulty label, and a
  reward line. No points or XP.
- Everything but the stored facts is computed on read ([decision 0002](0002-progress-computed-on-read.md)).
  Archiving the habits made for a challenge is the one write after it ends, done once.

## Consequences

- Schema 18 adds `challenge`, `challenge_habit`, `challenge_total`; exports carry them.
- A quest item a challenge counts sessions under cannot be deleted until the challenge goes.
- The Habits views settle ended challenges before they load, so made habits leave the list.

See [challenges](../domain/challenges.md).
