import { useEffect, useState } from 'react'

import { getHabitsDay, getTodayQuests, type ScheduledBlock } from '@/lib/api'
import { todayIso } from '@/lib/utils'

/** What waits for you today, whichever day the page shows. */
export type Waiting = {
  /** Sessions that ended without an answer. */
  answers: number
  /** Habits still open. */
  habits: number
  sessions: ScheduledBlock[]
}

const NOTHING: Waiting = { answers: 0, habits: 0, sessions: [] }

/** Read again each time the orb opens; until it answers the last figures stand, and a source that
 * fails keeps its own. */
export function useWaiting(open: boolean): Waiting {
  const [waiting, setWaiting] = useState(NOTHING)
  useEffect(() => {
    if (!open) return
    let gone = false
    const day = todayIso()
    const keep = (part: Partial<Waiting>) => {
      if (!gone) setWaiting((before) => ({ ...before, ...part }))
    }
    getTodayQuests(day)
      .then(({ unconfirmed, blocks }) => keep({ answers: unconfirmed.length, sessions: blocks }))
      .catch(() => {})
    getHabitsDay(day)
      .then(({ done, total }) => keep({ habits: Math.max(0, total - done) }))
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [open])
  return waiting
}
