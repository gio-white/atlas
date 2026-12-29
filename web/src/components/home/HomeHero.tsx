import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

import { DayDial } from '@/components/home/DayDial'
import '@/components/home/heroBento.css'
import { HomeBackground } from '@/components/home/HomeBackground'
import { MiniMonth } from '@/components/home/MiniMonth'
import { AsOfControl } from '@/components/shell/AsOfControl'
import type { ScheduledBlock, SleepNight } from '@/lib/api'
import type { OpenCalendar } from '@/lib/asOf'
import { quoteOfTheDay } from '@/lib/homeHero'
import { cn, todayIso } from '@/lib/utils'

/**
 * Home's hero, over a background you choose (a built-in scene, your own photo, or Plain) that fills
 * the whole screen behind Home: the quote of the day, on the picture itself; then glass panes in one row on a
 * wide screen: the month, today an amber bead, which opens the large calendar; your day as a dial
 * (`DayDial`); and `status`. Narrower, your day comes first, with the month under it, and none on a
 * phone.
 */
export function HomeHero({
  sessions,
  night,
  asOf,
  onAsOfChange,
  onOpenCalendar,
  status = null,
}: {
  /** The sessions of the day Home shows; null while they load. */
  sessions: ScheduledBlock[] | null
  /** The night before that day. */
  night: SleepNight | null
  /** The day Home shows, and how to show another (`''` for today): the date beside the dial. */
  asOf: string
  onAsOfChange: (value: string) => void
  /** Opens the large calendar, from the month or from the date's small one. */
  onOpenCalendar: OpenCalendar
  /** Sleep and Screen time at the end of the row on a wide screen; null where they are cards of
   * their own below. */
  status?: ReactNode
}) {
  const today = todayIso()
  const quote = quoteOfTheDay(today)
  const { pathname, search } = useLocation()
  const month = (
    <MiniMonth
      today={today}
      shown={asOf}
      onOpen={onOpenCalendar}
      className="hero-pane hidden justify-center p-6 md:flex md:px-7 lg:px-5.5 lg:py-5"
    />
  )

  return (
    <section aria-label="Today" className="relative">
      <HomeBackground />
      <div className="w-full px-4 pt-16 pb-2 md:px-6 lg:pb-0">
        <h1 className="sr-only">Home</h1>
        {/* The quote rests on the picture, beside the header's buttons from md: no pane, so it
            stays apart from the day. It keeps room for two lines, so a longer one moves nothing. */}
        <figure className="mb-5 flex min-h-[4.75rem] max-w-2xl flex-col justify-end md:-mt-11 md:mb-6 md:max-w-[min(42rem,60%)] md:justify-start">
          <blockquote className="hero-quote font-display text-xl font-medium text-balance text-ink">
            {quote.text}
          </blockquote>
          <figcaption className="hero-quote mt-1 text-sm text-ink/75">
            {quote.author}, <cite className="not-italic">{quote.source}</cite>
          </figcaption>
        </figure>
        <div
          className={cn(
            'grid grid-cols-1 gap-4 lg:gap-5',
            status === null
              ? 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'
              : 'lg:grid-cols-[minmax(0,.98fr)_minmax(0,1.72fr)_minmax(0,1.12fr)]',
          )}
        >
          {status !== null && month}
          <DayDial
            day={asOf}
            sessions={sessions}
            night={night}
            from={`${pathname}${search}`}
            date={
              <AsOfControl
                asOf={asOf}
                onChange={onAsOfChange}
                onOpenCalendar={onOpenCalendar}
                variant="hero"
              />
            }
          />
          {status ?? month}
        </div>
      </div>
    </section>
  )
}
