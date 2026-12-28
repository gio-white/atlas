import { PhoneFigures } from '@/components/home/PhoneFigures'
import { useLoaded } from '@/components/prism/useLoaded'
import type { EnergyView } from '@/lib/api'
import { formatMinutes } from '@/lib/format'
import { viewKey } from '@/lib/pageViews'
import { scoreText } from '@/lib/prism'
import { addDays } from '@/lib/timeBlocks'
import { type HomeData, loadHome } from '@/pages/HomePage'

/** What the averages and their details read, as Home reads it. */
export const NIGHTS: (keyof HomeData)[] = ['sleep', 'screen', 'screenDays', 'habits']

type Reading = { day: string; value: number | null | undefined }

/** The mean of the seven days up to and including `last`, of those that have a figure. */
export function sevenDayMean(readings: Reading[], last: string): number | null {
  const first = addDays(last, -6)
  const known = readings.flatMap(({ day, value }) =>
    day >= first && day <= last && value != null ? [value] : [],
  )
  return known.length === 0 ? null : known.reduce((sum, one) => sum + one, 0) / known.length
}

/** An average, and how it moved against the seven days before: "↑ 12m". */
function figure(readings: Reading[], asOf: string, words: (value: number) => string) {
  const now = sevenDayMean(readings, asOf)
  const before = sevenDayMean(readings, addDays(asOf, -7))
  if (now === null) return { value: '—', note: 'no data' }
  const value = words(Math.round(now))
  if (before === null) return { value, note: 'no earlier week' }
  const change = Math.round(now) - Math.round(before)
  return {
    value,
    note: change === 0 ? 'as before' : `${change > 0 ? '↑' : '↓'} ${words(Math.abs(change))}`,
  }
}

/** Sleep, screen time and energy over the last seven days in one card, against the seven before:
 * the phone's place for them on Prism. Each opens the same details as on Home. */
export function Averages({
  energy,
  asOf,
  search,
}: {
  energy: EnergyView
  asOf: string
  search: string
}) {
  const { view } = useLoaded(viewKey.prismNights(asOf), () => loadHome(asOf, NIGHTS))
  const nights = view?.sleep?.days ?? []
  return (
    <PhoneFigures
      title="Seven-day averages"
      data={{ ...view, energy }}
      asOf={asOf}
      search={search}
      figures={{
        sleep: figure(
          nights.map(({ date, night }) => ({ day: date, value: night?.asleep_minutes })),
          asOf,
          formatMinutes,
        ),
        screen: figure(
          (view?.screenDays ?? []).map(({ date, total }) => ({ day: date, value: total })),
          asOf,
          formatMinutes,
        ),
        energy: figure(
          energy.trend.map(({ day, level }) => ({ day, value: level })),
          asOf,
          scoreText,
        ),
      }}
    />
  )
}
