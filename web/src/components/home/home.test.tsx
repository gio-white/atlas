// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  MainQuests,
  QuestGoal,
  ScreenBudgetStatus,
  ScreenDashboard,
  SleepNight,
  SleepView,
} from '@/lib/api'

const api = vi.hoisted(() => ({ updateQuestTask: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import type { HabitsToday } from './HabitsTodayBlock'
import {
  activeGoals,
  DEFAULT_SLEEP_GOAL,
  dailyTotalCap,
  deltaLabel,
  lastSevenDays,
  QuestsCard,
  ScreenCard,
  SleepCard,
  screenLimit,
  sleepGoal,
  topAppLabel,
} from './StatusBlocks'

function renderBlock(node: ReactNode) {
  return render(<MemoryRouter>{node}</MemoryRouter>)
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

// Thursday 12 Nov 2026; its week runs Monday 9 to Sunday 15.
const AS_OF = '2026-11-12'

describe('deltaLabel and lastSevenDays', () => {
  it('writes a change in minutes without judging it', () => {
    expect(deltaLabel(32)).toBe('↑ 32m')
    expect(deltaLabel(-42)).toBe('↓ 42m')
    expect(deltaLabel(-90)).toBe('↓ 1h 30m')
    expect(deltaLabel(0.2)).toBe('Same')
    expect(deltaLabel(null)).toBeNull()
  })

  it('spans the seven days ending on the As of day', () => {
    expect(lastSevenDays(AS_OF)).toEqual([
      '2026-11-06',
      '2026-11-07',
      '2026-11-08',
      '2026-11-09',
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
    ])
  })
})

function night(date: string, asleep: number): SleepNight {
  return { date, asleep_minutes: asleep } as SleepNight
}

describe('Sleep', () => {
  it('shows last night, the change from the night before, and a bar for each day so far', () => {
    const sleep = {
      night: night(AS_OF, 465),
      days: [
        { date: '2026-11-09', night: night('2026-11-09', 420) },
        { date: '2026-11-10', night: null },
        { date: '2026-11-11', night: night('2026-11-11', 433) },
        { date: AS_OF, night: night(AS_OF, 465) },
      ],
    } as SleepView
    renderBlock(<SleepCard sleep={sleep} asOf={AS_OF} search="on=2026-11-12" />)

    const block = screen.getByRole('region', { name: 'Sleep' })
    expect(within(block).getByText('7h 45m')).toBeInTheDocument()
    expect(within(block).getByText('↑ 32m')).toBeInTheDocument()
    expect(within(block).getByText('Thu: 7h 45m')).toBeInTheDocument()
    expect(within(block).getByText('Tue: no data')).toBeInTheDocument()
    expect(within(block).getByText('Sun: no data')).toBeInTheDocument()
    expect(within(block).getAllByRole('listitem')).toHaveLength(7)
    expect(within(block).getByRole('link', { name: 'Sleep' })).toHaveAttribute(
      'href',
      '/stats/sleep?on=2026-11-12',
    )
  })

  it('switches to Week: this week’s average night, the change from last week, five weeks', () => {
    localStorage.clear()
    const sleep = {
      night: night(AS_OF, 465),
      days: [
        // Last week (2–8 Nov): two nights logged, 6h average.
        { date: '2026-11-03', night: night('2026-11-03', 330) },
        { date: '2026-11-05', night: night('2026-11-05', 390) },
        { date: '2026-11-06', night: null },
        // This week so far: 7h and 8h, a missing night in between.
        { date: '2026-11-09', night: night('2026-11-09', 420) },
        { date: '2026-11-10', night: null },
        { date: '2026-11-11', night: night('2026-11-11', 480) },
      ],
    } as SleepView
    renderBlock(<SleepCard sleep={sleep} asOf={AS_OF} search="" />)
    const block = screen.getByRole('region', { name: 'Sleep' })
    fireEvent.click(within(block).getByRole('tab', { name: 'Week' }))

    expect(within(block).getByText('7h 30m')).toBeInTheDocument()
    expect(within(block).getByText('Average of 2 nights this week')).toBeInTheDocument()
    expect(within(block).getByText('↑ 1h 30m')).toBeInTheDocument()
    expect(within(block).getByText('vs. last week')).toBeInTheDocument()
    expect(within(block).getAllByRole('listitem')).toHaveLength(5)
    expect(within(block).getByText('9–15 Nov: 7h 30m average')).toBeInTheDocument()
    expect(within(block).getByText('2–8 Nov: 6h average')).toBeInTheDocument()
    expect(within(block).getByText('12–18 Oct: no data')).toBeInTheDocument()
    expect(localStorage.getItem('atlas.home.view.sleep')).toBe('week')
    localStorage.clear()
  })

  it('has its own empty state, and says so when it could not load', () => {
    const { rerender } = renderBlock(
      <SleepCard
        sleep={{ night: null, days: [] } as unknown as SleepView}
        asOf={AS_OF}
        search=""
      />,
    )
    expect(screen.getByText('No sleep data for last night.')).toBeInTheDocument()
    rerender(
      <MemoryRouter>
        <SleepCard sleep={null} asOf={AS_OF} search="" />
      </MemoryRouter>,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Couldn’t load this right now.')
  })
})

function cap(extra: Partial<ScreenBudgetStatus>): ScreenBudgetStatus {
  return {
    slug: 'cap',
    name: 'Cap',
    target_kind: 'total',
    target_slug: 'all',
    period: 'day',
    target_value: 180,
    comparator: 'at_most',
    current_value: 125,
    satisfied: true,
    scheduled: true,
    current_streak: 0,
    longest_streak: 0,
    adherence: null,
    as_of: '2026-11-12',
    ...extra,
  }
}

describe('Screen time', () => {
  const week: ScreenDashboard['daily'] = [
    { date: '2026-11-09', useful: 30, neutral: 60, waste: 40, total: 130 },
    { date: AS_OF, useful: 20, neutral: 70, waste: 35, total: 125 },
  ]

  it('names the cap only when a daily cap on all screen time is active', () => {
    const base = { total: 125, budgets: [] } as unknown as ScreenDashboard
    expect(dailyTotalCap({ ...base, budgets: [cap({})] })).toBe(180)
    expect(dailyTotalCap({ ...base, budgets: [cap({ target_kind: 'judgment' })] })).toBeNull()
    expect(dailyTotalCap({ ...base, budgets: [cap({ period: 'week' })] })).toBeNull()
    expect(dailyTotalCap({ ...base, budgets: [cap({ scheduled: false })] })).toBeNull()
  })

  it('reads "2h 5m of 3h daily cap", and the change from yesterday without a cap', () => {
    const today = {
      total: 125,
      delta_minutes: -42,
      budgets: [cap({})],
    } as unknown as ScreenDashboard
    const { rerender } = renderBlock(
      <ScreenCard today={today} days={week} asOf={AS_OF} search="" />,
    )
    const block = screen.getByRole('region', { name: 'Screen time' })
    expect(block).toHaveTextContent('2h 5mTodayof 3hdaily cap')

    rerender(
      <MemoryRouter>
        <ScreenCard today={{ ...today, budgets: [] }} days={week} asOf={AS_OF} search="" />
      </MemoryRouter>,
    )
    expect(screen.queryByText(/cap/)).not.toBeInTheDocument()
    expect(screen.getByText('↓ 42m')).toBeInTheDocument()
    expect(screen.getByText('vs. yesterday')).toBeInTheDocument()
  })

  it('turns the total red over the cap, and splits the week into Good, Neutral, and Bad', () => {
    const today = { total: 200, delta_minutes: 0, budgets: [cap({})] } as unknown as ScreenDashboard
    renderBlock(<ScreenCard today={today} days={week} asOf={AS_OF} search="" />)
    expect(screen.getByText('3h 20m')).toHaveClass('text-bad')
    expect(screen.getByText('Mon: 2h 10m')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Legend' })).toHaveTextContent('GoodNeutralBad')
  })

  it('switches to Week: this week’s average day, split the same way, vs. last week', () => {
    localStorage.clear()
    localStorage.setItem('atlas.home.view.screen', 'week')
    const today = {
      total: 125,
      delta_minutes: -42,
      budgets: [cap({})],
    } as unknown as ScreenDashboard
    const days: ScreenDashboard['daily'] = [
      { date: '2026-11-04', useful: 60, neutral: 60, waste: 60, total: 180 },
      week[0],
      { date: '2026-11-10', useful: 0, neutral: 0, waste: 0, total: 0 },
      week[1],
    ]
    renderBlock(<ScreenCard today={today} days={days} asOf={AS_OF} search="" />)
    const block = screen.getByRole('region', { name: 'Screen time' })
    expect(within(block).getByRole('tab', { name: 'Week' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    // (130 + 125) / 2 days with screen time; the cap is a daily one, so Week doesn't show it.
    expect(within(block).getByText('2h 8m')).toBeInTheDocument()
    expect(within(block).getByText('Average of 2 days this week')).toBeInTheDocument()
    expect(within(block).getByText('↓ 52m')).toBeInTheDocument()
    // The Day view stays laid out (so the card keeps its size) but hidden.
    expect(within(block).getByText(/cap/).closest('[data-view]')).toHaveAttribute(
      'aria-hidden',
      'true',
    )
    expect(within(block).getByText('2–8 Nov: 3h average')).toBeInTheDocument()
    localStorage.clear()
  })

  it('has its own empty state and a way into Stats', () => {
    renderBlock(
      <ScreenCard
        today={{ total: null, budgets: [] } as unknown as ScreenDashboard}
        days={null}
        asOf={AS_OF}
        search=""
      />,
    )
    expect(screen.getByText('No screen time data yet today.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Screen time' })).toHaveAttribute(
      'href',
      '/stats/screen-time',
    )
  })
})

function goal(id: number, extra: Partial<QuestGoal> = {}): QuestGoal {
  return {
    id,
    title: `Goal ${id}`,
    status: 'active',
    archived_at: null,
    progress: 0.4,
    next_action: null,
    milestone_count: 3,
    ...extra,
  } as QuestGoal
}

describe('Quests', () => {
  it('lists active goals in Main quests order, at most four, and counts them all', () => {
    const quests: MainQuests = {
      ambitions: [
        {
          ambition: {} as MainQuests['ambitions'][number]['ambition'],
          goals: [goal(1), goal(2, { status: 'completed' }), goal(3)],
          tasks: [],
        },
      ],
      independent_goals: [goal(4), goal(5), goal(6), goal(7)],
    }
    expect(activeGoals(quests).map((item) => item.id)).toEqual([1, 3, 4, 5])
    renderBlock(<QuestsCard quests={quests} search="" />)
    expect(screen.getByText('6 active')).toBeInTheDocument()
    expect(screen.getAllByRole('progressbar')).toHaveLength(4)
  })

  it('shows each goal’s progress and next action, and links to its quest map', () => {
    const quests: MainQuests = {
      ambitions: [],
      independent_goals: [
        goal(4, {
          title: 'Move to Copenhagen',
          progress: 0.65,
          next_action: { title: 'Book a viewing trip' } as QuestGoal['next_action'],
        }),
        goal(5, { title: 'Learn Danish', progress: null }),
      ],
    }
    renderBlock(<QuestsCard quests={quests} search="on=2026-11-12" />)

    expect(screen.getByRole('link', { name: /Move to Copenhagen/ })).toHaveAttribute(
      'href',
      '/quests/goals/4?on=2026-11-12',
    )
    expect(screen.getByText('Book a viewing trip')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Done: Book a viewing trip' })).toBeInTheDocument()
    expect(screen.getByText('65%')).toBeInTheDocument()
    expect(screen.getByText('3 milestones')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Quests' })).toHaveAttribute(
      'href',
      '/quests?on=2026-11-12',
    )
  })

  it('offers to add a goal when there are none', () => {
    renderBlock(<QuestsCard quests={{ ambitions: [], independent_goals: [] }} search="" />)
    expect(screen.getByText('No goals yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add a goal' })).toHaveAttribute('href', '/quests')
  })
})

describe('Goal and limit lines', () => {
  const habitsWith = (rules: object[]): HabitsToday =>
    ({
      view: { rows: rules.map((rule) => ({ habit: { rule } })) },
      freezes: [],
      hasHabits: true,
    }) as unknown as HabitsToday

  it('takes the sleep goal from a "time asleep, at least" habit, else 7h', () => {
    expect(sleepGoal(null)).toBe(DEFAULT_SLEEP_GOAL)
    expect(
      sleepGoal(habitsWith([{ source: 'time_asleep', threshold: 'at_least', value: 480 }])),
    ).toBe(480)
    expect(
      sleepGoal(habitsWith([{ source: 'time_asleep', threshold: 'at_most', value: 600 }])),
    ).toBe(DEFAULT_SLEEP_GOAL)
  })

  it('takes the screen limit from a daily cap, else a "screen time, at most" habit', () => {
    const habits = habitsWith([{ source: 'screen_total', threshold: 'at_most', value: 180 }])
    expect(screenLimit(null, null)).toBeNull()
    expect(screenLimit(null, habits)).toBe(180)
    const capped = {
      budgets: [{ target_kind: 'total', period: 'day', scheduled: true, target_value: 120 }],
    } as unknown as ScreenDashboard
    expect(screenLimit(capped, habits)).toBe(120)
  })

  it('names the app used most today', () => {
    const screen = {
      apps: [
        { name: 'Mail', minutes: 12 },
        { name: 'Instagram', minutes: 48 },
      ],
    } as unknown as ScreenDashboard
    expect(topAppLabel(screen)).toBe('Instagram 48m')
    expect(topAppLabel(null)).toBeNull()
  })

  it('draws the sleep goal across the bars and marks a missing night', () => {
    const sleep = {
      night: night(AS_OF, 380),
      days: [{ date: AS_OF, night: night(AS_OF, 380) }],
    } as SleepView
    renderBlock(<SleepCard sleep={sleep} goal={420} asOf={AS_OF} search="" />)
    // Day and Week views both draw it (one is hidden by the swap).
    expect(screen.getAllByTestId('bar-line')[0]).toHaveTextContent('7h goal')
    expect(screen.getByText('Sun: no data')).toBeInTheDocument()
  })
})

describe('Quests next step', () => {
  it('ticks the next step off from Home and reloads', async () => {
    api.updateQuestTask.mockResolvedValue({})
    const onChanged = vi.fn(async () => {})
    const quests: MainQuests = {
      ambitions: [],
      independent_goals: [
        goal(4, {
          next_action: { id: 9, title: 'Book a viewing trip' } as QuestGoal['next_action'],
        }),
      ],
    }
    renderBlock(<QuestsCard quests={quests} search="" onChanged={onChanged} />)
    fireEvent.click(screen.getByRole('button', { name: 'Done: Book a viewing trip' }))
    await waitFor(() =>
      expect(api.updateQuestTask).toHaveBeenCalledWith(9, { status: 'completed' }),
    )
    expect(onChanged).toHaveBeenCalled()
  })
})
