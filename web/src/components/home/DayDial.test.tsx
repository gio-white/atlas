// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { QuestTask, ScheduledBlock, TimeBlock } from '@/lib/api'
import { DIAL, dialPoint } from '@/lib/dayDial'
import { sessionTimerLink } from '@/lib/focus'
import { localToUtc } from '@/lib/timeBlocks'

import { DayDial } from './DayDial'

const DAY = '2026-11-12'

function session(id: number, start: string, end: string, title: string): ScheduledBlock {
  const at = { start_at: localToUtc(DAY, start), end_at: localToUtc(DAY, end) }
  return {
    block: {
      id,
      ...at,
      minutes: (Date.parse(at.end_at) - Date.parse(at.start_at)) / 60_000,
      status: 'scheduled',
      unconfirmed: false,
    } as TimeBlock,
    task: { id, title, path: [] } as unknown as QuestTask,
  }
}

const SESSIONS = [
  session(1, '15:00', '16:00', 'Update my CV'),
  session(2, '19:00', '19:30', 'Go for a run'),
]

function renderDial(sessions: ScheduledBlock[] | null = SESSIONS, day = DAY) {
  return render(
    <MemoryRouter>
      <DayDial day={day} sessions={sessions} night={null} from="/" date={<span>Thu 12 Nov</span>} />
    </MemoryRouter>,
  )
}

const centre = () => document.querySelector('.dial [aria-live]') as HTMLElement

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 12, 13, 15))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('DayDial', () => {
  it('shows the time in the middle and starts the next session for its own length', () => {
    renderDial()
    expect(centre()).toHaveTextContent('13:15')
    expect(screen.getByText('Next, in 1h 45m')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start 1h' })).toHaveAttribute(
      'href',
      sessionTimerLink(1, 'Update my CV', 60),
    )
  })

  it('times a session under way for what is left of it', () => {
    vi.setSystemTime(new Date(2026, 10, 12, 15, 20))
    renderDial()
    expect(screen.getByText('Now, until 16:00')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start 40m' })).toBeInTheDocument()
  })

  it('puts a session in the middle from the list or the ring, and the time back after', () => {
    renderDial()
    const list = within(screen.getByRole('list', { name: 'Sessions' }))
    const row = list.getByRole('button', { name: /Update my CV/ })
    fireEvent.click(row)
    expect(centre()).toHaveTextContent('Update my CV15:00–16:00')
    fireEvent.click(row)
    expect(centre()).toHaveTextContent('13:15')

    const ring = document.querySelector('.dial-press') as HTMLElement
    vi.spyOn(ring, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, DIAL, DIAL))
    const [clientX, clientY] = dialPoint(115, 19.25)
    fireEvent.click(ring, { clientX, clientY })
    expect(centre()).toHaveTextContent('Go for a run')
    fireEvent.click(ring, { clientX: DIAL / 2, clientY: DIAL / 2 })
    expect(centre()).toHaveTextContent('13:15')
  })

  it('says so when nothing else is planned', () => {
    renderDial([])
    expect(screen.getByText('Nothing else planned')).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('has no Start and no time to go on another day', () => {
    renderDial(SESSIONS, '2026-11-13')
    expect(screen.queryByRole('link')).toBeNull()
    expect(document.querySelector('.dial-bead')).toBeNull()
  })
})
