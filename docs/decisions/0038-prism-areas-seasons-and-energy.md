# 0038 — Prism: areas of life, seasons, and energy

Status: accepted (2026-12-27). Giorgio chose the name, the areas, seasons with presets, the links with
an importance from 1 to 5, and that effects fade instead of ending. The numbers in the rules are
Claude's, tried on a made-up year, and meant to be tuned.

## Context

Atlas collects sleep, screen time, habits, quests, and health figures, each on its own screen. Nothing
said how they add up, or whether one part of life was paying for another.
[Decision 0008](0008-areas-removed-metrics-carry-an-origin.md) removed areas, and said that grouping
would come back only as a new feature.

## Decision

- **Areas come back as links, not as a label.** A habit, goal, or reading can count toward several areas,
  with its own importance in each. Metrics stay ungrouped, and the table is `life_area`, so it is
  never confused with the old `area`.
- **Scores are computed on read**, like everything else ([0002](0002-progress-computed-on-read.md)).
  Changing a link changes the past too: the past is always judged by today's idea of what counts.
- **Effects fade.** What is frequent is an average in which older days weigh less, what is rare slips from the
  last time, and a finished goal weighs less each day. No weekly or seasonal reset.
- **Seasons change the focus, not the scores.** The focus arrives over 30 days, so the index doesn't
  jump when one starts.
- **Six presets, in code.** A long list makes choosing harder. A season copies its preset, so editing
  the list never rewrites a season you had. Your own season asks only for its main areas; setting each area
  is possible, not the default.
- **Extra effort counts most where the focus is.** An area can pass 100; elsewhere more of the same
  soon adds almost nothing, so one area can't hide the others.
- **Missing data is left out.** A watch that wasn't worn is not a bad day.
- **Energy is computed only.** Sleep alone calls a long night with a fever restful, so the heart
  figures weigh half when they are there.

## Consequences

- A score needs its first full turn of data, so a new area shows none for some days.
- The index is a weighted average: a strong area can still make up for a weak one, so views name
  the lowest area beside it.
- The importances are your judgment. Weights worked out from the data can replace them later
  without changing what is stored.

See [Prism](../domain/prism.md).
