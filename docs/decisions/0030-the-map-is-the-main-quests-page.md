# 0030 — The map is the Main quests page, and loose tasks count as one part

Status: accepted (2026-12-22, Giorgio). Amends
[0023](0023-chapters-are-groups-and-task-weights-are-percentages.md) on how goals and ambitions
average.

## Context

An ambition, its goals, and their milestones each had a page of cards, so nothing showed how they
merge. Giorgio asked for a graph with a spatial feel for the hierarchy, details on click, and a
nested table, and chose between drafts. Drawing the lines as thick as what they count for also showed
a flaw: a goal averaged its milestones and loose tasks evenly, so one small task counted as much as a
whole milestone.

## Decision

- Main quests is one page: a map of streams for one ambition at a time, the same tree as a table, and
  one pane for the details of whatever is chosen. The ambition and goal pages are removed; their
  addresses redirect to the map.
- Goals under no ambition have a map of their own instead of an invented ambition.
- In a goal or ambition all loose tasks together count as one milestone or one goal, split evenly.
- Tasks stay folded behind the next one. One control raises or lowers the detail everywhere, and any
  branch can differ.
- The server computes shares, what finishing adds, and activity. The browser only lays items out.
- No graph library: the tree has a fixed shape, and following the scroll needs its own layout.

## Consequences

- Progress of goals and ambitions with loose tasks changed once, with no stored data touched.
- Side quests keep their cards and page.
- Two other ideas for the same data, a mountain to climb and a replay, are left out; the first may
  return as a scene.
