# 0016 — Layout stability

Status: accepted (2026-12-09, Giorgio).

## Context

Giorgio noticed elements moving when something unrelated changed: switching Home's Sleep or
Screen time card to Week resized the card and pushed the one below; choosing a day on This week
moved **Plan a session** and the Habits card; a confirmation was inserted above Home's cards and
pushed them all down; going from a short page to a long one moved everything sideways by a
scrollbar's width; the Quests tabs slid when the Inbox count arrived. He asked for every element
to have a place of its own, unaffected by the variable ones, solved systematically rather than
page by page.

## Decision

- The page and every scrolling box keep a stable scrollbar gutter.
- Views a switch chooses between share one box sized to the largest (`StableSwap`).
- Things that come and go keep their slot (invisible, not removed); cards with variable lists
  keep one height and scroll inside; confirmations float (`StatusToast`).
- Selection never changes font weight; variable labels truncate on one line; numbers that change
  are tabular.
- The first paint waits for the bundled fonts, at most 400ms.
- The rules and tools are in the [design system](../product/design-system.md#layout-stability).
  New work follows them.

## Consequences

- Home's note is always four lines tall, and This week's session list has a fixed height that
  scrolls.
- Content a filter replaces (picking a habit on the Habits page) can still change the page's
  length below it.
- On Windows and Linux with classic scrollbars, a page too short to scroll shows an empty
  gutter on the right.
