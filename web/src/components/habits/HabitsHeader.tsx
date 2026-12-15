import type { ReactNode } from 'react'

import { SegmentedNav } from '@/components/glass/SegmentedNav'
import { CHALLENGES_PATH } from '@/lib/challenges'

/**
 * The top of Habits: its title, a centred glass switch between your habits and Challenges (each
 * its own address, the As of day kept), and the page's action on the right.
 */
export function HabitsHeader({ search, action }: { search: string; action?: ReactNode }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-3 md:grid-cols-[1fr_auto_1fr]">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">Habits</h1>
      <SegmentedNav
        label="Habits"
        search={search}
        className="col-span-2 justify-self-center md:col-span-1 md:col-start-2 md:row-start-1"
        segments={[
          { label: 'Habits', to: '/habits' },
          { label: 'Challenges', to: CHALLENGES_PATH },
        ]}
      />
      {action !== undefined && (
        <div className="col-start-2 row-start-1 justify-self-end md:col-start-3">{action}</div>
      )}
    </div>
  )
}
