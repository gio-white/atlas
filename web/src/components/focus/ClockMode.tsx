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

/** Focus → Clock: the time, large, with the date underneath. Nothing else. */
export function ClockMode(_: FocusModeProps) {
  const face = clockFace(useMinute())
  return (
    <div className="flex flex-col items-center gap-5 text-center md:gap-8">
      <ClockDigits
        as="time"
        value={face.time}
        suffix={face.period}
        className="text-ink text-[clamp(3.5rem,17vw,13rem)]"
      />
      <p className="text-lg text-muted md:text-2xl">{face.date}</p>
    </div>
  )
}
