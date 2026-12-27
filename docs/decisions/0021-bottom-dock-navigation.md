# 0021 — A bottom dock for navigation, and icons on rounded squares

Status: proposed (2026-12-16, asked for by Giorgio; awaiting his review of the PR).
Replaces the navigation part of [decision 0012](0012-liquid-glass-navigation-and-home.md).
Its hover magnification is replaced by [decision 0024](0024-liquid-glass-design-system.md) (2026-12-21).
(0020 is taken by the Home sphere on its own branch.)
Amended by [0031](0031-home-is-the-day-on-a-dial.md) on the dock's look, and by
[0040](0040-the-orb-is-the-middle-of-the-dock.md) on what it holds.

## Context

The left glass pill (decision 0012) kept a 96px gutter on every page, and Settings sat apart in
the bottom-left corner. Giorgio found the space badly used and asked for navigation that works
like a desktop dock: a glass pane at the bottom centre, icons that grow a little when pointed
at, out of the way unless you reach for it, so pages can run to the left edge. He also asked
that icon highlights be squares with rounded corners in the proportion of Apple's icons instead
of circles, as a rule across the app.

## Decision

- One dock for every screen size, at the bottom centre: Home, Quests, Habits, Stats, Library, a
  divider, Settings. The phone tab bar and the separate Settings button go.
- With a mouse, the icon under the pointer grows up to 1.4× and its neighbours less (cosine
  falloff over 100px), from the bottom edge, with a name label above. Transforms only, so the
  dock and the page never move (decision 0016, layout stability).
- **Hide until needed** is the default: after a first look the dock slides away to a small
  handle and comes back when the pointer nears the bottom centre, on a press of the handle, on
  keyboard focus, or (touch) on scrolling up. **Always show** is a device setting in Settings →
  Appearance (`atlas-dock`).
- Pages drop the left gutter and keep 112px at the bottom so their end scrolls clear of the dock.
- (Replaced by [0037](0037-designs-start-in-the-playground.md): an icon alone is a circle.) Icons you press sit on `squircle` tiles (22.5% radius, continuous corners where
  `corner-shape` is supported). Circles stay where the circle means something (a done check, a
  date, day letters, a badge).

## Consequences

- Every page gains about 72px of width from 768px up; the dock covers the bottom 80px of the
  page only while shown.
- Navigation takes one more step when hidden (reach, then click). The handle and the 1.8 s first
  look keep it findable, and Always show is one switch away.
- Exact rules: [navigation](../product/navigation.md#shell); tiles and dock styling:
  [design system](../product/design-system.md#shell).
