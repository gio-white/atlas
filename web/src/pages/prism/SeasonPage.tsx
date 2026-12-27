import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'

import '@/components/prism/prism.css'
import { Glass } from '@/components/glass/Glass'
import { PageError, PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { FocusShape, FocusSplit } from '@/components/prism/Focus'
import { PrismCard } from '@/components/prism/PrismCard'
import { type SeasonChoice, SeasonDialog } from '@/components/prism/SeasonDialog'
import { useLoaded } from '@/components/prism/useLoaded'
import { Button } from '@/components/ui/button'
import type { Season } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'
import { loadSeasonPage, viewKey } from '@/lib/pageViews'
import { MOST_MAIN, mainAreas, ownFocus } from '@/lib/prism'
import { useToday } from '@/lib/useToday'

/** The preset that counts every area the same: its areas are in the figure's order. */
const EVEN = 'in-balance'
const DAYS = { usual: 90, least: 30, most: 180, step: 15 }
const MOST_FOCUS = 5

/** Prism → Season: six ready ones, or your own from its main areas. Seasons are chosen from today
 * on, whatever day the rest of the app shows. */
export function SeasonPage() {
  const today = useToday()
  const { view, error, reload } = useLoaded(viewKey.seasons(today), () => loadSeasonPage(today))
  const [choice, setChoice] = useState<SeasonChoice | null>(null)

  if (view === null)
    return error === null ? <PageLoading /> : <PageUnavailable title="Season" message={error} />
  const { seasons, presets } = view
  const areas = presets.find((preset) => preset.key === EVEN)?.focus ?? []
  const order = areas.map((area) => area.area)
  return (
    <div className="season-page">
      <PageHeader title="Season" />
      {error !== null && <PageError message={error} />}
      <p className="season-intro">
        A season gives some areas more weight for a while, usually 90 days. Your scores carry over,
        and the new focus arrives over the first 30 days.
      </p>
      <ul className="season-cards">
        {presets.map((preset) => (
          <li key={preset.key}>
            <Glass
              as="button"
              type="button"
              variant="panel"
              radius={32}
              className="season-card press rounded-card"
              onClick={() => setChoice({ ...preset, preset: preset.key })}
            >
              <FocusShape focus={preset.focus} order={order} />
              <span className="season-words">
                <b>
                  {preset.name}
                  <Standing season={seasons.find((one) => standsNow(one, preset.key))} />
                </b>
                <em>{mainAreas(preset.focus)}</em>
                <span>{preset.description}</span>
              </span>
            </Glass>
          </li>
        ))}
      </ul>
      <OwnSeason areas={areas} order={order} onChoose={setChoice} />
      {choice !== null && (
        <SeasonDialog
          choice={choice}
          seasons={seasons}
          today={today}
          order={order}
          onClose={() => setChoice(null)}
          onFailed={reload}
        />
      )}
    </div>
  )
}

const standsNow = (season: Season, preset: string) =>
  season.preset === preset && season.state !== 'over'

/** "Running, day 88", or when it starts. */
function Standing({ season }: { season: Season | undefined }) {
  if (season === undefined) return null
  return (
    <small>
      {season.state === 'running'
        ? `Running, day ${season.day}`
        : `Next, from ${shortDateLabel(season.starts_on)}`}
    </small>
  )
}

function OwnSeason({
  areas,
  order,
  onChoose,
}: {
  areas: { area: string; name: string }[]
  order: string[]
  onChoose: (choice: SeasonChoice) => void
}) {
  const [name, setName] = useState('')
  const [main, setMain] = useState<string[]>([])
  const [set, setSet] = useState<Record<string, number>>({})
  const [days, setDays] = useState(DAYS.usual)
  const [full, setFull] = useState(false)
  const focus = ownFocus(areas, main, set)
  const chosen = main.length > 0 || Object.keys(set).length > 0

  const toggle = (area: string) => {
    // The main areas say what the rest gets, so single settings start again.
    setSet({})
    setMain(main.includes(area) ? main.filter((one) => one !== area) : [...main, area])
  }
  return (
    <PrismCard title="Make your own" className="season-own">
      <div className="own-grid">
        <div className="own-form">
          <label className="own-name">
            <span>Name</span>
            <input
              value={name}
              maxLength={40}
              placeholder="My season"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <fieldset>
            <legend>Main areas, up to three</legend>
            <div className="own-areas">
              {areas.map(({ area, name: label }) => (
                <button
                  key={area}
                  type="button"
                  aria-pressed={main.includes(area)}
                  disabled={!main.includes(area) && main.length >= MOST_MAIN}
                  onClick={() => toggle(area)}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <button
            type="button"
            className="own-more"
            aria-expanded={full}
            onClick={() => setFull(!full)}
          >
            {full ? 'Hide full control' : 'Full control'}
          </button>
          {full && (
            <div className="own-full">
              {focus.map((one) => (
                <Stepper
                  key={one.area}
                  label={one.name}
                  value={one.focus}
                  least={0}
                  most={MOST_FOCUS}
                  onChange={(value) => setSet({ ...set, [one.area]: value })}
                />
              ))}
              <Stepper
                label="Length in days"
                value={days}
                least={DAYS.least}
                most={DAYS.most}
                step={DAYS.step}
                onChange={setDays}
              />
            </div>
          )}
        </div>
        <div className="own-result">
          <FocusShape focus={focus} order={order} />
          <FocusSplit focus={focus} />
          <Button
            disabled={!chosen || focus.every((one) => one.focus === 0)}
            onClick={() =>
              onChoose({
                preset: null,
                name: name.trim() || 'My season',
                description: `${mainAreas(focus)}.`,
                days,
                focus,
              })
            }
          >
            Use this season
          </Button>
        </div>
      </div>
    </PrismCard>
  )
}

function Stepper({
  label,
  value,
  least,
  most,
  step = 1,
  onChange,
}: {
  label: string
  value: number
  least: number
  most: number
  step?: number
  onChange: (value: number) => void
}) {
  return (
    <div>
      <span>{label}</span>
      <fieldset className="link-weight" aria-label={label}>
        <button
          type="button"
          aria-label="Less"
          disabled={value <= least}
          onClick={() => onChange(value - step)}
        >
          <Minus aria-hidden />
        </button>
        <b aria-live="polite">{value}</b>
        <button
          type="button"
          aria-label="More"
          disabled={value >= most}
          onClick={() => onChange(value + step)}
        >
          <Plus aria-hidden />
        </button>
      </fieldset>
    </div>
  )
}
