// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AreaFocus, AreaScore, AreaSuggestion, PrismView, Season } from '@/lib/api'
import { todayIso } from '@/lib/utils'
import { forgetViews } from '@/lib/viewCache'

import { BalancePage } from './BalancePage'
import { PrismPage } from './PrismPage'
import { SeasonPage } from './SeasonPage'

const TODAY = todayIso()
const area = (slug: string, name: string, score: number | null): AreaScore => ({
  slug,
  name,
  focus: 3,
  share: 0.33,
  score,
  base: score,
  extra: 0,
  change: 2,
})
const focus: AreaFocus[] = [
  { area: 'fitness', name: 'Fitness', focus: 5, share: 0.5, main: true },
  { area: 'health', name: 'Health', focus: 3, share: 0.3, main: false },
  { area: 'fun', name: 'Fun', focus: 2, share: 0.2, main: false },
]
const running: Season = {
  id: 4,
  preset: 'winter-arc',
  name: 'Winter Arc',
  description: 'Train and build.',
  starts_on: '2026-10-01',
  ends_on: '2026-12-29',
  days: 90,
  state: 'running',
  day: 88,
  days_left: 2,
  focus,
}
const queued: Season = {
  ...running,
  id: 5,
  preset: 'glow-up',
  name: 'Glow Up',
  state: 'upcoming',
  starts_on: '2026-12-30',
}
const prism: PrismView = {
  as_of: TODAY,
  season: running,
  index: 97.7,
  change: 6.9,
  areas: [area('health', 'Health', 89), area('fitness', 'Fitness', 114), area('fun', 'Fun', 80)],
  lowest: 'fun',
  trend: [
    { day: '2026-12-26', index: 97, areas: { health: 88, fitness: 113, fun: 81 } },
    { day: TODAY, index: 97.7, areas: { health: 89, fitness: 114, fun: 80 } },
  ],
  energy: { as_of: TODAY, level: 88.5, parts: [], missing: [] },
  unlinked: 0,
}
const steps: AreaSuggestion = {
  habit: null,
  goal: null,
  reading: 'steps',
  name: null,
  area: 'fitness',
}

let seasons: Season[]
let suggestions: AreaSuggestion[]
let importance: number
let sent: { method: string; path: string; body: unknown }[]

function answer(path: string): unknown {
  if (path.startsWith('/views/prism/areas/')) {
    const slug = path.slice('/views/prism/areas/'.length).split('?')[0]
    return {
      as_of: TODAY,
      area: prism.areas.find((one) => one.slug === slug),
      archived: false,
      links:
        slug === 'fun'
          ? [
              {
                id: 9,
                area: 'fun',
                sub_area: null,
                habit: 'guitar',
                goal: null,
                reading: null,
                name: 'Play the guitar',
                importance,
                target: null,
                every_days: null,
                usual: null,
                share: 1,
                score: 80,
                fading: false,
              },
            ]
          : [],
      sub_areas: [],
      trend: [],
    }
  }
  if (path.startsWith('/views/prism/seasons')) return []
  if (path.startsWith('/views/prism')) return prism
  if (path.startsWith('/views/energy')) return { ...prism.energy, trend: [] }
  if (path.startsWith('/seasons')) return seasons
  if (path.startsWith('/area-links/suggestions')) return suggestions
  if (path.startsWith('/season-presets'))
    return [
      { key: 'winter-arc', name: 'Winter Arc', description: 'Train.', days: 90, focus },
      { key: 'soft-life', name: 'Soft Life', description: 'Rest.', days: 90, focus },
      {
        key: 'in-balance',
        name: 'In Balance',
        description: 'All of it.',
        days: 90,
        focus: prism.areas.map(({ slug, name }) => ({
          area: slug,
          name,
          focus: 3,
          share: 0.33,
          main: false,
        })),
      },
    ]
  return null
}

