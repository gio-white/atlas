import { Footprints, HeartPulse, type LucideIcon, Moon, Watch } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Glass } from '@/components/glass/Glass'
import { Segmented } from '@/components/glass/Segmented'
import { DayPlot } from '@/components/health/DayPlot'
import { Night } from '@/components/health/Night'
import { Leaving } from '@/components/ui/leaving'
import '@/components/health/health.css'
import { PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { PrismCard } from '@/components/prism/PrismCard'
import { useLoaded } from '@/components/prism/useLoaded'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { getHealthView, type HealthFigure, type HealthKind, type HealthView } from '@/lib/api'
import { useAsOf, useDaySearch } from '@/lib/asOf'
import { shortDay } from '@/lib/dates'
import { COUNTED, FIGURES, figureText, hours, placeOf, summary } from '@/lib/health'
import { viewKey } from '@/lib/pageViews'
import { formatClock, parseSleepRange, rangeDays, SLEEP_RANGES, type SleepRange } from '@/lib/sleep'
import { todayIso } from '@/lib/utils'

/** The small tiles, in this order. */
const REST: HealthKind[] = ['breathing_rate', 'blood_oxygen', 'skin_temperature', 'weight']

/** Whether the range ends today, so its last day is still going. */
const isToday = (view: HealthView) => view.as_of === todayIso()

/** What every card needs to know about the day shown. */
type Shown = { view: HealthView; day: number; pick: (index: number) => void }

/** Prism → Health: last night first, then your heart and your steps, then what else was measured. */
export function HealthPage() {
  const asOf = useAsOf()
  const [params, setParams] = useSearchParams()
  const range = parseSleepRange(params.get('range') ?? 'month')
  const { view, error } = useLoaded(viewKey.health(range, asOf), () =>
    getHealthView(asOf, rangeDays(range)),
  )
  const [picked, setPicked] = useState<string | null>(null)
  const [open, setOpen] = useState<HealthKind | null>(null)

  function setRange(next: SleepRange) {
    const copy = new URLSearchParams(params)
    if (next === 'month') copy.delete('range')
    else copy.set('range', next)
    setParams(copy, { replace: true })
  }

  if (view === null)
    return error === null ? <PageLoading /> : <PageUnavailable title="Health" message={error} />

  const last = view.days.length - 1
  const at = picked === null ? last : view.days.indexOf(picked)
  const day = at === -1 ? last : at
  const pick = (index: number) => setPicked(index === last ? null : view.days[index])
  const shown = { view, day, pick }
  const of = (kind: HealthKind) => view.figures.find((figure) => figure.kind === kind)
  const heart = [of('resting_heart_rate'), of('heart_rate_variability')].filter(
    (one) => one !== undefined,
  )
  const moving = [of('steps'), of('active_minutes')].filter((one) => one !== undefined)
  const rest = REST.map(of).filter((one) => one !== undefined)
  const nights = view.nights.some((night) => night !== null)

  // A phone alone counts steps; the rest takes a watch or band.
  const onlyMoving = !nights && heart.length === 0 && rest.length === 0

  if (!nights && view.figures.length === 0) return <Nothing />
  const opened = open === null ? undefined : of(open)
  return (
    <div className="health-page">
      <PageHeader title="Health" />
      <div className="health-top">
        <div>
          <p>{onlyMoving ? 'Steps from your phone' : summary(view, day)}</p>
          <small>
            {day === last && isToday(view)
              ? nights
                ? 'Last night and today'
                : 'Today'
              : shortDay(view.days[day])}
            {day !== last && (
              <button type="button" onClick={() => setPicked(null)}>
                Back to {isToday(view) ? 'today' : shortDay(view.as_of)}
              </button>
            )}
          </small>
        </div>
        <Segmented
          label="Range"
          size="md"
          options={SLEEP_RANGES.map(({ id, label }) => ({ id, label }))}
          value={range}
          onChange={setRange}
        />
      </div>
      {nights && <SleepCard {...shown} />}
      {heart.length > 0 && (
        <Readings
          title="Heart"
          icon={HeartPulse}
          colour="heart"
          look="line"
          figures={heart}
          {...shown}
        />
      )}
      {moving.length > 0 && (
        <Readings
          title="Movement"
          icon={Footprints}
          colour="steps"
          look="bars"
          figures={moving}
          {...shown}
        />
      )}
      {rest.length > 0 && (
        <ul className="health-rest" aria-label="Also measured">
          {rest.map((figure) => (
            <li key={figure.kind}>
              <Small figure={figure} day={day} onOpen={() => setOpen(figure.kind)} />
            </li>
          ))}
        </ul>
      )}
      {onlyMoving && (
        <p className="health-hint">
          <span>
            Sleep, heart rate and the rest appear here by themselves once a watch or band sends
            them.
          </span>
          <Button asChild size="sm" variant="secondary">
            <Link to="/settings/devices">Devices</Link>
          </Button>
        </p>
      )}
      <Leaving>
        {opened !== undefined && (
          <Dialog open onOpenChange={(next) => !next && setOpen(null)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{FIGURES[opened.kind].name}</DialogTitle>
                <DialogDescription>{FIGURES[opened.kind].about}</DialogDescription>
              </DialogHeader>
              <div className="health-window" data-colour="rest">
                <Reading figure={opened} look="line" named={false} {...shown} />
              </div>
            </DialogContent>
          </Dialog>
        )}
      </Leaving>
    </div>
  )
}

function SleepCard({ view, day, pick }: Shown) {
  const search = useDaySearch()
  const [pointed, setPointed] = useState<number | null>(null)
  const at = pointed ?? day
  const night = view.nights[at] ?? null
  return (
    <PrismCard
      title="Sleep"
      icon={Moon}
      to={{ pathname: '/prism/sleep', search }}
      className="health-sleep"
    >
      <div className="health-sleep-grid" data-colour="sleep">
        <div className="health-figure">
          <strong>{night === null ? '—' : hours(night.asleep_minutes)}</strong>
          <p>
            {night === null
              ? 'No night recorded'
              : `${formatClock(night.bed_offset)} to ${formatClock(night.wake_offset)}`}
          </p>
          <p>
            {at === view.days.length - 1 && isToday(view) ? 'Last night' : shortDay(view.days[at])}
          </p>
        </div>
        <Night night={night} />
        <div className="health-nights">
          <p>
            <span>Asleep each night</span>
            <span>{hours(view.average_asleep)} on average</span>
          </p>
          <DayPlot
            days={view.days}
            values={view.nights.map((one) => one?.asleep_minutes ?? null)}
            look="bars"
            average={view.average_asleep}
            on={at}
            label="Time asleep each night"
            text={hours}
            onPoint={setPointed}
            onPick={pick}
          />
        </div>
      </div>
    </PrismCard>
  )
}

function Readings({
  title,
  icon,
  colour,
  look,
  figures,
  ...shown
}: Shown & {
  title: string
  icon: LucideIcon
  colour: string
  look: 'bars' | 'line'
  figures: HealthFigure[]
}) {
  return (
    <PrismCard title={title} icon={icon} className="health-half">
      <div className="health-readings" data-colour={colour}>
        {figures.map((figure) => (
          <Reading key={figure.kind} figure={figure} look={look} {...shown} />
        ))}
      </div>
    </PrismCard>
  )
}

/** A figure with its days: the number is the day shown, or the one you point at. */
function Reading({
  figure,
  look,
  named = true,
  view,
  day,
  pick,
}: Shown & { figure: HealthFigure; look: 'bars' | 'line'; named?: boolean }) {
  const [pointed, setPointed] = useState<number | null>(null)
  const { kind, values, average, usual } = figure
  const at = pointed ?? day
  const { name, unit } = FIGURES[kind]
  const now = (index: number) => index === view.days.length - 1 && isToday(view)
  const text = (value: number | null) =>
    `${figureText(kind, value)}${value === null ? '' : ` ${unit}`}`
  return (
    <div className="health-reading">
      <div className="health-figure">
        <p>{named ? name : now(at) ? 'Today' : shortDay(view.days[at])}</p>
        <strong>
          {figureText(kind, values[at])}
          {unit !== '' && <small>{unit}</small>}
        </strong>
        <p>
          {pointed !== null && named
            ? now(pointed)
              ? COUNTED.includes(kind)
                ? 'Today so far'
                : 'Today'
              : shortDay(view.days[pointed])
            : look === 'bars'
              ? `${figureText(kind, average)} on average`
              : usual === null
                ? 'Learning your usual'
                : `Usually ${figureText(kind, usual.low)} to ${figureText(kind, usual.high)}`}
        </p>
      </div>
      <DayPlot
        days={view.days}
        values={values}
        look={look}
        stepOver={kind === 'weight' ? 7 : undefined}
        usual={usual}
        average={average}
        on={at}
        label={name}
        text={text}
        onPoint={setPointed}
        onPick={pick}
      />
    </div>
  )
}

/** A reading that only needs a glance: its number, and where it falls in your usual. */
function Small({ figure, day, onOpen }: { figure: HealthFigure; day: number; onOpen: () => void }) {
  const { kind, usual, values } = figure
  // Weight isn't taken every day: the last one before the day shown counts.
  const value =
    kind === 'weight'
      ? (values.slice(0, day + 1).findLast((one) => one !== null) ?? null)
      : values[day]
  const { name, unit } = FIGURES[kind]
  const place = placeOf(value, usual)
  // How far the night was from your normal can't be said before there is one.
  const learning = usual === null && (value !== null || kind === 'skin_temperature')
  const words = { below: 'Below usual', usual: 'Usual', above: 'Above usual' }
  let dot = 50
  if (value !== null && usual !== null)
    dot = Math.max(3, Math.min(97, 25 + ((value - usual.low) / (usual.high - usual.low || 1)) * 50))
  return (
    <Glass variant="panel" radius={24} className="health-small rounded-tile">
      <button type="button" className="health-tile" onClick={onOpen} aria-haspopup="dialog">
        <span>{name}</span>
        <strong>
          {figureText(kind, value)}
          {value !== null && <small>{unit}</small>}
        </strong>
        <span
          className="health-gauge"
          data-out={place === 'below' || place === 'above' || undefined}
          aria-hidden
        >
          <b />
          {place !== null && <i className="health-gauge-dot" style={{ left: `${dot}%` }} />}
        </span>
        <span>
          {learning ? 'Learning your usual' : place === null ? 'Not measured' : words[place]}
        </span>
      </button>
    </Glass>
  )
}

function Nothing() {
  return (
    <div className="health-page">
      <PageHeader title="Health" />
      <Glass variant="panel" radius={32} className="health-nothing rounded-card">
        <Watch aria-hidden />
        <h3>Nothing has arrived yet</h3>
        <p>
          Your nights come first here, then your heart and your steps. Connect your iPhone, or add
          your past from a Health file.
        </p>
        <Button asChild>
          <Link to="/settings/devices">Connect a device</Link>
        </Button>
      </Glass>
    </div>
  )
}
