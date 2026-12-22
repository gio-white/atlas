# 0024 — Liquid Glass design system, dock and header

Status: accepted (2026-12-21, Giorgio's two specs: "Liquid Glass design system and navigation
dock" and "Apple Liquid Glass Navigation & Global Design System", with reference renders).
Replaces [decision 0022](0022-glass-without-edges.md) (glass without edges) and the hover
magnification of [decision 0021](0021-bottom-dock-navigation.md); keeps 0021's bottom dock and
its hide-until-needed behaviour.
Amended by [0031](0031-home-is-the-day-on-a-dial.md) on the dock's look.

## Context

Giorgio asked for one cohesive dark Liquid Glass system across the app, built with React,
Tailwind and Framer Motion: an obsidian canvas with drifting ambient light, translucent frosted
panels with a specular rim, concentric capsule geometry, glossy amber glass beads, a six-item
floating dock with a warm glass pill that morphs between items, a unified one-row header, and a
defined set of motions (pill morph with velocity stretch, pointer-tracked specular light, icon
micro-interactions, a press detent, badge inertia, glass-pane page transitions), all respecting
reduced motion and the keyboard.

## Decision

- **Motion library**: `motion` (Framer Motion's current package, `motion/react`) for springs,
  shared-element `layoutId` morphs and presence; CSS keeps everything a transition can do.
  `MotionConfig reducedMotion="user"` wraps the app.
- **Canvas and glass**: dark canvas #0B0D11 → #12151C; glass fill about rgba(28, 30, 36, 0.55),
  blur 28px (controls) and 40px (panels), saturate 180%; a 1px specular rim inside the top
  (white 18%) and bottom (6%) edges, drawn as inset shadows. This reverses 0022: the spec asks
  for the rim, and drawn inside the shape it reads as light, not an outline.
- **Pointer light**: one app-wide listener sets `--spec-x`, `--spec-y` and `--spec` on the glass
  under the pointer; CSS draws a highlight and a brighter stretch of rim there.
- **Geometry**: capsules for the dock, pills, tabs and header buttons; pill-squircle dock tiles
  (24px on 60px); cards, panels and dialogs `rounded-card` (32px, within both specs' 24–36px).
  The dock does not follow the strict concentric rule (a stadium around squircles cannot); the
  segmented controls and header pills do.
- **Press**: both specs name a press scale; the later one (0.94, rebound to about 1.03) wins
  everywhere, including the dock (the first said 0.92 and 1.04).
- **Dock**: the six existing destinations keep their names (Quests is the spec's "Roadmap", Stats
  its "Analytics"). No hover magnification: the morphing pill and the icon motions replace it.
  The pill moves on the press, before the next page loads. Arrow keys, Home and End move focus
  (one tab stop).
- **Header**: section title and tabs move from the page into the header row; the tabs use the
  same morphing pill. Speak and Add become tinted glass pills with a back-glow in dark (the spec's
  #38BDF8 and #F59E0B); light keeps solid colours.
- **Light theme** keeps working with lighter values of the same tokens; the specs describe dark.

## Consequences

- Every page gets the new canvas, ambient light, card radius, rim and transitions at once; pages
  not yet restyled as glass keep their solid cards with the new radius.
- The bundle grows by Motion (about 40 kB gzipped).
- A page change no longer jumps: the new page cross-fades in over 340ms. Pages that change
  inside one route (a habit to another habit) also re-enter.
