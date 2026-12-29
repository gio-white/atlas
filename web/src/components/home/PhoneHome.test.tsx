// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SessionActions } from '@/components/quests/time/useSessionActions'
import type { HomeData } from '@/pages/HomePage'

import { PhoneHome } from './PhoneHome'

afterEach(cleanup)

const past = (id: number, title: string, day: string) => ({
  task: { id, title, path: [] },
  block: {
    id,
    start_at: `${day}T09:00:00Z`,
    end_at: `${day}T10:00:00Z`,
    status: 'scheduled',
    unconfirmed: true,
    minutes: 60,
  },
})

describe('Home on a phone', () => {
  it('asks about the oldest session without an answer, and says how many more wait', () => {
    const onMissed = vi.fn()
    const older = past(1, 'Write the parser', '2026-11-10')
    const data = {
      today: { blocks: [], unconfirmed: [past(2, 'Book flights', '2026-11-11'), older] },
    } as unknown as Partial<HomeData>
    render(
      <MemoryRouter>
        <PhoneHome
          data={data}
          error={null}
          asOf="2026-11-12"
          search=""
          actions={{ busy: false, onMissed } as unknown as SessionActions}
          onPlan={() => undefined}
          onHabitsChanged={async () => undefined}
          onQuestsChanged={async () => undefined}
        />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Write the parser' })).toBeVisible()
    expect(screen.getByText('1 more')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'No, it didn’t happen: Write the parser' }))
    expect(onMissed).toHaveBeenCalledWith(older)
  })
})
