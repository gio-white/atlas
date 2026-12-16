# 0014 — Soft motion by default

Status: timings superseded by [decision 0019](0019-quick-soft-motion.md) (2026-12-16); the soft
curve stays. Accepted 2026-12-08, Giorgio.

## Context

Giorgio found several transitions too harsh (Home's peripheral-to-flat change among them) and set
a design rule: make every transition a little smoother and softer; he will name the exceptions.
Tailwind's default transition is 150ms on a short curve, and many components use `transition-*`
without a duration of their own.

## Decision

- The app's default transition is 300ms on a long ease-out, `cubic-bezier(0.22, 1, 0.36, 1)`,
  set once in the theme (`--default-transition-duration`, `--default-transition-timing-function`),
  and `ease-out` uses the same curve. Every transition without its own duration follows it.
- Larger changes take longer (500–700ms) and things that appear fade and rise in rather than
  jump. Layout changes ease where the browser supports it.
- Reduce motion still turns movement off (`motion-safe:`, and the entrance animation is off).
- Exceptions only when Giorgio asks for one.

## Consequences

- Components with an explicit short duration (`duration-200`) keep it until their page is
  softened; new work follows the rule. The Habits page follows it in full
  ([design system](../product/design-system.md#motion)).
