# 0025 — Home's orb is a 2D canvas, not three.js

Status: accepted (2026-12-21, Giorgio asked to replace the point sphere with a liquid glass orb
in a glass bento hero). Supersedes [0020](0020-three-js-for-home-sphere.md).
Amended by [0031](0031-home-is-the-day-on-a-dial.md) on where the orb sits.

## Context

Giorgio's Liquid Glass hero brief replaces the three.js point sphere with a translucent glass orb
whose ribbons and halo follow sound (RMS from a 256-point `AnalyserNode`), cross-fade to cyan
while Speak listens, tilt their highlight toward the pointer, and start Speak when pressed. The
brief allowed Canvas, WebGL, three.js or SVG.

## Decision

- Draw the orb with the 2D canvas API (`GlassOrb.tsx`): radial gradients for the body, halo,
  edge and highlight, and three ribbons of fine strokes blended additively. A frame is a few
  hundred path points; no shader, no WebGL context, no extra chunk.
- Remove `three` and `@types/three` (about 130 kB gzipped and a lazy chunk) with `PointSphere`.
- The numbers behind the look (states, colours, scale, pace, glow, loudness) are pure functions in
  `lib/glassOrb.ts`, tested without a canvas.
- Keep what 0020 got right: sound only measured, never kept; nothing drawn while the tab is
  hidden or the orb is off screen; pixel ratio capped at 2; never frozen with reduce motion (a
  third of the pace and a glow pulse instead), since Giorgio's Windows PC asks for less motion.

## Consequences

- Home loads one dependency less, and the orb works where WebGL is off.
- Lighting is painted, not physically modelled; a true refractive 3D orb would need WebGL again.
