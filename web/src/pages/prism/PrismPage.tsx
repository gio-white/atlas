import { Hexagon, Sparkles, TrendingUp, Zap } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import '@/components/prism/prism.css'
import { screenLimit, sleepGoal } from '@/components/home/StatusBlocks'
import { StatusStack } from '@/components/home/StatusStack'
import { PageError, PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { Averages, NIGHTS } from '@/components/prism/Averages'
import { CountDialog } from '@/components/prism/CountDialog'
import { EnergyDetails } from '@/components/prism/EnergyDetails'
import { Figure } from '@/components/prism/Figure'
import { HealthCard } from '@/components/prism/HealthCard'
import { Lines } from '@/components/prism/Lines'
import { PrismCard } from '@/components/prism/PrismCard'
import { SeasonParts } from '@/components/prism/SeasonParts'
import { errorText, useLoaded } from '@/components/prism/useLoaded'
import { Button } from '@/components/ui/button'
import {
  type AreaScore,
  type AreaSuggestion,
  countIn,
  type EnergyView,
  type PrismView,
  type Season,
} from '@/lib/api'
import { useAsOf, useDaySearch } from '@/lib/asOf'
import { shortDateLabel, shortDay } from '@/lib/dates'
import { loadPrismPage, viewKey } from '@/lib/pageViews'
import { changeLine, energyNote, scoreText, thingName } from '@/lib/prism'
import { usePhone } from '@/lib/useMediaQuery'
import { loadHome } from '@/pages/HomePage'

/** Prism → Overview: every figure about you as small cards, each a doorway into its page. A
 * phone has Sleep, Screen time and Energy as seven-day averages in one card (`Averages`). */
export function PrismPage() {
  const asOf = useAsOf()
  const search = useDaySearch()
  const phone = usePhone()
  const { view, error, reload } = useLoaded(viewKey.prism(asOf), () => loadPrismPage(asOf))

  if (view === null)
    return error === null ? <PageLoading /> : <PageUnavailable title="Prism" message={error} />
  const { prism, energy, seasons, health } = view
  const uncounted = view.suggestions.filter((thing) => !thing.left_out)
  return (
    <div className="prism-page">
      <PageHeader title="Overview" />
      {error !== null && <PageError message={error} />}
      {uncounted.length > 0 && <Uncounted things={uncounted} areas={prism.areas} onDone={reload} />}
      <div className="prism-grid">
        <BalanceHero prism={prism} search={search} />
        <SeasonCard seasons={seasons} search={search} />
        {phone ? (
          <Averages energy={energy} asOf={asOf} search={search} />
        ) : (
          <EnergyDays energy={energy} />
        )}
        <PrismCard
          title="Balance over 90 days"
          icon={TrendingUp}
          to={{ pathname: '/prism/balance', search }}
          className="prism-trend"
        >
          <Lines
            days={prism.trend.map((one) => one.day)}
            series={[
              {
                key: 'index',
                name: 'Balance',
                values: prism.trend.map((one) => one.index),
                look: 'main',
              },
            ]}
            height={150}
            label="Your balance over the last 90 days"
          />
        </PrismCard>
        {!phone && <Nights asOf={asOf} search={search} />}
        <HealthCard health={health} search={search} short={phone} />
      </div>
    </div>
  )
}

/** One line on what counts nowhere yet, until each thing has an area or is left out. A single thing
 * with a suggested area takes one press. */
function Uncounted({
  things,
  areas,
  onDone,
}: {
  things: AreaSuggestion[]
  areas: AreaScore[]
  onDone: () => Promise<void>
}) {
  const [choosing, setChoosing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const only = things.length === 1 ? things[0] : null
  const area = areas.find((one) => one.slug === only?.area)

  async function count(slug: string, thing: AreaSuggestion) {
    setSaving(true)
    setError(null)
    try {
      await countIn(slug, thing)
      await onDone()
    } catch (caught) {
      setError(errorText(caught))
    }
    setSaving(false)
  }

  return (
    <>
      {error !== null && <PageError message={error} />}
      <p className="prism-hint">
        <span>
          Not counted in any area yet:{' '}
          <b>{only !== null ? thingName(only) : `${things.length} things`}</b>
        </span>
        <span className="flex flex-wrap gap-2">
          {only !== null && area !== undefined && (
            <Button
              size="sm"
              variant="secondary"
              disabled={saving}
              onClick={() => void count(area.slug, only)}
            >
              Count it in {area.name}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => setChoosing(true)}>
            Choose where
          </Button>
        </span>
      </p>
      {choosing && (
        <CountDialog
          things={things}
          areas={areas}
          onClose={() => setChoosing(false)}
          onDone={onDone}
        />
      )}
    </>
  )
}

function BalanceHero({ prism, search }: { prism: PrismView; search: string }) {
  const lowest = prism.areas.find((area) => area.slug === prism.lowest)
  const to = { pathname: '/prism/balance', search }
  const change = changeLine(prism.change)
  return (
    <PrismCard title="Balance" icon={Hexagon} to={to} className="prism-balance">
      <Link to={to} className="prism-hero" aria-label="Open Balance">
        <div>
          <strong>{scoreText(prism.index)}</strong>
          {prism.index === null && <p>Scores come after a few days of data</p>}
          {change !== null && <p>{change}</p>}
          {lowest !== undefined && <p>{lowest.name} is your lowest</p>}
        </div>
        <Figure areas={prism.areas} />
      </Link>
    </PrismCard>
  )
}

function SeasonCard({ seasons, search }: { seasons: Season[]; search: string }) {
  const season = seasons.find((one) => one.state === 'running')
  // Newest first, so the last one still to come is the next.
  const next = seasons.findLast((one) => one.state === 'upcoming')
  const starts = next && `${next.name} starts on ${shortDateLabel(next.starts_on)}`
  const to = { pathname: '/prism/season', search }
  const choose = (label: string) => (
    <Button asChild size="sm" variant="secondary">
      <Link to={to}>{label}</Link>
    </Button>
  )
  if (season === undefined)
    return (
      <PrismCard title="Season" icon={Sparkles} to={to} className="prism-season">
        <p className="prism-line">
          No season is running, so every area counts the same. A season gives some of them more
          weight for a while.
        </p>
        <div className="prism-foot">
          <span>{starts}</span>
          {choose(next === undefined ? 'Choose a season' : 'Change it')}
        </div>
      </PrismCard>
    )
  return (
    <PrismCard
      title={season.name}
      icon={Sparkles}
      to={to}
      className="prism-season"
      aside={
        <span className="prism-chip">
          Day {season.day} of {season.day + season.days_left}
        </span>
      }
    >
      {season.description !== null && <p className="prism-line">{season.description}</p>}
      <SeasonParts season={season} />
      <div className="prism-foot">
        <span>{starts ?? `Ends on ${shortDateLabel(season.ends_on)}`}</span>
        {choose(next === undefined ? 'Choose the next one' : 'Change it')}
      </div>
    </PrismCard>
  )
}

function EnergyDays({ energy }: { energy: EnergyView }) {
  const [open, setOpen] = useState(false)
  return (
    <PrismCard title="Energy" icon={Zap} tone="energy-ink" className="prism-energy">
      <div className="energy-line">
        <strong>{scoreText(energy.level)}</strong>
        <p>{energyNote(energy)}</p>
      </div>
      <ol className="energy-days">
        {energy.trend.map(({ day, level }) => {
          const label = `${shortDay(day)}: ${level === null ? 'no data' : scoreText(level)}`
          return (
            <li key={day} title={label} data-now={day === energy.as_of || undefined}>
              {level !== null && <i aria-hidden style={{ height: `${level}%` }} />}
              <span className="sr-only">{label}</span>
            </li>
          )
        })}
      </ol>
      <button
        type="button"
        className="prism-open"
        aria-label="Energy details"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      />
      {open && <EnergyDetails energy={energy} onClose={() => setOpen(false)} />}
    </PrismCard>
  )
}

/** Home's own Sleep and Screen time, read as Home reads them. */
function Nights({ asOf, search }: { asOf: string; search: string }) {
  const { view } = useLoaded(viewKey.prismNights(asOf), () => loadHome(asOf, NIGHTS))
  return (
    <div className="prism-nights">
      <StatusStack
        loading={view === null}
        sleep={view?.sleep ?? null}
        goal={sleepGoal(view?.sleep ?? null)}
        screen={view?.screen ?? null}
        days={view?.screenDays ?? null}
        limit={screenLimit(view?.screen ?? null, view?.habits ?? null)}
        asOf={asOf}
        search={search}
      />
    </div>
  )
}
