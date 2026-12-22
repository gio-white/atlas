# 0023 — Chapters are groups, and task weights are percentages

Status: accepted (2026-12-20, Giorgio's picks in the Quests design review, items 1 and 3). Amended by [0030](0030-the-map-is-the-main-quests-page.md): loose tasks count as one part.
Changes how progress is computed in [quests](../domain/quests.md#progress-progress); the
hierarchy of [decision 0006](0006-quest-model-replaces-goals-and-tasks.md) stays.

## Context

The review found five named levels between an ambition and a task, each with a level tag, a
state chip, and a share of the level above, and a raw "Weight" number on every container and
task whose meaning was only visible as a computed percentage. People read two different
percentages beside the same item (its share and its progress) and could not tell them apart.

## Decision

- **A chapter is a grouping of tasks inside a milestone or side quest, not a level.** It is
  shown as a heading over its tasks, with no tag, state chip, or share. Its tasks count straight
  toward the milestone or side quest. Tasks are not filed into chapters from the Inbox, and an
  Inbox task is not turned into one; chapters are made inside a milestone or side quest. The
  table and its API stay.
- **Only tasks have a weight, and it is a percentage of their milestone or side quest.** The
  weights of the tasks under one milestone or side quest (chapters included) add up to 100; the
  editor keeps them there, and `PUT …/task-weights` refuses a set that does not. Tasks without a
  weight split what is left evenly. No weights on goals, ambitions, milestones, or chapters for
  now: goals and ambitions average their children evenly.
- Shares are hidden unless a weight was set ("Counts 60%"), so the only percentage shown by
  default is progress.
- A container completed by hand keeps its real progress; the ring shows a check badge, not
  100 %.

## Consequences

- Schema 20 converts stored task weights to percentages; container and chapter weight columns
  remain but are ignored. Old exports are converted on import.
- A task moved into or out of a milestone leaves the others' weights as they were: shares are
  scaled to add up to 1, and the next edit in How each task counts sets them to 100 again.
- A different view of the whole hierarchy (review item 5) is still to come; this decision does
  not cover it.
