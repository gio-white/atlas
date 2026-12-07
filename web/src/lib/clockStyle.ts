/**
 * How Atlas draws a time: the Home hero, Focus → Clock, the time over Focus → Image, and the
 * Timer's countdown all use one face (`web/src/components/clock/ClockDigits.tsx`). The style is a
 * device preference, like the theme; Flip is the default.
 */

import { useSyncExternalStore } from 'react'

export type ClockStyle = 'flip' | 'plain'

export const CLOCK_STYLES: readonly { id: ClockStyle; label: string }[] = [
  { id: 'flip', label: 'Flip' },
  { id: 'plain', label: 'Plain' },
]

export const CLOCK_STYLE_STORAGE_KEY = 'atlas-clock-style'
export const DEFAULT_CLOCK_STYLE: ClockStyle = 'flip'
/** One flip, top half falling then bottom half landing. */
export const FLIP_MS = 560

const CHANGE_EVENT = 'atlas-clock-style'

export function isClockStyle(value: string | null): value is ClockStyle {
  return CLOCK_STYLES.some((style) => style.id === value)
}

export function readClockStyle(): ClockStyle {
  try {
    const value = localStorage.getItem(CLOCK_STYLE_STORAGE_KEY)
    return isClockStyle(value) ? value : DEFAULT_CLOCK_STYLE
  } catch {
    return DEFAULT_CLOCK_STYLE
  }
}

/** Keeps the style on this device and redraws every clock on screen. */
export function setClockStyle(style: ClockStyle): void {
  try {
    localStorage.setItem(CLOCK_STYLE_STORAGE_KEY, style)
  } catch {
    // private mode / disabled storage
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** The clock style in use, following changes from this tab and others. */
export function useClockStyle(): ClockStyle {
  return useSyncExternalStore(subscribe, readClockStyle, () => DEFAULT_CLOCK_STYLE)
}

/** One piece of a face: a digit card, or the colon between groups. */
export type ClockCell =
  | { kind: 'digit'; char: string; key: string }
  | { kind: 'colon'; key: string }

/**
 * Splits a time as written ("09:41", "9.41", "1:04:59") into digit cells and separators. Keys
 * count from the right, so the minutes and seconds keep their cards when the hours gain or lose a
 * digit ("10:00" → "9:59") and only those cards that change flip.
 */
export function clockCells(text: string): ClockCell[] {
  const groups = text.split(/[^0-9]+/).filter((group) => group.length > 0)
  const cells: ClockCell[] = []
  groups.forEach((group, groupIndex) => {
    const fromEnd = groups.length - 1 - groupIndex
    if (groupIndex > 0) cells.push({ kind: 'colon', key: `c${fromEnd}` })
    const digits = [...group]
    digits.forEach((char, digitIndex) => {
      cells.push({ kind: 'digit', char, key: `d${fromEnd}-${digits.length - 1 - digitIndex}` })
    })
  })
  return cells
}

/**
 * The time with its leading group padded to two digits ("9:41" → "09:41"), so a clock keeps the
 * same number of cards all day and never shifts sideways when the hour gains or loses a digit.
 */
export function steadyTime(text: string): string {
  return text.replace(/^(\D*)(\d)(?=\D)/, '$10$2')
}
