// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import type { ScreenDashboard, SleepNight, SleepView } from '@/lib/api'

import { ScreenCard, SleepCard } from './StatusBlocks'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const AS_OF = '2026-11-12'

function night(date: string, asleep: number): SleepNight {
  return {
    date,
    session_id: null,
    started_at: '',
    ended_at: '',
    bed_offset: -45,
    wake_offset: 420,
    in_bed_minutes: asleep + 20,
    asleep_minutes: asleep,
    stages: { deep: 90, light: 240, rem: 100, awake: 20 },
    segments: [{ stage: 'deep', start_offset: -45, end_offset: 45 }],
  }
}

describe('Sleep details', () => {
  const sleep: SleepView = {
    as_of: AS_OF,
    range_start: '2026-10-13',
    range_end: AS_OF,
    night: night(AS_OF, 465),
    days: [
      { date: '2026-11-10', night: night('2026-11-10', 380) },
      { date: '2026-11-11', night: night('2026-11-11', 433) },
      { date: AS_OF, night: night(AS_OF, 465) },
    ],
    goal: 420,
    nights_logged: 3,
    average_asleep: 426,
    average_bed_offset: -40,
    average_wake_offset: 425,
    average_stages: null,
    bed_spread: 20,
    wake_spread: 70,
    last_recorded_at: null,
  }

  it('opens from the card: last night in full, each bar’s value, and a link to Sleep', () => {
    render(
      <MemoryRouter>
        <SleepCard sleep={sleep} goal={420} asOf={AS_OF} search="on=2026-11-12" />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sleep details' }))

    const dialog = screen.getByRole('dialog', { name: 'Sleep' })
    expect(within(dialog).getByText('In bed')).toBeInTheDocument()
    expect(within(dialog).getByText('8h 5m')).toBeInTheDocument()
    expect(within(dialog).getByText('23:15')).toBeInTheDocument()
    expect(within(dialog).getByText('Goal met 2 of 3 nights')).toBeInTheDocument()
    expect(within(dialog).getByRole('img', { name: 'Sleep stages' })).toBeInTheDocument()
    expect(within(dialog).getByText('Steady', { exact: false })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Open Sleep' })).toHaveAttribute(
      'href',
      '/prism/sleep?on=2026-11-12',
    )
  })
})

describe('Screen time details', () => {
  const today = {
    total: 200,
    delta_minutes: 30,
    budgets: [],
    longest_day: { date: '2026-11-09', minutes: 240 },
    judgments: { useful: 50, neutral: 70, waste: 80, total: 200 },
    apps: [
      {
        slug: 'notes',
        name: 'Notes',
        category: 'work',
        category_name: 'Work',
        judgment: 'useful',
        minutes: 50,
        share: 0.25,
      },
      {
        slug: 'instagram',
        name: 'Instagram',
        category: 'social',
        category_name: 'Social',
        judgment: 'waste',
        minutes: 80,
        share: 0.4,
      },
    ],
    insights: [{ kind: 'late_use', summary: 'Most use after 22:00.', prescription: 'Wind down.' }],
  } as unknown as ScreenDashboard
  const days: ScreenDashboard['daily'] = [
    { date: '2026-11-09', useful: 60, neutral: 100, waste: 80, total: 240 },
    { date: AS_OF, useful: 50, neutral: 70, waste: 80, total: 200 },
  ]

  it('opens from the card: today against the limit, top apps, the tip, and a link', () => {
    render(
      <MemoryRouter>
        <ScreenCard today={today} days={days} limit={180} asOf={AS_OF} search="" />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Screen time details' }))

    const dialog = screen.getByRole('dialog', { name: 'Screen time' })
    expect(within(dialog).getByText('20m over')).toBeInTheDocument()
    expect(within(dialog).getByText('↑ 30m vs. yesterday')).toBeInTheDocument()
    const apps = within(dialog)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
    expect(apps.indexOf('Instagram Social1h 20m')).toBeLessThan(apps.indexOf('Notes Work50m'))
    expect(within(dialog).getByText('Most use after 22:00.')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Open Screen time' })).toHaveAttribute(
      'href',
      '/prism/screen-time',
    )
  })
})
