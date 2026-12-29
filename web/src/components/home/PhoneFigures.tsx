import { useState } from 'react'
import { Leaving } from '@/components/ui/leaving'

import '@/components/home/phoneHome.css'
import '@/components/prism/figure.css'
import { PhoneCard } from '@/components/phone/PhoneCard'
import { EnergyDetails } from '@/components/prism/EnergyDetails'
import { shortDateLabel } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { energyWord, scoreText } from '@/lib/prism'
import { todayIso } from '@/lib/utils'
import type { HomeData } from '@/pages/HomePage'

import { screenLimit, sleepGoal } from './StatusBlocks'
import { ScreenDetails, SleepDetails } from './StatusDetails'

type Kind = 'sleep' | 'screen' | 'energy'
type Figure = { value: string; note: string }

const NAMES: Record<Kind, string> = { sleep: 'Sleep', screen: 'Screen time', energy: 'Energy' }
const KINDS = Object.keys(NAMES) as Kind[]

/** Sleep, screen time and energy as three figures in a row on a phone. Each opens its details. */
export function PhoneFigures({
  title,
  figures,
  data,
  asOf,
  search,
}: {
  title?: string
  figures: Record<Kind, Figure>
  /** What the details show. */
  data: Partial<HomeData>
  asOf: string
  search: string
}) {
  const [open, setOpen] = useState<Kind | null>(null)
  const close = () => setOpen(null)
  const energy = data.energy ?? null
  return (
    <PhoneCard title={title} className="phone-figures">
      <div>
        {KINDS.map((kind) => {
          const { value, note } = figures[kind]
          return (
            <button
              key={kind}
              type="button"
              data-kind={kind}
              aria-haspopup="dialog"
              aria-label={`${NAMES[kind]}: ${value}, ${note}. Details`}
              disabled={kind === 'energy' && energy === null}
              onClick={() => setOpen(kind)}
            >
              <span>{NAMES[kind]}</span>
              <strong>{value}</strong>
              <small>{note}</small>
            </button>
          )
        })}
      </div>
      <SleepDetails
        open={open === 'sleep'}
        onOpenChange={close}
        sleep={data.sleep ?? null}
        goal={sleepGoal(data.habits ?? null)}
        asOf={asOf}
        search={search}
      />
      <ScreenDetails
        open={open === 'screen'}
        onOpenChange={close}
        today={data.screen ?? null}
        days={data.screenDays ?? null}
        limit={screenLimit(data.screen ?? null, data.habits ?? null)}
        asOf={asOf}
        search={search}
      />
      <Leaving>
        {open === 'energy' && energy !== null && <EnergyDetails energy={energy} onClose={close} />}
      </Leaving>
    </PhoneCard>
  )
}

/** Home's three: the day it shows, against your goal and your limit. */
export function DayFigures({
  data,
  asOf,
  search,
}: {
  data: Partial<HomeData>
  asOf: string
  search: string
}) {
  const { sleep, screen, energy } = data
  const limit = screenLimit(screen ?? null, data.habits ?? null)
  return (
    <PhoneFigures
      data={data}
      asOf={asOf}
      search={search}
      figures={{
        sleep: {
          value: formatMinutes(sleep?.night?.asleep_minutes ?? null),
          note: `goal ${formatMinutes(sleepGoal(data.habits ?? null))}`,
        },
        screen: {
          value: formatMinutes(screen?.total ?? null),
          note:
            limit === null
              ? asOf === todayIso()
                ? 'today'
                : shortDateLabel(asOf)
              : `of ${formatMinutes(limit)}`,
        },
        energy: {
          value: energy?.level == null ? '—' : scoreText(energy.level),
          note: energy?.level == null ? 'no data' : energyWord(energy.level).toLowerCase(),
        },
      }}
    />
  )
}
