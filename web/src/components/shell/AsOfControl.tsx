import { CalendarDays } from 'lucide-react'

import { CalendarPreview } from '@/components/calendar/CalendarPreview'
import { Button } from '@/components/ui/button'
import type { OpenCalendar } from '@/lib/asOf'
import { dayLabel, longDateLabel, shortDay } from '@/lib/dates'
import { cn, todayIso } from '@/lib/utils'

/**
 * The date, which is also the "As of" control: pressing it opens a small calendar
 * (`CalendarPreview`) to pick another day or open the large one, and while a past or future date
 * is chosen it reads "As of …" with a way back to today. Every page has it in the header; on Home
 * it sits under the hero's clock instead (`variant="hero"`), so the date shows once.
 */
export function AsOfControl({
  asOf,
  onChange,
  onOpenCalendar,
  variant = 'header',
}: {
  asOf: string
  /** Called with a `YYYY-MM-DD` date, or `''` for today. */
  onChange: (value: string) => void
  onOpenCalendar: OpenCalendar
  variant?: 'header' | 'hero'
}) {
  const hero = variant === 'hero'
  const elsewhere = asOf !== todayIso()

  return (
    <div className="flex min-w-0 items-center gap-1">
      <CalendarPreview
        day={asOf}
        onPick={(day) => onChange(day === todayIso() ? '' : day)}
        onOpenCalendar={onOpenCalendar}
      >
        <button
          type="button"
          aria-label={
            elsewhere
              ? `As of ${dayLabel(asOf)}. Choose another date`
              : `${longDateLabel(asOf)}. View another date`
          }
          className={cn(
            'inline-flex min-h-9 min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-medium motion-safe:transition-colors motion-safe:duration-200 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
            elsewhere
              ? 'rounded-full border border-warn/40 bg-warn/10 text-ink hover:bg-warn/20'
              : hero
                ? 'hero-pill rounded-full px-3 font-normal text-ink/85 hover:text-ink data-[state=open]:text-ink'
                : 'glass press relative rounded-full px-3 text-[var(--glass-ink-dim)] hover:text-ink data-[state=open]:text-ink',
          )}
        >
          {(!hero || !elsewhere) && <CalendarDays className="size-4 shrink-0" aria-hidden />}
          {elsewhere ? (
            <span className="truncate">As of {shortDay(asOf)}</span>
          ) : (
            <span className="truncate">{shortDay(asOf)}</span>
          )}
        </button>
      </CalendarPreview>
      {elsewhere && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shrink-0"
          aria-label="Back to today"
          onClick={() => onChange('')}
        >
          <span className="sm:hidden">Today</span>
          <span className="hidden sm:inline">Back to today</span>
        </Button>
      )}
    </div>
  )
}
