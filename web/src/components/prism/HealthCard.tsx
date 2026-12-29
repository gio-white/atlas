import { HeartPulse } from 'lucide-react'
import { Link } from 'react-router-dom'

import '@/components/health/health.css'
import { PrismCard } from '@/components/prism/PrismCard'
import type { HealthKind, HealthView } from '@/lib/api'
import { FIGURES, figureText } from '@/lib/health'
import { todayIso } from '@/lib/utils'

/** The figures shown, with a shorter name for a phone's three columns. */
const SHOWN: [HealthKind, string][] = [
  ['resting_heart_rate', 'Resting heart'],
  ['heart_rate_variability', 'Variability'],
  ['steps', 'Steps'],
]

/** Your heart and your steps on the overview, for the day shown. */
export function HealthCard({
  health,
  search,
  short,
}: {
  /** Null when it could not be read. */
  health: HealthView | null
  search: string
  /** The shorter names. */
  short: boolean
}) {
  const to = { pathname: '/prism/health', search }
  const figures = SHOWN.flatMap(([kind, shorter]) => {
    const figure = health?.figures.find((one) => one.kind === kind)
    if (figure === undefined) return []
    const name = short ? shorter : FIGURES[kind].name
    // A day's steps go on until it ends.
    const today = kind === 'steps' && health?.as_of === todayIso()
    return [{ kind, name: today ? `${name} today` : name, value: figure.values.at(-1) ?? null }]
  })
  return (
    <PrismCard
      title="Health"
      icon={HeartPulse}
      tone="health-heart"
      to={to}
      className="prism-health"
    >
      {health === null ? (
        <p className="prism-line">Couldn’t load this right now.</p>
      ) : figures.length === 0 ? (
        <p className="prism-line">
          Nothing has arrived yet. A phone or a watch sends your heart and your steps.
        </p>
      ) : (
        <Link to={to} className="prism-facts">
          {figures.map(({ kind, name, value }) => (
            <span key={kind}>
              {name}{' '}
              <strong>
                {figureText(kind, value)}
                {value !== null && kind !== 'steps' && <small> {FIGURES[kind].unit}</small>}
              </strong>
            </span>
          ))}
        </Link>
      )}
    </PrismCard>
  )
}
