import { useEffect, useState } from 'react'

import { getHabitsDay, getTodayQuests, type ScheduledBlock } from '@/lib/api'
import { notifyInboxChanged } from '@/lib/quests'
import { todayIso } from '@/lib/utils'

/** What waits for you today, whichever day the page shows. */
export type Waiting = {
  /** Habits still open. */
  habits: number
  sessions: ScheduledBlock[]
}

const NOTHING: Waiting = { habits: 0, sessions: [] }

/** Read again each time the orb opens; until it answers the last figures stand, and a source that
 * fails keeps its own. */
export function useWaiting(open: boolean): Waiting {
  const [waiting, setWaiting] = useState(NOTHING)
  useEffect(() => {
    if (!open) return
    // A session may have ended since the page opened.
    notifyInboxChanged()
    let gone = false
    const day = todayIso()
    const keep = (part: Partial<Waiting>) => {
      if (!gone) setWaiting((before) => ({ ...before, ...part }))
    }
    getTodayQuests(day)
      .then(({ blocks }) => keep({ sessions: blocks }))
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
