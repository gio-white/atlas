// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { HealthFigure, HealthView, SleepNight } from '@/lib/api'
import { shortDay } from '@/lib/dates'
import { todayIso } from '@/lib/utils'
import { forgetViews } from '@/lib/viewCache'

import { HealthPage } from './HealthPage'

const TODAY = todayIso()
const BEFORE = '2026-12-01'
const night = (asleep: number): SleepNight => ({
  date: TODAY,
  session_id: 1,
  started_at: '',
  ended_at: '',
  bed_offset: -30,
  wake_offset: 420,
  in_bed_minutes: 450,
  asleep_minutes: asleep,
  stages: { awake: 0, rem: 0, light: 0, deep: 0 },
  segments: [],
})
const figure = (kind: HealthFigure['kind'], values: (number | null)[]): HealthFigure => ({
  kind,
  values,
  average: 50,
  usual: { low: 50, high: 60 },
  change: null,
})
const empty: HealthView = {
  as_of: TODAY,
  days: [BEFORE, TODAY],
  nights: [null, null],
  average_asleep: null,
  usual_asleep: null,
  figures: [],
}

function open(view: HealthView) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(view), { status: 200 })),
  )
  render(
    <MemoryRouter initialEntries={['/prism/health']}>
      <Routes>
        <Route element={<Outlet context={{ asOf: TODAY }} />}>
          <Route path="/prism/health" element={<HealthPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  forgetViews()
  vi.unstubAllGlobals()
})

describe('HealthPage', () => {
  it('leads to Devices when nothing has arrived', async () => {
    open(empty)
    expect(await screen.findByText('Nothing has arrived yet')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Connect a device' })).toHaveAttribute(
      'href',
      '/settings/devices',
    )
  })

  it('shows only what a phone alone counts', async () => {
    open({ ...empty, figures: [figure('steps', [4000, 5200])] })
    expect(await screen.findByText('Steps from your phone')).toBeVisible()
    expect(screen.getByText('5,200')).toBeVisible()
    expect(screen.queryByText('Heart')).toBeNull()
    expect(screen.queryByText('Sleep')).toBeNull()
  })

  it('shows another day on the whole page, and comes back', async () => {
    open({
      ...empty,
      nights: [night(400), night(440)],
      figures: [figure('resting_heart_rate', [66, 55]), figure('breathing_rate', [51, 52])],
    })
    expect(await screen.findByText('Your night was as usual')).toBeVisible()
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Resting heart rate' }), {
      key: 'ArrowLeft',
    })
    expect(screen.getByText('Resting heart rate is above your usual')).toBeVisible()
    expect(screen.getByText('6h 40m', { selector: 'strong' })).toBeVisible()
    expect(screen.getAllByText(shortDay(BEFORE)).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Back to today' }))
    expect(screen.getByText('Your night was as usual')).toBeVisible()
  })

  it('opens a small reading with its days', async () => {
    open({ ...empty, nights: [null, night(440)], figures: [figure('breathing_rate', [51, 61])] })
    fireEvent.click(await screen.findByRole('button', { name: /Breathing.*Above usual/ }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('Breaths a minute while you sleep.')).toBeVisible()
    expect(dialog.getByRole('slider', { name: 'Breathing' })).toBeVisible()
  })

  it('says where your weight is going, and keeps the last one on a day without', async () => {
    const weight = { ...figure('weight', [73.7, null]), change: { by: -0.6, days: 28 } }
    open({ ...empty, nights: [null, night(440)], figures: [weight] })
    fireEvent.click(
      await screen.findByRole('button', { name: /Weight.*73\.7.*−0\.6 kg in 28 days/ }),
    )
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('73.7', { selector: 'strong' })).toHaveTextContent('73.7kg')
    expect(dialog.getByText(shortDay(BEFORE))).toBeVisible()
  })

  it('says a normal skin temperature in words', async () => {
    const skin = { ...figure('skin_temperature', [0.4, 0]), usual: { low: -0.2, high: 0.2 } }
    open({ ...empty, nights: [null, night(440)], figures: [skin] })
    expect(await screen.findByText('As normal')).toBeVisible()
  })
})
