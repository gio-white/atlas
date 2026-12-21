# 0020 — three.js draws Home's sphere, loaded on its own

Status: superseded by [0025](0025-canvas-glass-orb.md) on 2026-12-21 (accepted 2026-12-16, Giorgio asked for a point sphere "built with something like
three.js").

## Context

Giorgio asked for a 3D sphere of points beside Home's clock that contracts, turns and reacts to
music and to his voice. Atlas had no 3D drawing. A few thousand points with a custom shader is
cheap for the GPU; the questions were the download and keeping Home fast, which he had just
asked for.

## Decision

- Use three.js (`three`), only for the sphere, in its own chunk (`PointSphere.tsx`, lazy):
  Home's first paint never waits for it, and no other page loads it. About 130 kB gzipped.
- One `Points` object with a small vertex / fragment shader: all motion is uniforms (144 section
  offsets, packed four to a `vec4`, from a spring-damper per section computed in JavaScript), so a frame is one draw call
  and no per-point work in JavaScript.
- Sound is measured with the Web Audio API (`AnalyserNode`) only. Inputs and shared tabs are
  never played back, recorded, kept or sent.
- It stops drawing when hidden or off screen, slows to 30 frames a second when docked with
  nothing to react to, moves at half pace with reduce motion (it was frozen at first, which on Windows with Animation effects off left Giorgio with a sphere that did nothing), and can be turned off in Settings →
  Appearance.

## Consequences

- One more dependency to keep current; it is isolated to two files.
- Other 3D ideas can reuse the same chunk pattern.
