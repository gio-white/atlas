import { Check, Flag, Layers, X } from 'lucide-react'
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
} from 'react'
import type { CalendarEvent, PlanDay, QuestTask, ScheduledBlock } from '@/lib/api'
import { formatDate } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { type Busy, DEFAULT_HOURS, dayGaps, type PlanHours } from '@/lib/freeTime'
import { blockMinutes, minutesAt, timeOf } from '@/lib/planDrag'
import { questRootOf, rootColour } from '@/lib/quests'
import {
  assignLanes,
  BLOCK_STATUS_LABELS,
  clockMinutes,
  dayPlacement,
  formatTimeRange,
  utcToLocal,
} from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

import type { DragStart, PlanDrag } from './usePlanPointer'

export const HOUR_PX = 52
const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
const HEAD_CHIPS = 2
/** The least height a session is drawn at, so its name still fits. */
const MIN_BLOCK_PX = 22
const NONE: never[] = []

function dayHeading(date: string): { weekday: string; day: string; full: string } {
  const [year, month, day] = date.split('-').map(Number)
  const value = new Date(year, month - 1, day)
  return {
    weekday: formatDate(value, { weekday: 'short' }),
    day: String(day),
    full: formatDate(value, { weekday: 'long', day: 'numeric', month: 'long' }),
  }
}

export type CalendarLook = { name: string; color: string }
/** Answers a session that is over, straight from the grid. */
export type Answer = 'done' | 'missed'

type GridProps = {
  /** The local days shown, in order: a week, or one day. */
  days: string[]
  blocks: ScheduledBlock[]
  events?: CalendarEvent[]
  calendars?: Map<number, CalendarLook>
  /** Open tasks due on these days. */
  due?: QuestTask[]
  /** Planned and done minutes per day, from the API. */
  totals?: PlanDay[]
  now?: Date
  today: string
  hours?: PlanHours
  showCancelled: boolean
  drag?: PlanDrag | null
  /** Light up the free times that hold this many minutes. */
  fit?: number | null
  busy?: Busy[]
  onSlot: (date: string, time: string) => void
  onBlock: (item: ScheduledBlock) => void
  onBegin?: (event: ReactPointerEvent<HTMLElement>, start: DragStart) => void
  onAnswer?: (item: ScheduledBlock, answer: Answer) => void
  onNudge?: (item: ScheduledBlock, days: number, minutes: number) => void
  onDue?: (task: QuestTask) => void
  /** A button at the top: beside a single day's date, or in the corner over the hours. */
  tool?: ReactNode
}

/**
 * Days × 24 hours. Sessions are glass cards in the colour of the goal they serve, drawn where they
 * fall in local time; Google Calendar events sit behind them, quieter. Overlaps come from the API's
 * `overlaps` flag (lanes only keep them readable).
 *
 * Empty hours are buttons that plan a session there (the lower half starts at :30); dragging over
 * empty time with a mouse draws one of that length. A planned session moves by dragging it, or with
 * Alt and the arrow keys, and changes length by its lower edge. While a task is held, the free
 * times it fits light up.
 *
 * Stacking, low to high: shade, free times, events, sessions, the now line, the drop preview, the
 * hour column, the day headers, the corner. The headers sit above everything that scrolls under.
 */
