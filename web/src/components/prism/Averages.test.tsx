// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { EnergyView } from '@/lib/api'
import { addDays } from '@/lib/timeBlocks'

const loadHome = vi.hoisted(() => vi.fn())
vi.mock('@/pages/HomePage', () => ({ loadHome }))

import { Averages, sevenDayMean } from './Averages'

afterEach(cleanup)

const AS_OF = '2026-11-14'
const days = Array.from({ length: 14 }, (_, index) => addDays(AS_OF, index - 13))
const energy = {
  as_of: AS_OF,
  level: 70,
  trend: days.map((day) => ({ day, level: 70 })),
} as EnergyView

describe('Averages', () => {
  it('means seven days by date, leaving out those without a figure', () => {
    const readings = [
      { day: '2026-11-07', value: 900 },
      { day: '2026-11-08', value: 100 },
      { day: '2026-11-10', value: null },
      { day: AS_OF, value: 200 },
    ]
    expect(sevenDayMean(readings, AS_OF)).toBe(150)
    expect(sevenDayMean([], AS_OF)).toBeNull()
  })

  it('sets the last seven days against the seven before', async () => {
    loadHome.mockResolvedValue({
      sleep: {
        range_start: days[0],
        range_end: AS_OF,
        days: days.map((date, index) => ({
          date,
          night: { asleep_minutes: index < 7 ? 420 : 432 },
        })),
      },
      screenDays: days.slice(7).map((date) => ({ date, total: 60 })),
    })
    render(
      <MemoryRouter>
        <Averages energy={energy} asOf={AS_OF} search="" />
      </MemoryRouter>,
    )
    expect(
      await screen.findByRole('button', { name: 'Sleep: 7h 12m, ↑ 12m. Details' }),
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Screen time: 1h, no earlier week. Details' }),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Energy: 70, as before. Details' })).toBeVisible()
  })
})
