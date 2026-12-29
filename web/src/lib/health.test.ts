import { describe, expect, it } from 'vitest'

import type { HealthFigure, HealthView, SleepNight } from './api'
import { figureText, placeOf, summary } from './health'

const night = { asleep_minutes: 430.4 } as SleepNight
const heart: HealthFigure = {
  kind: 'resting_heart_rate',
  values: [54, 63],
  average: 58,
  change: null,
  usual: { low: 51, high: 57 },
}
const view: HealthView = {
  as_of: '2026-12-29',
  days: ['2026-12-28', '2026-12-29'],
  nights: [night, night],
  average_asleep: 430,
  usual_asleep: { low: 400, high: 460 },
  figures: [heart],
}

describe('health', () => {
  it('writes a figure with its own decimals and sign', () => {
    expect(figureText('steps', 8123)).toBe('8,123')
    expect(figureText('weight', 75)).toBe('75.0')
    expect(figureText('skin_temperature', 0.5)).toBe('+0.5')
    expect(figureText('skin_temperature', -0.2)).toBe('−0.2')
    expect(figureText('blood_oxygen', null)).toBe('—')
  })

  it('places a value in your usual range, ends included', () => {
    const usual = { low: 51, high: 57 }
    expect([50, 51, 57, 58].map((value) => placeOf(value, usual))).toEqual([
      'below',
      'usual',
      'usual',
      'above',
    ])
    expect(placeOf(54, null)).toBeNull()
    expect(placeOf(null, usual)).toBeNull()
  })

  it('says what stands out on the day shown', () => {
    expect(summary(view, 0)).toBe('Your night was as usual')
    expect(summary(view, 1)).toBe('Resting heart rate is above your usual')
    const short = { ...view, usual_asleep: { low: 440, high: 460 } }
    expect(summary(short, 1)).toBe('2 readings are outside your usual')
    expect(summary({ ...view, nights: [null, null] }, 1)).toBe('No night was recorded')
  })

  it('leaves out what is still being counted and weight', () => {
    const steps: HealthFigure = { ...heart, kind: 'steps' }
    const weight: HealthFigure = { ...heart, kind: 'weight' }
    expect(summary({ ...view, figures: [steps, weight] }, 1)).toBe('Your night was as usual')
  })

  it('does not call a day usual before there is a usual', () => {
    const early = { ...view, usual_asleep: null, figures: [{ ...heart, usual: null }] }
    expect(summary(early, 1)).toBe('Learning your usual')
  })
})
