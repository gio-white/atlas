import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'

import { Segmented } from '@/components/glass/Segmented'
import { Button } from '@/components/ui/button'
import type { Period } from '@/lib/api'
import { useAsOf } from '@/lib/asOf'
import { shiftPeriodDate } from '@/lib/dates'
import { PERIODS, parsePeriod, periodLabel } from '@/lib/period'
import { todayIso } from '@/lib/utils'

/** The period a stats page shows (`?period=`, `?on=`). */
export function usePeriod(): Period {
  const [params] = useSearchParams()
  return parsePeriod(params.get('period'))
}

/** The top of a stats page: which period it shows, the Day / Week / Month switch, and the
 * buttons to the period before and after. */
export function PeriodBar({ note }: { note?: string | null }) {
  const asOf = useAsOf()
  const [params, setParams] = useSearchParams()
  const period = parsePeriod(params.get('period'))

  function change(key: 'period' | 'on', value: string | null) {
    const next = new URLSearchParams(params)
    if (value === null) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  function shift(delta: number) {
    const day = shiftPeriodDate(asOf, period, delta)
    change('on', day === todayIso() ? null : day)
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="font-display text-xl font-semibold text-ink">{periodLabel(asOf, period)}</p>
        {note != null && <p className="text-xs text-muted">{note}</p>}
      </div>
      <div className="flex items-center gap-1">
        <Segmented
          label="Period"
          size="md"
          options={PERIODS}
          value={period}
          onChange={(next) => change('period', next === 'week' ? null : next)}
          className="mr-1"
        />
        <Button size="icon" variant="secondary" onClick={() => shift(-1)} aria-label="Previous">
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <Button size="icon" variant="secondary" onClick={() => shift(1)} aria-label="Next">
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  )
}
