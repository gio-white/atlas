import { useEffect, useRef, useState } from 'react'

import { Segmented } from '@/components/glass/Segmented'
import { PageError } from '@/components/PageState'
import { Lines } from '@/components/prism/Lines'
import { PrismCard } from '@/components/prism/PrismCard'
import { useLoaded } from '@/components/prism/useLoaded'
import { type AreaScore, getPrism, type PrismView } from '@/lib/api'
import { viewKey } from '@/lib/pageViews'

const RANGES = [
  { id: '30', label: '30 days' },
  { id: '90', label: '90 days' },
  { id: '365', label: 'Year' },
] as const
type Range = (typeof RANGES)[number]['id']
/** What the page itself was read with. */
const LOADED: Range = '90'

/** Your balance and every area over time, the open one in your colour. */
export function TrendCard({
  prism,
  picked,
  asOf,
}: {
  prism: PrismView
  picked: AreaScore
  asOf: string
}) {
  const [range, setRange] = useState<Range>(LOADED)
  const days = Number(range)
  const { view, error, reload } = useLoaded(viewKey.trend(days, asOf), () =>
    range === LOADED ? Promise.resolve(prism) : getPrism(asOf, days),
  )
  // A change on this page moves past scores too.
  const read = useRef(prism)
  useEffect(() => {
    if (read.current === prism) return
    read.current = prism
    void reload()
  }, [prism, reload])
  const found = range === LOADED ? prism : view
  // The lines stay until the next ones are here.
  const shown = useRef(prism)
  if (found !== null) shown.current = found
  const { trend } = shown.current
  return (
    <PrismCard
      title="Over time"
      className="balance-trend"
      aside={<Segmented label="How far back" options={RANGES} value={range} onChange={setRange} />}
    >
      {error !== null && <PageError message={error} />}
      <Lines
        days={trend.map((one) => one.day)}
        series={[
          { key: 'index', name: 'Balance', values: trend.map((one) => one.index), look: 'index' },
          ...prism.areas.map((area) => ({
            key: area.slug,
            name: area.name,
            values: trend.map((one) => one.areas[area.slug] ?? null),
            look: area.slug === picked.slug ? ('main' as const) : ('quiet' as const),
          })),
        ]}
        height={240}
        label={`Your balance and each area, ${picked.name} in front`}
      />
    </PrismCard>
  )
}
