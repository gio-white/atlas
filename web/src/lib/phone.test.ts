import { describe, expect, it } from 'vitest'

import { arrivedRows, countsLabel, deliveryAddress, isOnlyLocal } from './phone'

describe('phone', () => {
  it('names what is new and leaves out the zeros', () => {
    expect(countsLabel({ nights: 1, figures: 1200, workouts: 0, screen_days: 2 })).toBe(
      '1 night, 1,200 daily figures, 2 days of screen time',
    )
    expect(countsLabel({ nights: 0 })).toBeNull()
  })

  it('lists only the data that has arrived', () => {
    expect(
      arrivedRows({
        keys: [],
        last_delivery: null,
        nights: 3,
        screen_days: 0,
        workouts: 1,
        figures: [
          { kind: 'steps', unit: 'count', days: 2, latest_day: '2026-12-22', latest_value: 8123 },
        ],
        other_nights: 0,
        other_screen_sessions: 0,
      }),
    ).toEqual([
      { label: 'Sleep', value: '3 nights' },
      { label: 'Steps', value: '2 days' },
      { label: 'Workouts', value: '1 workout' },
    ])
  })

  it('knows an address the phone cannot open', () => {
    expect(isOnlyLocal('localhost')).toBe(true)
    expect(isOnlyLocal('laptop.tail1234.ts.net')).toBe(false)
    expect(deliveryAddress('https://laptop.ts.net')).toBe('https://laptop.ts.net/phone/deliveries')
  })
})
