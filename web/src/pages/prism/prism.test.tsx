// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  Area,
  AreaFocus,
  AreaScore,
  AreaSuggestion,
  HealthView,
  PrismView,
  Season,
} from '@/lib/api'
import { todayIso } from '@/lib/utils'
import { forgetViews } from '@/lib/viewCache'
import { onPhone } from '@/test/phone'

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
  left_out: false,
}

let seasons: Season[]
let suggestions: AreaSuggestion[]
let importance: number
let health: HealthView | null
let areas: Area[]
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
  if (path === '/areas') return areas
  if (path.startsWith('/health/view')) return health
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
  health = null
  areas = prism.areas.map(({ slug, name }, position) => ({
    slug,
    name,
    position,
    archived_at: null,
    sub_areas: [],
  }))
  sent = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method !== 'GET') {
        const body = init?.body === undefined ? null : JSON.parse(String(init.body))
        sent.push({ method, path, body })
        if (path === '/area-links') suggestions = []
        if (method === 'PATCH') importance = body.importance ?? importance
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
  it('shows the index, the season, and energy, and says when Health could not load', async () => {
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
    expect(season.getByText('days left')).toHaveTextContent('2 days left')
    expect(season.getByRole('link', { name: 'Winter Arc' })).toHaveAttribute(
      'href',
      '/prism/season?on=2026-12-20',
    )
    expect(season.getByText('Glow Up starts on 30 Dec')).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Energy' })).getByText('High'),
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Health' })).getByText(/Couldn’t load/),
    ).toBeInTheDocument()
  })

  it('has your heart and your steps, and says when nothing has arrived', async () => {
    const figure = (kind: 'resting_heart_rate' | 'steps', value: number) => ({
      kind,
      values: [null, value],
      average: value,
      usual: null,
      change: null,
    })
    health = {
      as_of: '2026-12-20',
      days: ['2026-12-19', '2026-12-20'],
      nights: [null, null],
      average_asleep: null,
      usual_asleep: null,
      figures: [figure('steps', 8411), figure('resting_heart_rate', 52)],
    }
    open('/prism')
    const card = within(await screen.findByRole('region', { name: 'Health' }))
    expect(card.getByText('Resting heart rate')).toHaveTextContent('Resting heart rate 52 bpm')
    expect(card.getByText('Steps')).toHaveTextContent('Steps 8,411')

    cleanup()
    forgetViews()
    health = { ...health, figures: [] }
    open('/prism')
    expect(await screen.findByText(/Nothing has arrived yet/)).toBeInTheDocument()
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
    const nothing = { goal: null, reading: null, area: null, left_out: false }
    const chess = { ...nothing, habit: 'chess', name: 'Chess' }
    const nap = { ...chess, habit: 'nap', name: 'Nap' }
    const plan = { ...chess, habit: 'plan', name: 'Plan the day' }
    suggestions = [chess, nap, plan, steps, { ...chess, habit: 'old', left_out: true }]
    open('/prism')
    fireEvent.click(await screen.findByRole('button', { name: 'Choose where' }))
    fireEvent.change(screen.getByLabelText('Area for Chess'), { target: { value: 'fun' } })
    fireEvent.change(screen.getByLabelText('Area for Plan the day'), {
      target: { value: 'does not count' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 of 4' }))
    await waitFor(() => expect(sent).toHaveLength(3))
    expect(sent.map(({ body }) => body)).toMatchObject([
      { area: 'fun', habit: 'chess' },
      { habit: 'plan', goal: null, reading: null },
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
    // The points the gold shows, not all its extra effort.
    expect(screen.getByText('14 points past 100, from extra effort.')).toBeInTheDocument()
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

describe('Setting up what counts', () => {
  const last = () => sent.at(-1)

  it('adds, renames, and moves areas, and keeps the last three', async () => {
    open('/prism/balance')
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const window = within(await screen.findByRole('dialog', { name: 'Your areas' }))
    fireEvent.click(await window.findByRole('button', { name: 'Move Fun up' }))
    await waitFor(() =>
      expect(last()).toEqual({ method: 'PATCH', path: '/areas/fun', body: { position: 1 } }),
    )
    fireEvent.click(window.getByRole('button', { name: 'Fun' }))
    expect(window.getByRole('button', { name: 'Archive' })).toBeDisabled()
    const name = window.getByLabelText('Name')
    fireEvent.change(name, { target: { value: 'Play' } })
    fireEvent.blur(name)
    await waitFor(() => expect(last()?.body).toEqual({ name: 'Play' }))
    fireEvent.change(window.getByLabelText('New area'), { target: { value: 'Learning' } })
    await waitFor(() => expect(window.getAllByRole('button', { name: 'Add' })[1]).toBeEnabled())
    fireEvent.click(window.getAllByRole('button', { name: 'Add' })[1])
    await waitFor(() =>
      expect(last()).toEqual({ method: 'POST', path: '/areas', body: { name: 'Learning' } }),
    )
  })

  it('brings an archived area back', async () => {
    areas.push({
      slug: 'garden',
      name: 'Garden',
      position: 3,
      archived_at: '2026-12-01T10:00:00Z',
      sub_areas: [],
    })
    open('/prism/balance')
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Bring back' }))
    await waitFor(() =>
      expect(last()).toMatchObject({ path: '/areas/garden', body: { archived: false } }),
    )
  })

  it('counts something that already counts elsewhere in the open area too', async () => {
    suggestions = [steps]
    open('/prism/balance?area=health')
    fireEvent.click(await screen.findByRole('button', { name: 'Count something in Health' }))
    expect(await screen.findByText('Counts nowhere yet')).toBeInTheDocument()
    expect(screen.getByText('Counts in Fun')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Count Play the guitar in Health' }))
    await waitFor(() =>
      expect(last()).toMatchObject({
        method: 'POST',
        path: '/area-links',
        body: { area: 'health', habit: 'guitar' },
      }),
    )
  })

  it('sets what a thing is asked for, and where else it counts', async () => {
    open('/prism/balance')
    fireEvent.click(await screen.findByRole('button', { name: /^Play the guitar/ }))
    const window = within(screen.getByRole('dialog', { name: 'Play the guitar' }))
    fireEvent.click(window.getByRole('button', { name: 'My own' }))
    fireEvent.click(window.getByRole('button', { name: 'More' }))
    expect(window.getByText('2 times')).toBeInTheDocument()
    fireEvent.change(window.getByLabelText('How often'), { target: { value: '90' } })
    fireEvent.click(window.getByRole('button', { name: 'Health' }))
    fireEvent.click(window.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent).toMatchObject([
      { path: '/area-links/9', body: { sub_area: null, target: 2, every_days: 90 } },
      { path: '/area-links', body: { area: 'health', habit: 'guitar' } },
    ])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('takes a thing out of an area', async () => {
    open('/prism/balance')
    fireEvent.click(await screen.findByRole('button', { name: /^Play the guitar/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop counting in Fun' }))
    await waitFor(() => expect(last()).toMatchObject({ method: 'DELETE', path: '/area-links/9' }))
  })
})

describe('Balance on a phone', () => {
  beforeEach(onPhone)

  it('says what you pressed under the figure, and leads to what counts in it', async () => {
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    open('/prism/balance')
    fireEvent.click(await screen.findByRole('button', { name: 'Health, 89' }))
    const line = screen.getByRole('button', { name: /What counts/ })
    expect(line).toHaveTextContent('Health 89')
    expect(line).toHaveTextContent(/of your balance/)
    fireEvent.click(line)
    expect(scrolled.mock.contexts[0]).toBe(screen.getByRole('region', { name: 'Health' }))
  })
})

describe('Season', () => {
  it('has the running one only in the card above, with its description', async () => {
    seasons = [queued, running]
    open('/prism/season')
    const card = within(await screen.findByRole('region', { name: 'Winter Arc' }))
    expect(card.getByText('days left')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Winter Arc/ })).toBeNull()
    expect(screen.getByRole('button', { name: /^Soft Life/ })).toBeInTheDocument()
    cleanup()

    seasons = []
    forgetViews()
    open('/prism/season')
    expect(await screen.findByRole('button', { name: /^Winter Arc/ })).toBeInTheDocument()
  })

  it('changes the running season, and moves the one right behind it along', async () => {
    seasons = [queued, running]
    open('/prism/season')
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }))
    const window = within(screen.getByRole('dialog', { name: 'Change Winter Arc' }))
    fireEvent.click(window.getAllByRole('button', { name: 'More' })[0])
    expect(window.getByText('Glow Up then starts on 4 Jan.')).toBeInTheDocument()
    fireEvent.click(window.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent).toMatchObject([
      { path: '/seasons/4', body: { days: 95, focus: { fitness: 5, health: 3, fun: 2 } } },
      { path: '/seasons/5', body: { starts_on: '2027-01-04' } },
    ])
  })

  it('ends the running season yesterday, and removes one in its first week', async () => {
    open('/prism/season')
    fireEvent.click(await screen.findByRole('button', { name: 'End it' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'End it' }))
    await waitFor(() =>
      expect(sent).toEqual([{ method: 'PATCH', path: '/seasons/4', body: { days: 87 } }]),
    )
    cleanup()
    forgetViews()
    sent = []
    seasons = [{ ...running, day: 3, days_left: 87 }]
    open('/prism/season')
    fireEvent.click(await screen.findByRole('button', { name: 'End it' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'End it' }))
    await waitFor(() => expect(sent).toMatchObject([{ method: 'DELETE', path: '/seasons/4' }]))
  })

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
