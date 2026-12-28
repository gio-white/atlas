import { Zap } from 'lucide-react'
import { useState } from 'react'
import { Leaving } from '@/components/ui/leaving'

import '@/components/prism/figure.css'
import { EnergyDetails } from '@/components/prism/EnergyDetails'
import type { EnergyView } from '@/lib/api'
import { weekdayLabel } from '@/lib/dates'
import { energyNote, scoreText } from '@/lib/prism'

import { type Bar, lastSevenDays } from './StatusCharts'
import { FAILED, MiniBars, StatusLine } from './StatusLine'

function energyBars(energy: EnergyView | null, asOf: string): Bar[] {
  const levels = new Map(energy?.trend.map(({ day, level }) => [day, level]))
  return lastSevenDays(asOf).map((day) => {
    const level = levels.get(day) ?? null
    const current = day === asOf
    return {
      key: day,
      name: weekdayLabel(day),
      current,
      parts:
        level === null
          ? []
          : [{ minutes: level, className: current ? 'energy-now' : 'energy-bar' }],
      label: `${weekdayLabel(day)}: ${level === null ? 'no data' : scoreText(level)}`,
    }
  })
}

/** Home's Energy: this morning's level in a few words beside the last seven days. */
export function EnergyLine({
  loading = false,
  energy,
  asOf,
  search,
  className,
}: {
  loading?: boolean
  /** Null while it loads or when it could not. */
  energy: EnergyView | null
  asOf: string
  search: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <StatusLine
        id="energy"
        title="Energy"
        icon={Zap}
        tone="energy-ink"
        to="/prism"
        search={search}
        value={energy?.level == null ? '—' : scoreText(energy.level)}
        note={loading ? '' : energy === null ? FAILED : energyNote(energy)}
        bars={<MiniBars bars={energyBars(energy, asOf)} scale={100} />}
        onOpen={() => setOpen(energy !== null)}
        className={className}
      />
      <Leaving>
        {open && energy !== null && (
          <EnergyDetails energy={energy} onClose={() => setOpen(false)} />
        )}
      </Leaving>
    </>
  )
}