export function PlanGrid(props: GridProps) {
  const { days, blocks, showCancelled, today, totals = NONE, due = NONE, events = NONE } = props
  const now = props.now ?? new Date()
  const calendars = props.calendars ?? NO_CALENDARS
  const scroller = useRef<HTMLDivElement>(null)
  const todayHeader = useRef<HTMLDivElement>(null)
  const visible = useMemo(
    () => blocks.filter((item) => showCancelled || item.block.status !== 'cancelled'),
    [blocks, showCancelled],
  )
  const timed = useMemo(() => events.filter((event) => !event.all_day), [events])
  const allDay = useMemo(() => events.filter((event) => event.all_day), [events])
  const columns: CSSProperties = {
    gridTemplateColumns: `3.25rem repeat(${days.length}, minmax(0, 1fr))`,
    minWidth: days.length > 1 ? 760 : undefined,
  }

  // On a phone a single day's date starts over the hours.
  const headAcross = days.length === 1 && props.tool !== undefined

  // Open near the current time (other days: their first session, else 8:00), and on narrow screens
  // with today's column in view. Runs again when the days change, not on every update.
  const shown = days.join()
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll once per set of days shown
  useEffect(() => {
    const element = scroller.current
    if (element === null) return
    const starts = visible
      .filter((item) => days.includes(utcToLocal(item.block.start_at).date))
      .map((item) => clockMinutes(item.block.start_at) / 60)
    const first = starts.length === 0 ? 8 : Math.min(...starts)
    const hour = days.includes(today) ? now.getHours() : first
    element.scrollTop = Math.max(0, (hour - 1) * HOUR_PX - 12)
    const header = todayHeader.current
    if (header !== null && element.scrollWidth > element.clientWidth)
      element.scrollLeft = Math.max(0, header.offsetLeft - 52)
  }, [shown])

  return (
    <div className="glass glass-panel relative min-h-0 flex-1 overflow-hidden rounded-card">
      <div
        ref={scroller}
        className="relative h-full overflow-auto overscroll-contain [--tap:0px] [scrollbar-width:thin]"
        data-testid="plan-grid"
        data-plan-scroller
      >
        <div className="grid" style={columns}>
          {!headAcross && (
            <div
              data-plan-head
              className="sticky top-0 left-0 z-40 grid place-items-center border-b border-line/60 bg-[var(--glass-solid)] backdrop-blur-xl"
            >
              {props.tool}
            </div>
          )}
          {days.map((date) => (
            <DayHead
              key={date}
              ref={date === today ? todayHeader : undefined}
              date={date}
              alone={days.length === 1}
              isToday={date === today}
              total={totals.find((day) => day.date === date)}
              blocks={visible}
              due={due.filter((task) => task.due_on === date)}
              events={allDay.filter(
                (event) => dayPlacement(event.start_at, event.end_at, date) !== null,
              )}
              calendars={calendars}
              onDue={props.onDue}
              tool={props.tool}
            />
          ))}

          <div className="sticky left-0 z-20 bg-[var(--glass-solid)]">
            {HOURS.map((hour) => (
              <div
                key={hour}
                className="relative text-2xs text-muted tabular-nums"
                style={{ height: HOUR_PX }}
              >
                {hour > 0 && <span className="absolute -top-2 right-2">{timeOf(hour * 60)}</span>}
              </div>
            ))}
          </div>

          {days.map((date) => (
            <DayColumn
              key={date}
              {...props}
              date={date}
              blocks={visible}
              events={timed}
              calendars={calendars}
              now={now}
              isToday={date === today}
              isPast={date < today}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

const NO_CALENDARS = new Map<number, CalendarLook>()

function DayHead({
  ref,
  date,
  alone,
  isToday,
  total,
  blocks,
  due,
  events,
  calendars,
  onDue,
  tool,
}: {
  ref?: React.Ref<HTMLDivElement>
  date: string
  /** The only day shown: the strip above already has its number and line. */
  alone: boolean
  isToday: boolean
  total: PlanDay | undefined
  blocks: ScheduledBlock[]
  due: QuestTask[]
  events: CalendarEvent[]
  calendars: Map<number, CalendarLook>
  onDue?: (task: QuestTask) => void
  tool?: ReactNode
}) {
  const heading = dayHeading(date)
  const across = alone && tool !== undefined
  const chips = [
    ...due.map((task) => ({ kind: 'due' as const, task })),
    ...events.map((event) => ({ kind: 'event' as const, event })),
  ]
  const more = chips.slice(HEAD_CHIPS)
  return (
    <div
      ref={ref}
      data-testid={`day-head-${date}`}
      data-plan-head={across || undefined}
      className={cn(
        'sticky top-0 z-30 flex flex-col gap-1.5 border-b border-l border-line/60 bg-[var(--glass-solid)] px-2 pt-2.5 pb-2 backdrop-blur-xl',
        across && 'col-span-2 border-l-0 pt-1.5 pr-1.5',
      )}
    >
      <span className="sr-only">{heading.full}</span>
      {alone ? (
        <div className="flex items-center gap-2 px-1 text-xs">
          <span
            className={cn('font-medium', across && 'text-sm', isToday ? 'text-accent' : 'text-ink')}
            aria-hidden
          >
            {heading.full}
          </span>
          <span className="ml-auto text-muted tabular-nums" aria-hidden>
            {total !== undefined && total.planned_minutes > 0
              ? `${formatMinutes(total.planned_minutes)} planned`
              : 'Nothing planned'}
          </span>
          {tool}
        </div>
      ) : (
        <>
          <div className="flex h-8 items-center gap-1.5" aria-hidden>
            <span
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full font-display text-base font-semibold tabular-nums',
                isToday ? 'bg-accent text-on-accent' : 'text-ink',
              )}
            >
              {heading.day}
            </span>
            <span className={cn('text-xs font-medium', isToday ? 'text-accent' : 'text-muted')}>
              {heading.weekday}
            </span>
            <span className="ml-auto truncate text-2xs text-muted tabular-nums">
              {total !== undefined && total.planned_minutes > 0
                ? formatMinutes(total.planned_minutes)
                : ''}
            </span>
          </div>
          <DayLine date={date} blocks={blocks} total={total} />
        </>
      )}
      {chips.length > 0 && (
        <ul className="flex flex-col gap-0.5" aria-label="Due and all day">
          {chips.slice(0, HEAD_CHIPS).map((chip) =>
            chip.kind === 'due' ? (
              <li key={`due-${chip.task.id}`}>
                <button
                  type="button"
                  onClick={() => onDue?.(chip.task)}
                  className="flex w-full min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-2xs font-medium text-ink transition-colors hover:bg-[var(--glass-fill-hover)]"
                  title={`Due: ${chip.task.title}`}
                  aria-label={`Due: ${chip.task.title}`}
                >
                  <Flag className="size-3 shrink-0 text-warn" aria-hidden />
                  <span className="truncate">{chip.task.title}</span>
                </button>
              </li>
            ) : (
              <li
                key={`${chip.event.calendar_id}-${chip.event.uid}`}
                className="truncate rounded-md px-1.5 py-0.5 text-2xs font-medium text-ink"
                style={eventTint(calendars.get(chip.event.calendar_id)?.color)}
                title={`${chip.event.title} · ${calendars.get(chip.event.calendar_id)?.name ?? ''}`}
              >
                {chip.event.title}
              </li>
            ),
          )}
          {more.length > 0 && (
            <li
              className="px-1.5 text-2xs text-muted"
              title={more
                .map((chip) => (chip.kind === 'due' ? `Due: ${chip.task.title}` : chip.event.title))
                .join('\n')}
            >
              +{more.length} more
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

/** The day at a glance: one piece per session, as wide as it is long, filled once it is done. */
export function DayLine({
  date,
  blocks,
  total,
}: {
  date: string
  blocks: ScheduledBlock[]
  total: PlanDay | undefined
}) {
  const pieces = blocks.filter(
    ({ block }) =>
      (block.status === 'scheduled' || block.status === 'completed') &&
      utcToLocal(block.start_at).date === date,
  )
  const label =
    total === undefined || total.planned_minutes === 0
      ? undefined
      : `${formatMinutes(total.planned_minutes)} planned, ${formatMinutes(total.done_minutes)} done`
  return (
    <div className="flex h-1 gap-0.5" title={label}>
      {label !== undefined && <span className="sr-only">{label}</span>}
      {pieces.length === 0 ? (
        <span className="h-full flex-1 rounded-full bg-[var(--glass-inset)]" />
      ) : (
        pieces.map(({ block, task }) => (
          <span
            key={block.id}
            className="h-full min-w-1 rounded-full"
            style={{
              flexGrow: blockMinutes(block),
              background: block.unconfirmed ? 'var(--warn)' : taskColour(task),
              opacity: block.status === 'completed' ? 1 : 0.4,
            }}
          />
        ))
      )}
    </div>
  )
}

export function taskColour(task: Pick<QuestTask, 'path'>): string {
  const root = questRootOf(task)
  return root === null ? 'var(--accent)' : rootColour(root)
}

/** A calendar's colour as a soft fill with a solid stripe, readable in both themes. */
function eventTint(color: string | undefined) {
  const tone = color ?? 'var(--muted)'
  return {
    background: `color-mix(in srgb, ${tone} 16%, transparent)`,
    boxShadow: `inset 3px 0 0 color-mix(in srgb, ${tone} 80%, transparent)`,
  }
}

const px = (minutes: number) => (minutes / 60) * HOUR_PX

type Placed = { id: number; at: { top: number; height: number } } & (
  | { kind: 'block'; item: ScheduledBlock }
  | { kind: 'event'; event: CalendarEvent }
)

function DayColumn({
  date,
  blocks,
  events = NONE,
  calendars = NO_CALENDARS,
  now,
  isToday,
  isPast,
  hours = DEFAULT_HOURS,
  drag = null,
  fit = null,
  busy = NONE,
  onSlot,
  onBlock,
  onBegin,
  onAnswer,
  onNudge,
}: GridProps & { date: string; now: Date; isToday: boolean; isPast: boolean }) {
  const placed: Placed[] = []
  for (const item of blocks) {
    const at = dayPlacement(item.block.start_at, item.block.end_at, date)
    if (at !== null) placed.push({ kind: 'block', id: item.block.id, item, at })
  }
  events.forEach((event, index) => {
    const at = dayPlacement(event.start_at, event.end_at, date)
    // Events get large negative ids so they share lanes with sessions without clashing.
    if (at !== null) placed.push({ kind: 'event', id: -(index + 1_000_000), event, at })
  })
  // Lanes go by the height drawn, so a very short session never hides the next one.
  const lanes = assignLanes(
    placed.map(({ id, at }) => ({
      id,
      top: at.top,
      height: Math.max(at.height, (MIN_BLOCK_PX / HOUR_PX) * 60),
    })),
  )
  const heading = dayHeading(date).full
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const gaps =
    fit === null ? [] : dayGaps(date, busy, hours, now).filter((gap) => gap.end - gap.start >= fit)
  const target = drag?.target?.date === date ? drag.target : null

  function clickSlot(event: React.MouseEvent<HTMLButtonElement>, hour: number) {
    const rect = event.currentTarget.getBoundingClientRect()
    const lower = rect.height > 0 && event.clientY - rect.top > rect.height / 2
    onSlot(date, timeOf(hour * 60 + (lower ? 30 : 0)))
  }

  /** Drawing a new session on empty time. A finger scrolls there instead, and taps to plan. */
  function draw(event: ReactPointerEvent<HTMLElement>) {
    if (onBegin === undefined || event.pointerType !== 'mouse' || fit !== null) return
    const column = event.currentTarget.closest('[data-day]')
    if (column === null) return
    const start = minutesAt(event.clientY - column.getBoundingClientRect().top, HOUR_PX)
    onBegin(event, {
      mode: 'create',
      item: null,
      label: 'New session',
      colour: 'var(--accent)',
      minutes: 15,
      anchor: { date, start },
    })
  }

  return (
    <div
      className={cn('relative border-l border-line/60', isToday && 'bg-accent/[0.04]')}
      style={{ height: HOUR_PX * 24 }}
      data-day={date}
      data-testid={`day-${date}`}
    >
      <Shade from={0} to={hours.from} />
      <Shade from={hours.to} to={24 * 60} />
      {(isPast || isToday) && <Shade from={0} to={isPast ? 24 * 60 : nowMinutes} />}

      {HOURS.map((hour) => (
        <button
          key={hour}
          type="button"
          className="relative block w-full border-t border-line/40 transition-colors hover:bg-[var(--glass-fill-hover)] focus-visible:z-[1] focus-visible:bg-[var(--glass-fill-hover)]"
          style={{ height: HOUR_PX }}
          aria-label={`Plan a session on ${heading} at ${timeOf(hour * 60)}`}
          onPointerDown={draw}
          onClick={(event) => clickSlot(event, hour)}
        />
      ))}

      {gaps.map((gap) => (
        <div
          key={gap.start}
          data-testid="free-time"
          aria-hidden
          className="plan-free pointer-events-none absolute inset-x-1 z-[3] rounded-xl px-2 py-1 text-2xs font-medium"
          style={{ top: px(gap.start) + 1, height: px(gap.end - gap.start) - 2 }}
        >
          Free {formatMinutes(gap.end - gap.start)}
        </div>
      ))}

      {placed.map((entry) => {
        const lane = lanes.get(entry.id) ?? { lane: 0, lanes: 1 }
        const width = 100 / lane.lanes
        const height = Math.max(px(entry.at.height), MIN_BLOCK_PX)
        const style = {
          top: px(entry.at.top),
          height,
          left: `calc(${lane.lane * width}% + 3px)`,
          width: `calc(${width}% - 6px)`,
        }
        if (entry.kind === 'event') {
          const look = calendars.get(entry.event.calendar_id)
          return (
            <div
              key={`e-${entry.event.calendar_id}-${entry.event.uid}-${entry.at.top}`}
              data-testid="cal-event"
              className="absolute z-[5] overflow-hidden rounded-lg py-1 pr-1.5 pl-2 text-xs text-ink/75"
              style={{ ...style, ...eventTint(look?.color) }}
              title={`${entry.event.title} · ${formatTimeRange(entry.event.start_at, entry.event.end_at)} · ${look?.name ?? 'Calendar'}`}
            >
              <span className="block truncate font-medium">{entry.event.title}</span>
              {height >= 40 && (
                <span className="block truncate text-2xs text-muted tabular-nums">
                  {formatTimeRange(entry.event.start_at, entry.event.end_at)}
                </span>
              )}
            </div>
          )
        }
        return (
          <SessionCard
            key={entry.item.block.id}
            item={entry.item}
            date={date}
            top={entry.at.top}
            height={height}
            style={style}
            held={drag?.item?.kind === 'block' && drag.item.blockId === entry.item.block.id}
            onBlock={onBlock}
            onBegin={onBegin}
            onAnswer={onAnswer}
            onNudge={onNudge}
          />
        )
      })}

      {isToday && (
        <div
          className="pointer-events-none absolute inset-x-0 z-[11] h-0.5 bg-accent"
          style={{ top: px(nowMinutes) }}
          data-testid="now-line"
          aria-hidden
        >
          <span className="absolute -top-[3px] -left-1 size-2 rounded-full bg-accent shadow-[0_0_10px_var(--accent)]" />
        </div>
      )}

      {drag !== null && target !== null && (
        <DropPreview drag={drag} target={target} busyNames={clashes(placed, drag, target)} />
      )}
    </div>
  )
}

function Shade({ from, to }: { from: number; to: number }) {
  if (to <= from) return null
  return (
    <div
      aria-hidden
      className="plan-shade pointer-events-none absolute inset-x-0"
      style={{ top: px(from), height: px(to - from) }}
    />
  )
}

/** What the drop would land on: sessions that hold time, and calendar events. */
function clashes(
  placed: Placed[],
  drag: PlanDrag,
  target: { start: number; minutes: number },
): string[] {
  return placed
    .filter((entry) => {
      if (entry.kind === 'block') {
        const { id, status } = entry.item.block
        if (status === 'cancelled' || status === 'missed') return false
        if (drag.item?.kind === 'block' && drag.item.blockId === id) return false
      }
      return (
        entry.at.top < target.start + target.minutes &&
        entry.at.top + entry.at.height > target.start
      )
    })
    .map((entry) => (entry.kind === 'block' ? entry.item.task.title : entry.event.title))
}

function DropPreview({
  drag,
  target,
  busyNames,
}: {
  drag: PlanDrag
  target: { start: number; minutes: number }
  busyNames: string[]
}) {
  return (
    <div
      className="plan-preview pointer-events-none absolute inset-x-[3px] z-[12] overflow-hidden rounded-xl px-2 py-1 text-xs text-ink"
      style={
        {
          '--tone': drag.colour,
          top: px(target.start),
          height: Math.max(px(target.minutes), MIN_BLOCK_PX),
        } as CSSProperties
      }
      data-testid="drop-preview"
      aria-hidden
    >
      <span className="block truncate font-semibold tabular-nums">
        {timeOf(target.start)}–{timeOf(target.start + target.minutes)}
        {drag.mode !== 'move' && (
          <span className="font-normal text-muted"> · {formatMinutes(target.minutes)}</span>
        )}
      </span>
      <span className="block truncate">{drag.label}</span>
      {busyNames.length > 0 && (
        <span className="flex items-center gap-1 text-warn">
          <Layers className="size-3 shrink-0" aria-hidden />
          <span className="truncate">Overlaps {busyNames[0]}</span>
        </span>
      )}
    </div>
  )
}

const NUDGES: Record<string, [number, number]> = {
  ArrowUp: [0, -15],
  ArrowDown: [0, 15],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

function SessionCard({
  item,
  date,
  top,
  height,
  style,
  held,
  onBlock,
  onBegin,
  onAnswer,
  onNudge,
}: {
  item: ScheduledBlock
  date: string
  top: number
  height: number
  style: CSSProperties
  held: boolean
  onBlock: (item: ScheduledBlock) => void
  onBegin?: GridProps['onBegin']
  onAnswer?: GridProps['onAnswer']
  onNudge?: GridProps['onNudge']
}) {
  const { block, task } = item
  const pending = block.id < 0
  const movable = onBegin !== undefined && block.status === 'scheduled' && !pending
  const startsHere = utcToLocal(block.start_at).date === date
  const endsHere = top + blockMinutes(block) <= 24 * 60
  const root = questRootOf(task)
  const colour = taskColour(task)
  const state = block.unconfirmed ? 'Unconfirmed' : BLOCK_STATUS_LABELS[block.status]
  const short = height < 40
  const answerable = block.unconfirmed && onAnswer !== undefined
  const answersBelow = answerable && height >= 72

  function lift(event: ReactPointerEvent<HTMLElement>, mode: 'move' | 'resize') {
    if (!movable) return
    onBegin?.(event, {
      mode,
      item: { kind: 'block', blockId: block.id },
      label: task.title,
      colour,
      minutes: blockMinutes(block),
      anchor: { date, start: top },
    })
  }

  function nudge(event: KeyboardEvent) {
    const by = NUDGES[event.key]
    if (!event.altKey || by === undefined || !movable || onNudge === undefined) return
    event.preventDefault()
    onNudge(item, by[0], by[1])
  }

  return (
    <div
      data-testid={`cal-block-${block.id}`}
      data-status={block.unconfirmed ? 'unconfirmed' : block.status}
      onPointerDown={(event) => startsHere && lift(event, 'move')}
      className={cn(
        'plan-session group absolute z-10 overflow-hidden rounded-xl text-xs',
        block.overlaps && 'plan-overlap',
        movable && startsHere && 'cursor-grab select-none [-webkit-touch-callout:none]',
        held && 'opacity-35',
        pending && 'animate-pulse',
      )}
      style={{ ...style, '--tone': colour } as CSSProperties}
      title={root === null ? task.title : `${task.title} · ${root.title}`}
    >
      <button
        type="button"
        disabled={pending}
        onClick={() => onBlock(item)}
        onKeyDown={nudge}
        aria-keyshortcuts={
          movable ? 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight' : undefined
        }
        className={cn(
          'absolute inset-0 flex cursor-[inherit] flex-col items-stretch rounded-[inherit] pr-1.5 pl-2.5 text-left',
          short ? 'justify-center' : 'pt-1.5',
        )}
        aria-label={`${task.title}, ${formatTimeRange(block.start_at, block.end_at)}, ${state}${block.overlaps ? ', overlaps another session' : ''}`}
      >
        <span className="flex items-start gap-1 [&>svg]:mt-0.5">
          {block.status === 'completed' && (
            <Check className="size-3 shrink-0 text-done" strokeWidth={3} aria-hidden />
          )}
          {block.overlaps && <Layers className="size-3 shrink-0 text-warn" aria-hidden />}
          <span className={cn('font-medium', height >= 66 ? 'line-clamp-2' : 'truncate')}>
            {task.title}
          </span>
        </span>
        {!short && (
          <span className="truncate text-2xs text-muted tabular-nums">
            {formatTimeRange(block.start_at, block.end_at)}
            {block.status === 'missed' && ' · Didn’t happen'}
          </span>
        )}
      </button>
      {answerable && (
        <div
          className={cn(
            'absolute right-1 bottom-1 flex gap-1',
            !answersBelow &&
              'rounded-full bg-[var(--glass-solid)] opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:hidden',
          )}
        >
          <AnswerButton
            label={`Session done: ${task.title}`}
            onClick={() => onAnswer?.(item, 'done')}
          >
            <Check className="size-3.5 text-done" strokeWidth={2.5} aria-hidden />
          </AnswerButton>
          <AnswerButton
            label={`Didn’t happen: ${task.title}`}
            onClick={() => onAnswer?.(item, 'missed')}
          >
            <X className="size-3.5 text-warn" strokeWidth={2.5} aria-hidden />
          </AnswerButton>
        </div>
      )}
      {movable && startsHere && endsHere && !answerable && (
        <span
          aria-hidden
          data-testid={`resize-${block.id}`}
          onPointerDown={(event) => {
            event.stopPropagation()
            lift(event, 'resize')
          }}
          className="absolute inset-x-0 bottom-0 flex h-2 cursor-ns-resize items-end justify-center pb-0.5"
        >
          <span className="h-0.5 w-6 rounded-full bg-[var(--tone)] opacity-0 transition-opacity group-hover:opacity-80 pointer-coarse:opacity-60" />
        </span>
      )}
    </div>
  )
}

function AnswerButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label.split(':')[0]}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}
      className="inline-flex size-6 items-center justify-center rounded-full bg-[var(--glass-fill-hover)] transition-colors hover:bg-[var(--glass-fill-active)] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
    >
      {children}
    </button>
  )
}
