// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import type { ScreenDashboard, SleepNight, SleepView } from '@/lib/api'

import { StatusStack } from './StatusStack'

const AS_OF = '2026-11-12'
const night = (date: string, asleep: number) => ({ date, asleep_minutes: asleep }) as SleepNight
const sleep = {
  night: night(AS_OF, 465),
  days: [
    { date: '2026-11-11', night: night('2026-11-11', 433) },
    { date: AS_OF, night: night(AS_OF, 465) },
  ],
} as SleepView
const day = (total: number | null, delta_minutes: number | null = null) =>
  ({ total, delta_minutes, budgets: [], apps: [] }) as unknown as ScreenDashboard

function show(props: Partial<ComponentProps<typeof StatusStack>> = {}) {
  render(
    <MemoryRouter>
      <StatusStack
        loading={false}
        sleep={sleep}
        goal={420}
        screen={day(200, -42)}
        days={[]}
        limit={null}
        asOf={AS_OF}
        search="on=2026-11-12"
        {...props}
      />
    </MemoryRouter>,
  )
}
const card = (name: string) => within(screen.getByRole('region', { name }))

afterEach(cleanup)

describe('StatusStack', () => {
  it('shows last night against the goal, with seven bars and a way to its page', () => {
    show()
    expect(card('Sleep').getByText('7h 45m')).toBeInTheDocument()
    expect(card('Sleep').getByText('goal 7h, ↑ 32m vs. Wed')).toBeInTheDocument()
    expect(card('Sleep').getAllByRole('listitem')).toHaveLength(7)
    expect(card('Sleep').getByText('Thu: 7h 45m')).toBeInTheDocument()
    expect(card('Sleep').getByRole('link', { name: 'Sleep' })).toHaveAttribute(
      'href',
      '/prism/sleep?on=2026-11-12',
    )
  })

  it('compares screen time with yesterday, or with the limit, in red once over it', () => {
    show()
    expect(card('Screen time').getByText('↓ 42m vs. yesterday')).toBeInTheDocument()
    cleanup()
    show({ limit: 180 })
    expect(card('Screen time').getByText('of 3h')).toBeInTheDocument()
    expect(card('Screen time').getByText('3h 20m')).toHaveClass('text-bad')
  })

  it('opens the detail window from anywhere on the card', () => {
    show({ sleep: { night: null, days: [], range_start: AS_OF } as unknown as SleepView })
    fireEvent.click(card('Sleep').getByRole('button', { name: 'Sleep details' }))
    expect(screen.getByRole('dialog', { name: 'Sleep' })).toBeInTheDocument()
  })

  it('says what is missing, and which one could not load', () => {
    show({ sleep: null, screen: day(null) })
    expect(card('Sleep').getByText('Couldn’t load this right now.')).toBeInTheDocument()
    expect(card('Screen time').getByText('No data yet today')).toBeInTheDocument()
  })

  it('adds Energy when it is given, with its parts in a window', () => {
    show()
    expect(screen.queryByRole('region', { name: 'Energy' })).toBeNull()
    cleanup()
    show({
      energy: {
        as_of: AS_OF,
        level: 62.4,
        parts: [{ kind: 'last_night', score: 60, share: 1, value: 290, usual: 480 }],
        missing: ['bedtime'],
        trend: [{ day: AS_OF, level: 62.4 }],
      },
    })
    expect(card('Energy').getByText('62')).toBeInTheDocument()
    expect(card('Energy').getByText('Fair, after a short night')).toBeInTheDocument()
    expect(card('Energy').getByText('Thu: 62')).toBeInTheDocument()
    expect(card('Energy').getByText('Wed: no data')).toBeInTheDocument()
    fireEvent.click(card('Energy').getByRole('button', { name: 'Energy details' }))
    expect(screen.getByRole('dialog', { name: 'Energy 62' })).toHaveTextContent(
      'Not enough data yet for: bedtime.',
    )
  })
})
