import { useEffect, useState } from 'react'

import { useReturn } from '@/lib/useReturn'
import { todayIso } from '@/lib/utils'

function msUntilTomorrow(now: Date): number {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return tomorrow.getTime() - now.getTime()
}

/** Today's local date, turning over at midnight and caught up whenever the tab comes back (a
 * sleeping computer runs no timers). */
export function useToday(): string {
  const [today, setToday] = useState(todayIso)
  useReturn(() => setToday(todayIso()))
  useEffect(() => {
    void today
    // A moment late, never early: a timer can fire just before the day turns.
    const timer = setTimeout(() => setToday(todayIso()), msUntilTomorrow(new Date()) + 50)
    return () => clearTimeout(timer)
  }, [today])
  return today
}
