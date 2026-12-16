# 0019 — Quick, soft motion: toggles answer at once

Status: accepted (2026-12-16, Giorgio). Replaces the timings of
[decision 0014](0014-soft-motion.md); its curve stays.

## Context

Decision 0014 made every transition softer and longer (300ms by default, 500–700ms for bigger
changes). Giorgio then found that flipping a toggle felt like loading: on the Habits page, picking
a habit took about 0.8 s to settle, and Day / Week, period, and tray switches about 0.35 s. He
asked for transitions that do not make the app feel slow, while keeping it smooth.

## Decision

- Keep the long ease-out curve, `cubic-bezier(0.22, 1, 0.36, 1)`: it starts fast and settles
  softly, so short durations still read as smooth.
- Default transition 150ms. Anything that answers a tap (thumbs, colours, folds, chevrons,
  entrances) at most 200ms. Values that grow (bars, rings, charts) 300ms. Menus 160ms.
- Longer only where motion follows time or a resting pointer, not a tap: the flip clock (280ms)
  and the Focus screen's controls fading (500ms).
- Reduce motion still turns movement off.

## Consequences

- Picking a habit on the Habits page settles in about 0.38 s instead of 0.8 s; Home's Day / Week,
  Plan's tray, and Screen time's period settle in about 0.19 s instead of 0.33 s.
- New work uses `duration-200` (or none, for 150ms) for answers to a tap and `duration-300` for
  growing values. Numbers are in the [design system](../product/design-system.md#motion).
