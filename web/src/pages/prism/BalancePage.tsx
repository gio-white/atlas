import { ChevronRight, Minus, Plus } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { useCallback, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import '@/components/prism/prism.css'
import { PageError, PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { AddThingDialog } from '@/components/prism/AddThingDialog'
import { AreasDialog } from '@/components/prism/AreasDialog'
import { Figure } from '@/components/prism/Figure'
import { PrismCard } from '@/components/prism/PrismCard'
import { ThingDialog } from '@/components/prism/ThingDialog'
import { TrendCard } from '@/components/prism/TrendCard'
import { errorText, useLoaded } from '@/components/prism/useLoaded'
import { Button } from '@/components/ui/button'
import {
  type AreaLinkScore,
  type AreaScore,
  type AreaView,
  changeLink,
  type SeasonScores,
} from '@/lib/api'
import { useAsOf, useDaySearch } from '@/lib/asOf'
import { loadBalancePage, viewKey } from '@/lib/pageViews'
import { changeLine, linkNote, scoreText, signed, thingName } from '@/lib/prism'
import { usePhone } from '@/lib/useMediaQuery'

const MOST_IMPORTANT = 5
/** The bars run to 150: an area in focus can go that far past its 100. */
const BAR_END = 150
/** The id of the card with what counts in the open area. */
const OPEN_AREA = 'open-area'

/** Prism → Balance: the figure, each area, what counts in the one you open, and how it moved.
 * `?area=` holds the open area. */
export function BalancePage() {
  const asOf = useAsOf()
  const search = useDaySearch()
  const [params, setParams] = useSearchParams()
  const { view, error, reload } = useLoaded(viewKey.balance(asOf), () => loadBalancePage(asOf))
  const [editing, setEditing] = useState(false)
  const phone = usePhone()

  if (view === null)
    return error === null ? <PageLoading /> : <PageUnavailable title="Balance" message={error} />
  const { prism, compared, areas } = view
  const lowest = prism.areas.find((area) => area.slug === prism.lowest)
  const picked =
    prism.areas.find((area) => area.slug === params.get('area')) ?? lowest ?? prism.areas[0]
  const pick = (slug: string) => {
    const next = new URLSearchParams(params)
    next.set('area', slug)
    setParams(next, { replace: true })
  }
  const change = changeLine(prism.change)
  return (
    <div className="balance-page">
      <PageHeader title="Balance" />
      {error !== null && (
        <div className="col-span-full">
          <PageError message={error} />
        </div>
      )}
      <PrismCard
        title="Your balance"
        className="balance-figure"
        aside={
          <Button asChild size="sm" variant="secondary">
            <Link to={{ pathname: '/prism/season', search }}>
              {prism.season?.name ?? 'Choose a season'}
            </Link>
          </Button>
        }
      >
        <div className="balance-top">
          <strong>{scoreText(prism.index)}</strong>
          <div>
            {prism.index === null && <p>Scores come after a few days of data</p>}
            {change !== null && <p>{change}</p>}
            {lowest !== undefined && <p>{lowest.name} is your lowest</p>}
          </div>
        </div>
        <Figure areas={prism.areas} picked={picked.slug} onPick={pick} />
        {phone && <PickedArea area={picked} />}
      </PrismCard>
      <PrismCard
        title="Areas"
        className="balance-areas"
        aside={
          <span className="flex items-center gap-2">
            <span className="prism-chip">The mark is 100</span>
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
              Edit
            </Button>
          </span>
        }
      >
        <ul className="area-rows">
          {prism.areas.map((area) => (
            <AreaRow
              key={area.slug}
              area={area}
              main={prism.season?.focus.some((one) => one.main && one.area === area.slug) ?? false}
              on={area.slug === picked.slug}
              onPick={() => pick(area.slug)}
            />
          ))}
        </ul>
      </PrismCard>
      {areas[picked.slug] !== undefined && (
        <OpenArea key={picked.slug} view={areas[picked.slug]} areas={areas} onChanged={reload} />
      )}
      <TrendCard prism={prism} picked={picked} asOf={asOf} />
      <Seasons compared={compared} />
      {editing && <AreasDialog onClose={() => setEditing(false)} onChanged={reload} />}
    </div>
  )
}

/** The area you pressed, under the figure on a phone: what counts in it starts a screen further down,
 * and this takes you there. */
function PickedArea({ area }: { area: AreaScore }) {
  const calm = useReducedMotion()
  return (
    <button
      type="button"
      className="picked-area press"
      onClick={() =>
        document
          .getElementById(OPEN_AREA)
          ?.scrollIntoView?.({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
      }
    >
      <span aria-live="polite">
        <b>
          {area.name} {area.score !== null && scoreText(area.score)}
        </b>
        {area.score === null ? (
          <span>No score yet</span>
        ) : (
          <>
            {area.change !== null && <span>{changeLine(area.change)}</span>}
            <span>{shareText(area)}</span>
          </>
        )}
      </span>
      <em>
        What counts
        <ChevronRight aria-hidden />
      </em>
    </button>
  )
}

function AreaRow({
  area,
  main,
  on,
  onPick,
}: {
  area: AreaScore /** One of the season's main areas. */
  main: boolean
  on: boolean
  onPick: () => void
}) {
  const score = area.score ?? 0
  const width = (points: number) => `${(points / BAR_END) * 100}%`
  return (
    <li>
      <button type="button" aria-pressed={on} onClick={onPick}>
        <span className="area-name">
          {area.name} {main && <small>Main focus</small>}
        </span>
        <span className="area-bar" aria-hidden>
          <i style={{ width: width(Math.min(score, 100)) }} />
          {score > 100 && <i data-over style={{ width: width(Math.min(score, BAR_END) - 100) }} />}
          <b />
        </span>
        <span className="area-score">{scoreText(area.score)}</span>
        <span className="area-change">
          {area.score === null ? 'No score yet' : area.change === null ? '' : signed(area.change)}
        </span>
      </button>
    </li>
  )
}

const shareText = (area: AreaScore) => `${Math.round(area.share * 100)}% of your balance`

function extraLine({ score, extra }: AreaScore): string {
  if (score === null) return 'Not enough data for a score yet.'
  // What the figure and the bar mark past 100, and no more: extra effort also fills what is missing
  // under it.
  const past = Math.round(score) - 100
  if (past >= 1) return `${past} ${past === 1 ? 'point' : 'points'} past 100, from extra effort.`
  return (extra ?? 0) >= 1
    ? 'Extra effort lifts it, but not past 100 yet.'
    : 'No extra effort in the last weeks.'
}

/** What counts in the open area. Its importance shows at once; the scores follow when the last
 * press has been answered, since they change for past days too. */
function OpenArea({
  view,
  areas,
  onChanged,
}: {
  view: AreaView
  areas: Record<string, AreaView>
  onChanged: () => Promise<void>
}) {
  const { area, sub_areas: subAreas } = view
  // The most important come first, but a row stays where it is while you change it.
  const [places] = useState(() => new Map(view.links.map((link, place) => [link.id, place])))
  const place = (link: AreaLinkScore) => places.get(link.id) ?? places.size
  const links = [...view.links].sort((a, b) => place(a) - place(b))
  const [set, setSet] = useState<Record<number, number>>({})
  const [error, setError] = useState<string | null>(null)
  const waiting = useRef(0)
  const line = useRef(Promise.resolve())
  const [adding, setAdding] = useState(false)
  const [opened, setOpened] = useState<number | null>(null)
  const thing = links.find((link) => link.id === opened)
  const parts = subAreas.filter((one) => one.score !== null)

  const change = useCallback(
    (link: number, importance: number) => {
      setSet((now) => ({ ...now, [link]: importance }))
      waiting.current += 1
      // One after another, so the last press is the one that stays.
      line.current = line.current.then(async () => {
        let failed: string | null = null
        await changeLink(link, { importance }).catch((caught: unknown) => {
          failed = errorText(caught)
        })
        waiting.current -= 1
        setError(failed)
        if (waiting.current > 0) return
        await onChanged()
        if (waiting.current === 0) setSet({})
      })
    },
    [onChanged],
  )

  return (
    <PrismCard
      title={area.name}
      id={OPEN_AREA}
      className="balance-open"
      aside={
        <span className="flex items-center gap-2">
          <span className="prism-chip">{shareText(area)}</span>
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Count something in ${area.name}`}
            onClick={() => setAdding(true)}
          >
            Add
          </Button>
        </span>
      }
    >
      <p className="prism-line">{extraLine(area)}</p>
      {parts.length > 0 && (
        <ul className="area-parts" aria-label={`Parts of ${area.name}`}>
          {parts.map((one) => (
            <li key={one.id}>
              {one.name} <b>{scoreText(one.score)}</b>
            </li>
          ))}
        </ul>
      )}
      {error !== null && <PageError message={error} />}
      {links.length === 0 ? (
        <p className="prism-line">
          Nothing counts here yet. Add a habit, a goal, or something your devices send.
        </p>
      ) : (
        <>
          <p className="link-head" aria-hidden>
            <span>Importance</span>
            <span>Share</span>
            <span>Score</span>
          </p>
          <ul className="link-rows">
            {links.map((link) => (
              <LinkRow
                key={link.id}
                link={link}
                importance={set[link.id] ?? link.importance}
                subArea={subAreas.find((one) => one.id === link.sub_area)?.name}
                onChange={(importance) => change(link.id, importance)}
                onOpen={() => setOpened(link.id)}
              />
            ))}
          </ul>
        </>
      )}
      {adding && (
        <AddThingDialog
          view={view}
          areas={areas}
          onClose={() => setAdding(false)}
          onChanged={onChanged}
        />
      )}
      {thing !== undefined && (
        <ThingDialog
          link={thing}
          view={view}
          areas={areas}
          onClose={() => setOpened(null)}
          onChanged={onChanged}
        />
      )}
    </PrismCard>
  )
}

function LinkRow({
  link,
  importance,
  subArea,
  onChange,
  onOpen,
}: {
  link: AreaLinkScore
  importance: number
  subArea: string | undefined
  onChange: (importance: number) => void
  onOpen: () => void
}) {
  const name = thingName(link)
  const note = linkNote(link)
  return (
    <li data-fading={link.fading || undefined}>
      <button type="button" className="link-name" aria-haspopup="dialog" onClick={onOpen}>
        <span>
          {name}
          <ChevronRight aria-hidden />
        </span>
        <small>
          {subArea === undefined ? note : `${subArea}, ${note[0].toLowerCase()}${note.slice(1)}`}
        </small>
      </button>
      <fieldset className="link-weight" aria-label={`Importance of ${name}`}>
        <button
          type="button"
          aria-label="Less important"
          disabled={importance <= 1}
          onClick={() => onChange(importance - 1)}
        >
          <Minus aria-hidden />
        </button>
        <span className="link-dots" aria-live="polite">
          <span className="sr-only">
            {importance} of {MOST_IMPORTANT}
          </span>
          {Array.from({ length: MOST_IMPORTANT }, (_, index) => index + 1).map((step) => (
            <i key={step} aria-hidden data-on={step <= importance || undefined} />
          ))}
        </span>
        <button
          type="button"
          aria-label="More important"
          disabled={importance >= MOST_IMPORTANT}
          onClick={() => onChange(importance + 1)}
        >
          <Plus aria-hidden />
        </button>
      </fieldset>
      <span className="link-share">
        <span className="sr-only">Share </span>
        {link.score === null ? '—' : `${Math.round(link.share * 100)}%`}
      </span>
      <span className="link-score">
        <span className="sr-only">Score </span>
        {scoreText(link.score)}
      </span>
    </li>
  )
}

/** Each season from its first day to its last, all on one scale. */
function Seasons({ compared }: { compared: SeasonScores[] }) {
  const scored = compared.flatMap(({ season, start, end, average }) =>
    start.index === null || end.index === null
      ? []
      : [{ season, start: start.index, end: end.index, average }],
  )
  const all = scored.flatMap((one) => [one.start, one.end])
  const low = Math.floor((Math.min(...all, 90) - 2) / 10) * 10
  const high = Math.ceil((Math.max(...all, 98) + 2) / 10) * 10
  const at = (score: number) => ((score - low) / (high - low)) * 100
  return (
    <PrismCard title="Seasons compared" className="balance-seasons">
      {scored.length === 0 ? (
        <p className="prism-line">
          Your seasons show here once they have scores, from their first day to their last.
        </p>
      ) : (
        <>
          <ul className="season-rows">
            {scored.map(({ season, start, end, average }) => (
              <li key={season.id}>
                <span>
                  {season.name}
                  {season.state === 'running' && <small>Running</small>}
                </span>
                <span className="season-line" aria-hidden>
                  <i
                    data-down={end < start || undefined}
                    style={{
                      left: `${at(Math.min(start, end))}%`,
                      width: `${Math.abs(at(end) - at(start))}%`,
                    }}
                  />
                  <b style={{ left: `${at(start)}%` }} />
                  <b data-end style={{ left: `${at(end)}%` }} />
                </span>
                <span
                  className="season-figures"
                  title={average === null ? undefined : `${scoreText(average)} on average`}
                >
                  {scoreText(start)} to <b>{scoreText(end)}</b>
                </span>
              </li>
            ))}
          </ul>
          <p className="prism-line">From the first day of each season to its last.</p>
        </>
      )}
    </PrismCard>
  )
}
