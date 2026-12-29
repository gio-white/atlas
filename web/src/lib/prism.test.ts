import { describe, expect, it } from 'vitest'

import type { AreaLinkScore, Energy, EnergyPart, Season } from '@/lib/api'
import {
  changeLine,
  dayAfter,
  energyNote,
  linkNote,
  mainAreas,
  ownFocus,
  partNote,
  scoreText,
  signed,
} from './prism'

const link = (own: Partial<AreaLinkScore>): AreaLinkScore => ({
  id: 1,
  area: 'health',
  sub_area: null,
  habit: null,
  goal: null,
  reading: null,
  name: null,
  importance: 3,
  target: null,
  every_days: null,
  usual: null,
  share: 0.5,
  score: 80,
  fading: false,
  ...own,
})

const part = (own: Partial<EnergyPart>): EnergyPart => ({
  kind: 'last_night',
  score: 100,
  share: 0.25,
  value: 480,
  usual: 480,
  ...own,
})
const energy = (level: number | null, parts: EnergyPart[] = []): Energy => ({
  as_of: '2026-12-27',
  level,
  parts,
  missing: [],
})

describe('scores in words', () => {
  it('writes whole points, with a sign on a change and a dash without a score', () => {
    expect(scoreText(97.7)).toBe('98')
    expect(scoreText(null)).toBe('—')
    expect(signed(-5.9)).toBe('−6')
    expect(changeLine(6.9)).toBe('+7 in 30 days')
    expect(changeLine(-0.3)).toBe('Same as 30 days ago')
    expect(changeLine(null)).toBeNull()
  })
})

describe('linkNote', () => {
  it('says what a thing is asked for', () => {
    expect(linkNote(link({ habit: 'read' }))).toBe('Habit')
    expect(linkNote(link({ habit: 'trip', target: 1, every_days: 90 }))).toBe(
      'Habit, once every 90 days',
    )
    expect(linkNote(link({ reading: 'steps', usual: { target: 8000, every_days: 1 } }))).toBe(
      '8,000 steps a day',
    )
    expect(
      linkNote(link({ reading: 'bad_app_minutes', usual: { target: 60, every_days: 1 } })),
    ).toBe('At most 1h a day')
    expect(linkNote(link({ goal: 1, usual: { target: 120, every_days: 7 } }))).toBe(
      'Goal, 2h a week',
    )
    expect(linkNote(link({ goal: 1, fading: true }))).toBe('Ended, fades with time')
  })
})

describe('energyNote', () => {
  it('names the level, and the part that takes most from it when one is poor', () => {
    expect(energyNote(energy(88.5, [part({ score: 75, kind: 'heart_rate_variability' })]))).toBe(
      'High',
    )
    expect(
      energyNote(
        energy(65, [part({ score: 60 }), part({ kind: 'bedtime', score: 20, share: 0.05 })]),
      ),
    ).toBe('Fair, after a short night')
    expect(
      energyNote(energy(85, [part({ score: 60, kind: 'resting_heart_rate', share: 0.2 })])),
    ).toBe('High, though your heart rate is above usual')
    expect(energyNote(energy(null))).toBe('No data for last night')
  })

  it('writes a bedtime before midnight as a time', () => {
    expect(partNote(part({ kind: 'bedtime', value: 17, usual: -16.4 }))).toBe(
      '00:17, usually 23:44',
    )
  })
})

describe('your own season', () => {
  const areas = [
    { area: 'health', name: 'Health' },
    { area: 'fun', name: 'Fun' },
    { area: 'business', name: 'Business' },
  ]

  it('lets the main areas lead, and keeps what you set yourself', () => {
    expect(ownFocus(areas, [], {}).map((one) => one.focus)).toEqual([3, 3, 3])
    const focus = ownFocus(areas, ['fun'], { business: 3 })
    expect(focus.map((one) => one.focus)).toEqual([2, 5, 3])
    expect(focus[1]).toMatchObject({ share: 0.5, main: true })
    expect(mainAreas(focus)).toBe('Fun')
    expect(mainAreas(ownFocus(areas, [], {}))).toBe('Every area the same')
  })

  it('starts the day after the running one was planned to end', () => {
    expect(dayAfter({ starts_on: '2026-10-01', days: 90 } as Season)).toBe('2026-12-30')
  })
})
