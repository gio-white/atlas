import type { Transition } from 'motion/react'

/**
 * Shared motion presets for Motion (`motion/react`). Springs carry the "liquid glass" feel;
 * under `prefers-reduced-motion` callers swap them for `FADE`, a crisp opacity change.
 */

/** A pressed control rebounding: quick, a little bounce. */
export const SPRING_PRESS: Transition = { type: 'spring', stiffness: 420, damping: 24, mass: 0.8 }

/** A panel opening or a layout settling: soft, no visible bounce. */
export const SPRING_SOFT: Transition = { type: 'spring', stiffness: 260, damping: 32, mass: 0.9 }

/** A selection lens gliding between options (Week / Month). */
export const SPRING_PILL: Transition = { type: 'spring', stiffness: 380, damping: 28, mass: 0.9 }

/** What every animation becomes under reduced motion. */
export const FADE: Transition = { duration: 0.15, ease: 'linear' }

/** Delay between nodes popping in turn when a drag paints several days at once. */
export const PAINT_STAGGER_MS = 35
