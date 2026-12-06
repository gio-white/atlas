import { useEffect, useState } from 'react'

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

/** Focus → Clock: the time, large, with the date underneath. Nothing else. */
export function ClockMode(_: FocusModeProps) {
  const face = clockFace(useMinute())
  return (
    <div className="flex flex-col items-center gap-4 text-center md:gap-6">
      <p className="flex items-start font-extralight leading-none tracking-tight text-ink tabular-nums">
        <time className="text-[clamp(5rem,24vw,17rem)]">{face.time}</time>
        {face.period !== null && (
          <span className="mt-[0.6em] ml-3 text-[clamp(1rem,3vw,2rem)] font-normal tracking-normal text-muted">
            {face.period}
          </span>
        )}
      </p>
      <p className="text-lg text-muted md:text-2xl">{face.date}</p>
    </div>
  )
}
