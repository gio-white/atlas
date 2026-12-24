import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Map as MapIcon,
  Target,
  Timer,
} from 'lucide-react'
import { Reorder, useDragControls, useReducedMotion } from 'motion/react'
import { useId, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import {
  type Ambition,
  type PinnedGoal,
  type PinnedGoals,
  pinGoals,
  type QuestGoal,
  updateQuestTask,
} from '@/lib/api'
import { weekdayLabel } from '@/lib/dates'
import { type FocusEntryState, timerLinkFor } from '@/lib/focus'
import { formatMinutes } from '@/lib/format'
import {
  type DayState,
  isCold,
  MAX_PINNED,
  outlook,
  roadStops,
  sessionDays,
  streamWidth,
  weekName,
} from '@/lib/pinnedQuests'
import { progressLabel } from '@/lib/quests'
import { cn } from '@/lib/utils'

import { BlockEmpty, HomeBlock } from './HomeBlock'

const TONE = { good: 'text-done', warn: 'text-warn', muted: 'text-muted' } as const

const DAY_WORDS: Record<DayState, string> = {
  done: 'done',
  planned: 'planned',
  ask: 'to answer',
  missed: 'didn’t happen',
}

/**
 * Home's Quests: the goals you pinned (up to three), as streams. This week's days run into each
 * goal and the goals into their ambition; a stream is as thick as the hours of the last three
 * weeks, and turns to cold blue dashes when a goal has been quiet for a week. Press a goal for its
 * road below: where today stands between the start and its date, when it is done at this pace, how
 * it moved this week, and its next step. **Prioritise** picks and orders the pins.
 */
export function PinnedQuests({
  quests,
  asOf,
  search,
  onChanged,
}: {
  quests: PinnedGoals | null
  asOf: string
  search: string
  onChanged: () => Promise<void> | void
}) {
  const [chosen, setChosen] = useState<number | null>(null)
  const [sorting, setSorting] = useState(false)
  const pinned = quests?.pinned ?? []
  const open = pinned.find((item) => item.goal.id === chosen) ?? pinned[0]

  return (
    <HomeBlock
      id="quests"
      title="Quests"
      icon={Target}
      to="/quests"
      control={
        pinned.length > 0 && (
          <>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-pressed={sorting}
              onClick={() => setSorting((on) => !on)}
            >
              {/* Both words keep their room, so the button never changes width. */}
              <span className="grid">
                <span className={cn('col-start-1 row-start-1', sorting && 'invisible')}>
                  Prioritise
                </span>
                <span className={cn('col-start-1 row-start-1', !sorting && 'invisible')}>
                  Ready
                </span>
              </span>
            </Button>
            <Button asChild size="sm" variant="secondary" className="max-sm:hidden">
              <Link to={{ pathname: '/quests', search }}>
                <MapIcon className="size-3.5" aria-hidden />
                Open the map
              </Link>
            </Button>
          </>
        )
      }
      search={search}
      unavailable={quests === null}
    >
      {quests === null ? null : open === undefined ? (
        <div className="flex flex-wrap items-center gap-3">
          <BlockEmpty>No goals yet.</BlockEmpty>
          <Button asChild size="sm" variant="outline">
            <Link to={{ pathname: '/quests', search }}>Add a goal</Link>
          </Button>
        </div>
      ) : sorting ? (
        <Prioritise quests={quests} onChanged={onChanged} />
      ) : (
        <div className="@container flex flex-col gap-4">
          <Streams quests={quests} asOf={asOf} open={open.goal.id} onOpen={setChosen} />
          <Road
            key={open.goal.id}
            pinned={open}
            asOf={asOf}
            search={search}
            onChanged={onChanged}
          />
        </div>
      )}
    </HomeBlock>
  )
}

function Streams({
  quests,
  asOf,
  open,
  onOpen,
}: {
  quests: PinnedGoals
  asOf: string
  open: number
  onOpen: (id: number) => void
}) {
  const { pinned } = quests
  const count = pinned.length
  const middle = (index: number, of: number) => ((index + 0.5) / of) * 100
  // Ambitions keep the order of the goals they gather, spread evenly down the side.
  const goalsOf = (ambition: Ambition) =>
    pinned.flatMap((item, index) => (item.goal.ambition_id === ambition.id ? [index] : []))
  const average = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length
  const ambitions = [...quests.ambitions].sort((a, b) => average(goalsOf(a)) - average(goalsOf(b)))
  const single = ambitions.length === 1 ? average(goalsOf(ambitions[0])) : null
  const ambitionAt = (id: number) =>
    single !== null
      ? middle(single, count)
      : middle(
          ambitions.findIndex((ambition) => ambition.id === id),
          ambitions.length,
        )
  return (
    <div className="quest-streams" data-ambitions={ambitions.length > 0 || undefined}>
      <ol aria-label="Pinned goals" className="contents">
        {pinned.map((item, index) => {
          const { goal } = item
          const view = outlook(item, asOf)
          const days = sessionDays(item.sessions)
          const ambition = ambitions.find((one) => one.id === goal.ambition_id)
          return (
            <li key={goal.id} className="quest-stream" data-cold={isCold(item) || undefined}>
              <span className="quest-week">
                {days.length === 0 ? (
                  <span className="text-xs text-muted">Nothing this week</span>
                ) : (
                  <>
                    {days.map(({ day, state }) => (
                      <span key={day} className="quest-day" data-state={state}>
                        {weekdayLabel(day)}
                        <span className="sr-only">, {DAY_WORDS[state]}</span>
                      </span>
                    ))}
                    <i aria-hidden className="quest-line" style={{ height: streamWidth(item) }} />
                  </>
                )}
              </span>
              <button
                type="button"
                aria-pressed={goal.id === open}
                onClick={() => onOpen(goal.id)}
                className="quest-pin press"
              >
                <span className="quest-rank">{index + 1}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate text-sm font-medium text-ink">{goal.title}</span>
                    <span className="ml-auto shrink-0 text-sm font-semibold text-ink tabular-nums">
                      {goal.progress === null ? '—' : progressLabel(goal.progress)}
                    </span>
                  </span>
                  <span className={cn('truncate text-xs', TONE[view.tone])}>{view.brief}</span>
                  {ambition !== undefined && (
                    <span className="truncate text-xs text-level-ambition @min-[46rem]:hidden">
                      {ambition.title}
                    </span>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {ambitions.length > 0 && (
        <>
          <svg
            className="quest-joins"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            fill="none"
            aria-hidden="true"
          >
            {pinned.map((item, index) => {
              if (item.goal.ambition_id === null) return null
              const from = middle(index, count)
              const to = ambitionAt(item.goal.ambition_id)
              return (
                <path
                  key={item.goal.id}
                  d={`M0 ${from}C55 ${from} 45 ${to} 100 ${to}`}
                  data-cold={isCold(item) || undefined}
                  data-open={item.goal.id === open || undefined}
                  strokeWidth={streamWidth(item)}
                  vectorEffect="non-scaling-stroke"
                />
              )
            })}
          </svg>
          <ul aria-label="Their ambitions" className="quest-ambitions">
            {ambitions.map((ambition) => (
              <li key={ambition.id} style={{ top: `${ambitionAt(ambition.id)}%` }}>
                <span className="quest-ambition">
                  {ambition.progress === null ? '—' : progressLabel(ambition.progress)}
                </span>
                <span className="line-clamp-3 text-sm font-medium text-ink">{ambition.title}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

/** One pinned goal's road: a line of time with its milestones, four figures and its next step. */
function Road({
  pinned,
  asOf,
  search,
  onChanged,
}: {
  pinned: PinnedGoal
  asOf: string
  search: string
  onChanged: () => Promise<void> | void
}) {
  const { goal } = pinned
  const { pathname, search: here } = useLocation()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const heading = useId()
  const next = goal.next_action
  const view = outlook(pinned, asOf)
  const stops = roadStops(pinned, asOf)
  const now = stops.find((stop) => stop.kind === 'today')?.at ?? 0
  const gained = Math.round((pinned.gained ?? 0) * 100)
  const adds = Math.round((pinned.next_adds ?? 0) * 100)
  const why = goal.success_description ?? goal.description

  async function tick(taskId: number) {
    setBusy(true)
    setFailed(false)
    try {
      await updateQuestTask(taskId, { status: 'completed' })
      await onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby={heading} className="quest-road">
      <div className="flex flex-col gap-1">
        <h3 id={heading} className="text-base font-semibold text-ink">
          <Link
            to={{ pathname: '/quests', search, hash: `goal-${goal.id}` }}
            className="hover:text-accent focus-visible:text-accent focus-visible:outline-none"
          >
            {goal.title}
          </Link>
        </h3>
        {why !== null && why !== '' && <p className="line-clamp-2 text-sm text-muted">{why}</p>}
      </div>

      <ol aria-label="The road to it" className="road-line">
        <i aria-hidden className="road-way" />
        <i aria-hidden className="road-way" data-gone style={{ width: `${now * 100}%` }} />
        {stops.map((stop) => (
          <li
            key={stop.key}
            data-kind={stop.kind}
            data-done={stop.done || undefined}
            style={{ left: `${stop.at * 100}%` }}
          >
            <i aria-hidden />
            <span>
              <span className="line-clamp-3">{stop.label}</span>
              {stop.detail !== undefined && <small>{stop.detail}</small>}
              {stop.done && <span className="sr-only">, done</span>}
            </span>
          </li>
        ))}
      </ol>

      <dl className="road-figures">
        <Figure value={view.title} label={view.detail} tone={TONE[view.tone]} />
        <Figure
          value={gained > 0 ? `+${gained}%` : gained < 0 ? `${gained}%` : 'No change'}
          label="Since Monday"
        />
        <Figure
          value={
            pinned.planned_minutes > 0
              ? `${formatMinutes(pinned.done_minutes)} of ${formatMinutes(pinned.planned_minutes)}`
              : 'Nothing planned'
          }
          label={pinned.planned_minutes > 0 ? 'Done this week' : 'This week'}
        />
        <Effort weeks={pinned.weeks} />
      </dl>

      {next !== null && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void tick(next.id)}
            aria-label={`Done: ${next.title}`}
            title="Mark done"
            className="press flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--quiet-fill)] text-muted hover:text-done focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
          >
            <Check className="size-4" aria-hidden />
          </button>
          <p className="flex min-w-0 flex-1 basis-40 flex-col">
            <span className="line-clamp-2 text-sm font-medium text-ink">{next.title}</span>
            <span className="text-xs text-muted">Next step{adds > 0 && `, adds ${adds}%`}</span>
          </p>
          <Button asChild variant="secondary">
            <Link
              to={timerLinkFor(next.title)}
              state={{ from: pathname + here } satisfies FocusEntryState}
            >
              <Timer className="size-4" aria-hidden />
              Start focus
            </Link>
          </Button>
        </div>
      )}
      {failed && (
        <p role="alert" className="text-sm text-bad">
          Couldn’t mark that done. Try again.
        </p>
      )}
    </section>
  )
}

function Figure({ value, label, tone }: { value: string; label: string; tone?: string }) {
  return (
    <div className="flex flex-col-reverse justify-end gap-0.5">
      <dt className={cn('text-xs', tone ?? 'text-muted')}>{label}</dt>
      <dd className="font-display text-lg leading-tight font-semibold text-ink tabular-nums">
        {value}
      </dd>
    </div>
  )
}

/** Hours of finished sessions in each of the last six weeks, this week last. */
function Effort({ weeks }: { weeks: PinnedGoal['weeks'] }) {
  const most = Math.max(60, ...weeks.map((week) => week.minutes))
  return (
    <div className="flex flex-col-reverse justify-end gap-1.5">
      <dt className="text-xs text-muted">Hours a week, six weeks</dt>
      <dd className="flex h-8 max-w-40 items-end gap-1">
        {weeks.map((week) => (
          <span
            key={week.start}
            title={`${weekName(week.start)}: ${formatMinutes(week.minutes)}`}
            data-empty={week.minutes === 0 || undefined}
            className="effort-bar"
            style={{ height: `${Math.max(10, (week.minutes / most) * 100)}%` }}
          >
            <span className="sr-only">
              {weekName(week.start)}: {formatMinutes(week.minutes)}
            </span>
          </span>
        ))}
      </dd>
    </div>
  )
}

/** Which goals are on Home, and in which order. Each change is saved as you make it. */
function Prioritise({
  quests,
  onChanged,
}: {
  quests: PinnedGoals
  onChanged: () => Promise<void> | void
}) {
  // What you last chose shows at once; the server's answer follows.
  const [pins, setPins] = useState<QuestGoal[]>(() => quests.pinned.map((item) => item.goal))
  const [failed, setFailed] = useState(false)
  const all = [...quests.pinned.map((item) => item.goal), ...quests.others]
  const rest = all.filter((goal) => !pins.some((pin) => pin.id === goal.id))

  async function save(next: QuestGoal[]) {
    const before = pins
    setPins(next)
    setFailed(false)
    try {
      await pinGoals(next.map((goal) => goal.id))
      await onChanged()
    } catch {
      setPins(before)
      setFailed(true)
    }
  }
  const swap = (from: number, to: number) => {
    const next = [...pins]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    void save(next)
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Up to three goals show on Home, the first one on top. Drag them or use the arrows.
      </p>
      <Reorder.Group
        axis="y"
        values={pins}
        onReorder={setPins}
        className="flex flex-col gap-2"
        aria-label="Pinned goals"
      >
        {pins.map((goal, index) => (
          <PinRow
            key={goal.id}
            goal={goal}
            index={index}
            count={pins.length}
            onMove={swap}
            onDropped={() => void save(pins)}
            onUnpin={() => void save(pins.filter((pin) => pin.id !== goal.id))}
          />
        ))}
      </Reorder.Group>
      {rest.length > 0 && (
        <ul aria-label="Other goals" className="flex flex-col gap-1">
          {rest.map((goal) => (
            <li key={goal.id} className="flex min-h-11 items-center gap-3 pr-2 pl-4">
              <span className="min-w-0 flex-1 truncate text-sm text-muted">{goal.title}</span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={pins.length >= MAX_PINNED}
                aria-label={`Pin ${goal.title}`}
                title={pins.length >= MAX_PINNED ? 'Unpin one first' : undefined}
                onClick={() => void save([...pins, goal])}
              >
                Pin
              </Button>
            </li>
          ))}
        </ul>
      )}
      {failed && (
        <p role="alert" className="text-sm text-bad">
          Couldn’t save the order. Try again.
        </p>
      )}
    </div>
  )
}

const ARROW =
  'squircle flex size-9 shrink-0 items-center justify-center text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-30'

function PinRow({
  goal,
  index,
  count,
  onMove,
  onDropped,
  onUnpin,
}: {
  goal: QuestGoal
  index: number
  count: number
  onMove: (from: number, to: number) => void
  onDropped: () => void
  onUnpin: () => void
}) {
  const controls = useDragControls()
  const reduced = useReducedMotion() === true
  return (
    <Reorder.Item
      value={goal}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDropped}
      whileDrag={reduced ? undefined : { scale: 1.02 }}
      transition={reduced ? { duration: 0 } : undefined}
      className="quest-pin-row"
    >
      <span
        aria-hidden
        title="Drag to reorder"
        onPointerDown={(event) => controls.start(event)}
        className="flex h-11 w-6 cursor-grab touch-none items-center justify-center text-muted active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </span>
      <span className="quest-rank">{index + 1}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{goal.title}</span>
      <button
        type="button"
        className={ARROW}
        disabled={index === 0}
        aria-label={`Move ${goal.title} up`}
        onClick={() => onMove(index, index - 1)}
      >
        <ArrowUp className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        className={ARROW}
        disabled={index === count - 1}
        aria-label={`Move ${goal.title} down`}
        onClick={() => onMove(index, index + 1)}
      >
        <ArrowDown className="size-4" aria-hidden />
      </button>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={count === 1}
        title={count === 1 ? 'One goal always shows' : undefined}
        aria-label={`Unpin ${goal.title}`}
        onClick={onUnpin}
      >
        Unpin
      </Button>
    </Reorder.Item>
  )
}
