// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import {
  CLOCK_STYLE_STORAGE_KEY,
  clockCells,
  isClockStyle,
  readClockStyle,
  setClockStyle,
  steadyTime,
} from './clockStyle'

beforeEach(() => localStorage.clear())

describe('clock style', () => {
  it('defaults to flip and keeps a valid choice', () => {
    expect(readClockStyle()).toBe('flip')
    setClockStyle('plain')
    expect(localStorage.getItem(CLOCK_STYLE_STORAGE_KEY)).toBe('plain')
    expect(readClockStyle()).toBe('plain')
    localStorage.setItem(CLOCK_STYLE_STORAGE_KEY, 'neon')
    expect(readClockStyle()).toBe('flip')
    expect(isClockStyle(null)).toBe(false)
  })
})

describe('clockCells', () => {
  it('pads the leading group, so a clock keeps its card count', () => {
    expect(steadyTime('9:41')).toBe('09:41')
    expect(steadyTime('09:41')).toBe('09:41')
    expect(steadyTime('12.05')).toBe('12.05')
    expect(steadyTime('1:04:59')).toBe('01:04:59')
  })

  it('splits a time into digit cards and colons', () => {
    expect(clockCells('09:41').map((cell) => (cell.kind === 'digit' ? cell.char : ':'))).toEqual([
      '0',
      '9',
      ':',
      '4',
      '1',
    ])
    expect(clockCells('9.41').filter((cell) => cell.kind === 'colon')).toHaveLength(1)
    expect(clockCells('1:04:59')).toHaveLength(7)
  })

  it('keys cards from the right, so minutes keep theirs when the hour loses a digit', () => {
    const before = clockCells('10:00').map((cell) => cell.key)
    const after = clockCells('9:59').map((cell) => cell.key)
    expect(after.every((key) => before.includes(key))).toBe(true)
    expect(before).toHaveLength(after.length + 1)
  })
})
