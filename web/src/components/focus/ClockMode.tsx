import { useEffect, useState } from 'react'

import { ClockDigits } from '@/components/clock/ClockDigits'
import { clockFace, type FocusModeProps, msUntilNextMinute } from '@/lib/focus'

/** The time now, turning over on each minute and caught up whenever the tab comes back. */
export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      const current = new Date()
      setNow(current)
      timer = setTimeout(tick, msUntilNextMinute(current))
    }
    timer = setTimeout(tick, msUntilNextMinute(new Date()))
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return
      clearTimeout(timer)
      tick()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  return now
}

/** The minute going by: a thin line that fills once a minute, then starts again. */
function MinuteLine({ now }: { now: Date }) {
  // Set once per minute, when the line starts over.
  const gone = now.getSeconds() * 1000 + now.getMilliseconds()
  return (
    <div className="focus-track h-1 w-[min(16rem,50vw)]" aria-hidden>
      <div
        key={now.getTime()}
        className="focus-fill focus-minute"
        style={{ animationDelay: `-${gone}ms` }}
      />
    </div>
  )
}

/** Focus → Clock: the time, very large, the minute going by, and the date. Nothing else. */
export function ClockMode(_: FocusModeProps) {
  const now = useMinute()
  const face = clockFace(now)
  return (
    <div className="focus-rise flex flex-col items-center gap-6 text-center md:gap-9 low:gap-4">
      <ClockDigits
        as="time"
        tone="glass"
        value={face.time}
        className="text-ink text-[clamp(3.5rem,min(22vw,40vh),16rem)]"
      />
      <MinuteLine now={now} />
      <p className="font-display text-xl font-medium text-ink/75">{face.date}</p>
    </div>
  )
}
