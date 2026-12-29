import { BedDouble, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { Leaving } from '@/components/ui/leaving'

import type { EnergyView, ScreenDashboard, SleepView } from '@/lib/api'
import { formatMinutes } from '@/lib/format'
import { addDays } from '@/lib/timeBlocks'

import { EnergyLine } from './EnergyLine'
import {
  barScale,
  deltaLabel,
  SCREEN_SCALE_MINUTES,
  SLEEP_SCALE_MINUTES,
  screenDayBars,
  sleepByDay,
  sleepDayBars,
} from './StatusCharts'
import { ScreenDetails, SleepDetails } from './StatusDetails'
import { FAILED, MiniBars, StatusLine } from './StatusLine'

/**
 * Sleep, Screen time and Energy as low cards, one above the other, at the right of Home's first row
 * on a wide screen; narrower ones have the larger `SleepCard` and `ScreenCard`. Each shows the day
 * against your goal or limit with its last seven days, and opens the same detail window. Prism
 * has the first two here, and a card of its own for Energy.
 */
export function StatusStack({
  loading,
  sleep,
  goal,
  screen,
  days,
  limit,
  energy,
  asOf,
  search,
}: {
  loading: boolean
  /** Null while it loads or when it could not. */
  sleep: SleepView | null
  /** Minutes (`sleepGoal`). */
  goal: number
  screen: ScreenDashboard | null
  days: ScreenDashboard['daily'] | null
  /** Minutes a day (`screenLimit`), null without one. */
  limit: number | null
  /** Left out, the stack has no Energy. */
  energy?: EnergyView | null
  asOf: string
  search: string
}) {
  const [open, setOpen] = useState<'sleep' | 'screen' | null>(null)
  const close = () => setOpen(null)

  const night = sleep?.night ?? null
  const before = sleepByDay(sleep).get(addDays(asOf, -1)) ?? null
  const sleepBars = sleepDayBars(sleep, asOf, goal)
  const sinceNight =
    night === null || before === null
      ? null
      : deltaLabel(night.asleep_minutes - before.asleep_minutes)
  const sleepNote =
    sleep === null
      ? FAILED
      : night === null
        ? 'No data for last night'
        : `${sinceNight === null ? '' : `${sinceNight}, `}goal ${formatMinutes(goal)}`

  const total = screen?.total ?? null
  const screenBars = screenDayBars(days, asOf)
  const sinceDay = deltaLabel(screen?.delta_minutes ?? null)
  const screenNote =
    screen === null
      ? FAILED
      : total === null
        ? 'No data yet today'
        : limit !== null
          ? `of ${formatMinutes(limit)}`
          : sinceDay === null
            ? 'Today'
            : `${sinceDay} vs. yesterday`

  return (
    <div className="grid auto-rows-fr gap-3">
      <StatusLine
        id="sleep"
        title="Sleep"
        icon={BedDouble}
        tone="text-blue"
        to="/prism/sleep"
        search={search}
        value={night === null ? '—' : formatMinutes(night.asleep_minutes)}
        note={loading ? '' : sleepNote}
        bars={<MiniBars bars={sleepBars} scale={barScale(sleepBars, SLEEP_SCALE_MINUTES)} />}
        onOpen={() => setOpen('sleep')}
      />
      <StatusLine
        id="screen-time"
        title="Screen time"
        icon={Smartphone}
        tone="text-cyan"
        to="/prism/screen-time"
        search={search}
        value={total === null ? '—' : formatMinutes(total)}
        over={limit !== null && total !== null && total > limit}
        note={loading ? '' : screenNote}
        bars={<MiniBars bars={screenBars} scale={barScale(screenBars, SCREEN_SCALE_MINUTES)} />}
        onOpen={() => setOpen('screen')}
      />
      {energy !== undefined && (
        <EnergyLine loading={loading} energy={energy} asOf={asOf} search={search} />
      )}
      {/* Built only while open: they read more of the data than the cards do. */}
      <Leaving>
        {open === 'sleep' && (
          <SleepDetails
            open
            onOpenChange={close}
            sleep={sleep}
            goal={goal}
            asOf={asOf}
            search={search}
          />
        )}
      </Leaving>
      <Leaving>
        {open === 'screen' && (
          <ScreenDetails
            open
            onOpenChange={close}
            today={screen}
            days={days}
            limit={limit}
            asOf={asOf}
            search={search}
          />
        )}
      </Leaving>
    </div>
  )
}
