import '@/components/phone/phone.css'
import type { PlanDay } from '@/lib/api'
import { formatDate, longDateLabel, parseIsoDate } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'

/** A bar is full at the week's longest day, or at this many minutes on a light week. */
const LEAST_FULL = 120

function words(day: string, total: PlanDay | undefined): string {
  if (total === undefined || total.planned_minutes === 0)
    return `${longDateLabel(day)}, nothing planned`
  const planned = formatMinutes(total.planned_minutes)
  return total.done_minutes > 0
    ? `${longDateLabel(day)}, ${formatMinutes(total.done_minutes)} of ${planned} done`
    : `${longDateLabel(day)}, ${planned} planned`
}

/** A week as seven days to press: a bar for how much each holds, filled as far as it is done. */
export function WeekStrip({
  days,
  totals,
  today,
  shown,
  onShow,
}: {
  days: string[]
  /** Planned and done minutes a day, from the API. */
  totals: PlanDay[]
  today: string
  shown: string
  onShow: (day: string) => void
}) {
  const most = Math.max(LEAST_FULL, ...totals.map((day) => day.planned_minutes))
  return (
    <fieldset aria-label="Days of the week" className="week-strip [--tap:0px]">
      {days.map((day) => {
        const total = totals.find((one) => one.date === day)
        const planned = total?.planned_minutes ?? 0
        const date = parseIsoDate(day)
        return (
          <button
            key={day}
            type="button"
            data-pick-day={day}
            aria-pressed={day === shown}
            data-today={day === today || undefined}
            aria-label={words(day, total)}
            onClick={() => onShow(day)}
          >
            <span className="week-bar" aria-hidden>
              <i style={{ height: `${(planned / most) * 100}%` }}>
                {planned > 0 && (
                  <b style={{ height: `${((total?.done_minutes ?? 0) / planned) * 100}%` }} />
                )}
              </i>
            </span>
            <span aria-hidden>{formatDate(date, { weekday: 'narrow' })}</span>
            <strong aria-hidden>{date.getDate()}</strong>
          </button>
        )
      })}
    </fieldset>
  )
}
