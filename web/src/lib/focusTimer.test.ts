import { describe, expect, it } from 'vitest'

import {
  DEFAULT_TIMER_SETTINGS,
  finishBlock,
  formatTimeLeft,
  formatTimerFace,
  nextPhase,
  parseTimerSettings,
  pauseTimer,
  phaseLabel,
  resetTimer,
  startTimer,
  timeLeft,
} from './focusTimer'

const MIN = 60_000
const pomodoro = DEFAULT_TIMER_SETTINGS

describe('timer state', () => {
  it('starts, counts from the clock, pauses, and resumes where it stopped', () => {
    let state = startTimer(resetTimer(pomodoro), 0)
    expect(timeLeft(state, 10 * MIN)).toBe(15 * MIN)
    state = pauseTimer(state, 10 * MIN)
    expect(timeLeft(state, 99 * MIN)).toBe(15 * MIN)
    state = startTimer(state, 100 * MIN)
    expect(timeLeft(state, 105 * MIN)).toBe(10 * MIN)
  })

  it('stays put while time is left, then readies the break, which waits for Start', () => {
    const running = startTimer(resetTimer(pomodoro), 0)
    expect(finishBlock(running, pomodoro, 24 * MIN)).toBe(running)
    const next = finishBlock(running, pomodoro, 25 * MIN)
    expect(next).toMatchObject({ phase: 'short', endsAt: null, leftMs: 5 * MIN, focusDone: 1 })
  })

  it('stops a countdown at zero', () => {
    const settings = { ...pomodoro, kind: 'countdown' as const, countdownMinutes: 5 }
    const done = finishBlock(startTimer(resetTimer(settings), 0), settings, 6 * MIN)
    expect(done).toMatchObject({ phase: 'countdown', endsAt: null, leftMs: 0 })
    expect(startTimer(done, 7 * MIN)).toBe(done)
  })

  it('can skip a block early', () => {
    const skipped = finishBlock(resetTimer(pomodoro), pomodoro, 0, true)
    expect(skipped.phase).toBe('short')
  })
})

describe('nextPhase', () => {
  it('takes a long break after every fourth focus block', () => {
    const phases: string[] = []
    let at = { phase: 'focus' as ReturnType<typeof nextPhase>['phase'], focusDone: 0 }
    for (let i = 0; i < 8; i++) {
      at = nextPhase(at.phase, at.focusDone, 4)
      phases.push(at.phase)
    }
    expect(phases).toEqual(['short', 'focus', 'short', 'focus', 'short', 'focus', 'long', 'focus'])
  })
})

describe('settings', () => {
  it('falls back to 25 / 5 / 15 every 4, and clamps stored values', () => {
    expect(parseTimerSettings(null)).toEqual(pomodoro)
    expect(parseTimerSettings('not json')).toEqual(pomodoro)
    expect(parseTimerSettings('{"kind":"countdown","focusMinutes":500,"shortMinutes":0}')).toEqual({
      ...pomodoro,
      kind: 'countdown',
      focusMinutes: 120,
      shortMinutes: 1,
    })
  })
})

describe('labels', () => {
  it('formats the time left, rounding up', () => {
    expect(formatTimeLeft(25 * MIN)).toBe('25:00')
    expect(formatTimeLeft(245_001)).toBe('4:06')
    expect(formatTimeLeft(61 * MIN)).toBe('1:01:00')
    expect(formatTimeLeft(-5)).toBe('0:00')
    expect(formatTimerFace(245_001, 25 * MIN)).toBe('04:06')
    expect(formatTimerFace(25 * MIN, 25 * MIN)).toBe('25:00')
    expect(formatTimerFace(59 * MIN, 90 * MIN)).toBe('0:59:00')
    expect(formatTimerFace(90 * MIN, 90 * MIN)).toBe('1:30:00')
  })

  it('names the round within the set', () => {
    const state = { ...resetTimer(pomodoro), focusDone: 5 }
    expect(phaseLabel(state, pomodoro)).toBe('Focus · round 2 of 4')
  })
})