beforeEach(() => {
  forgetViews()
  seasons = [running]
  suggestions = []
  importance = 3
  sent = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method !== 'GET') {
        const body = init?.body === undefined ? null : JSON.parse(String(init.body))
        sent.push({ method, path, body })
        if (path === '/area-links') suggestions = []
        if (method === 'PATCH') importance = body.importance
        return new Response(method === 'DELETE' ? null : '{}', {
          status: method === 'DELETE' ? 204 : 200,
        })
      }
      const found = answer(path)
      return found === null
        ? new Response('{"detail":"no"}', { status: 404 })
        : new Response(JSON.stringify(found))
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route element={<Outlet context={{ asOf: TODAY }} />}>
          <Route path="/prism" element={<PrismPage />} />
          <Route path="/prism/balance" element={<BalancePage />} />
          <Route path="/prism/season" element={<SeasonPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('Prism', () => {
  it('shows the index, the season, and energy, and says when the Library could not load', async () => {
    seasons = [queued, running]
    open('/prism?on=2026-12-20')
    const balance = within(await screen.findByRole('region', { name: 'Balance' }))
    expect(balance.getByText('98')).toBeInTheDocument()
    expect(balance.getByText('+7 in 30 days')).toBeInTheDocument()
    expect(balance.getByText('Fun is your lowest')).toBeInTheDocument()
    expect(balance.getByRole('link', { name: 'Open Balance' })).toHaveAttribute(
      'href',
      '/prism/balance?on=2026-12-20',
    )
    const season = within(screen.getByRole('region', { name: 'Winter Arc' }))
    expect(season.getByText('Day 88 of 90')).toBeInTheDocument()
    expect(season.getByText('Glow Up starts on 30 Dec')).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Energy' })).getByText('High'),
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Library' })).getByText(/Couldn’t load/),
    ).toBeInTheDocument()
  })

  it('counts a single new thing in its suggested area with one press', async () => {
    suggestions = [steps]
    open('/prism')
    fireEvent.click(await screen.findByRole('button', { name: 'Count it in Fitness' }))
    await waitFor(() => expect(screen.queryByText(/Not counted/)).toBeNull())
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/area-links',
        body: { area: 'fitness', habit: null, goal: null, reading: 'steps' },
      },
    ])
  })

  it('asks where several things count, and leaves out those without an area', async () => {
    const chess = { habit: 'chess', goal: null, reading: null, name: 'Chess', area: null }
    const nap = { ...chess, habit: 'nap', name: 'Nap' }
    suggestions = [chess, nap, steps]
    open('/prism')
    fireEvent.click(await screen.findByRole('button', { name: 'Choose where' }))
    fireEvent.change(screen.getByLabelText('Area for Chess'), { target: { value: 'fun' } })
    fireEvent.click(screen.getByRole('button', { name: 'Count 2 of 3' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent.map(({ body }) => body)).toMatchObject([
      { area: 'fun', habit: 'chess' },
      { area: 'fitness', reading: 'steps' },
    ])
  })
})

describe('Balance', () => {
  it('opens on the lowest area, and on another one from the figure or the list', async () => {
    open('/prism/balance')
    expect(await screen.findByRole('region', { name: 'Fun' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Fitness, 114' }))
    expect(screen.getByRole('region', { name: 'Fitness' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/prism/balance?area=fitness')
    expect(screen.getByRole('button', { name: /^Fitness Main focus/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('changes how much something matters, at once and one press after another', async () => {
    open('/prism/balance')
    const more = await screen.findByRole('button', { name: 'More important' })
    fireEvent.click(more)
    fireEvent.click(more)
    expect(screen.getByText('5 of 5')).toBeInTheDocument()
    expect(more).toBeDisabled()
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent.map(({ body }) => body)).toEqual([{ importance: 4 }, { importance: 5 }])
    await waitFor(() => expect(screen.getByText('5 of 5')).toBeInTheDocument())
  })
})

describe('Season', () => {
  it('puts a preset behind the running season, in place of the one that was next', async () => {
    seasons = [queued, running]
    open('/prism/season')
    fireEvent.click(await screen.findByRole('button', { name: /^Soft Life/ }))
    expect(screen.getByText(/ends Winter Arc 3 days early\. Glow Up will no longer/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'After Winter Arc' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/prism'))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent).toMatchObject([
      { method: 'DELETE', path: '/seasons/5' },
      { method: 'POST', body: { preset: 'soft-life', starts_on: '2026-12-30', days: 90 } },
    ])
  })

  it('replaces a season that started today, since two can’t share a first day', async () => {
    seasons = [{ ...running, starts_on: TODAY, day: 1 }]
    open('/prism/season')
    fireEvent.click(await screen.findByRole('button', { name: /^Soft Life/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Start today' }))
    await waitFor(() => expect(sent.map((one) => one.method)).toEqual(['DELETE', 'POST']))
  })

  it('makes your own from its main areas, as you see it', async () => {
    seasons = []
    open('/prism/season')
    const use = await screen.findByRole('button', { name: 'Use this season' })
    expect(use).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Reset' } })
    fireEvent.click(screen.getByRole('button', { name: 'Fun' }))
    fireEvent.click(use)
    fireEvent.click(screen.getByRole('button', { name: 'Start today' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body).toEqual({
      name: 'Reset',
      description: 'Fun.',
      days: 90,
      focus: { health: 2, fitness: 2, fun: 5 },
    })
  })
})
