import { GripVertical, Layers } from 'lucide-react'
import { type DragEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from 'react'

import type { CalendarEvent, ScheduledBlock } from '@/lib/api'
import { DRAG_TYPE, type DragItem, decodeDrag, encodeDrag, minutesAt, timeOf } from '@/lib/planDrag'
import { questRootOf, rootColour } from '@/lib/quests'
import {
  assignLanes,
  BLOCK_STATUS_LABELS,
  dayPlacement,
  formatTimeRange,
  weekDays,
} from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

export const HOUR_PX = 48
const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
const ALL_DAY_SHOWN = 2

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

function dayHeading(date: string): { weekday: string; day: string; full: string } {
  const [year, month, day] = date.split('-').map(Number)
  const value = new Date(year, month - 1, day)
  return {
    weekday: value.toLocaleDateString('en-GB', { weekday: 'short' }),
    day: String(day),
    full: value.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
  }
}

export type CalendarLook = { name: string; color: string }

/** What is being dragged over the grid, so the column can draw where it will land. */
export type DragPreview = { label: string; minutes: number }

/**
 * Monday–Sunday × 24 hours. Sessions are drawn where they fall in local time; overlaps come
 * from the API's `overlaps` flag (lanes only keep them readable). Google Calendar events sit
 * behind them, muted, in their calendar's colour; all-day events are listed under the day.
 *
 * Empty hours are buttons that plan a session there (the lower half starts at :30). Tasks from
 * the tray and planned sessions can be dropped on a day, snapped to 15 minutes.
 *
 * Stacking, low to high: events, sessions, the now line, the drop preview, the hour column, the
 * day headers, the corner. The headers must sit above everything that scrolls under them.
 */
export function PlanGrid({
  monday,
  blocks,
  events = [],
  calendars = new Map(),
  today,
  showCancelled,
  preview = null,
  onSlot,
  onBlock,
  onDrop,
  onDragBlock,
  onDragEnd,
}: {
  monday: string
  blocks: ScheduledBlock[]
  events?: CalendarEvent[]
  calendars?: Map<number, CalendarLook>
  today: string
  showCancelled: boolean
  preview?: DragPreview | null
  onSlot: (date: string, time: string) => void
  onBlock: (item: ScheduledBlock) => void
  onDrop?: (date: string, minutes: number, item: DragItem) => void
  onDragBlock?: (item: ScheduledBlock) => void
  onDragEnd?: () => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const todayHeader = useRef<HTMLDivElement>(null)
  const days = weekDays(monday)
  const visible = useMemo(
    () => blocks.filter((item) => showCancelled || item.block.status !== 'cancelled'),
    [blocks, showCancelled],
  )
  const timed = useMemo(() => events.filter((event) => !event.all_day), [events])
  const allDay = useMemo(() => events.filter((event) => event.all_day), [events])

  // Open near the current time (another week: its first session, else 8:00), and on narrow
  // screens with today's column in view. Runs again when the week changes.
  const firstHour = useMemo(() => {
    const hours = visible.map((item) => new Date(item.block.start_at).getHours())
    return hours.length === 0 ? 8 : Math.min(...hours)
  }, [visible])
  const thisWeek = days.includes(today)
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll once per week shown, not on every change
  useEffect(() => {
    const element = scroller.current
    if (element === null) return
    const hour = thisWeek ? new Date().getHours() : firstHour
    element.scrollTop = Math.max(0, (hour - 1) * HOUR_PX - 12)
    const header = todayHeader.current
    if (header !== null && element.scrollWidth > element.clientWidth) {
      element.scrollLeft = Math.max(0, header.offsetLeft - 56)
    }
  }, [monday])

  const now = new Date()
  const nowMinutes = now.getHours() * 60 + now.getMinutes()

  return (
    <div className="glass glass-panel relative overflow-hidden rounded-card">
      <div
        ref={scroller}
        className="relative max-h-[70svh] overflow-auto overscroll-contain"
        data-testid="plan-grid"
      >
        <div className="grid min-w-[760px] grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
          <div className="sticky top-0 left-0 z-40 border-b border-line/70 bg-[var(--glass-solid)] backdrop-blur-xl" />
          {days.map((date) => {
            const heading = dayHeading(date)
            const isToday = date === today
            const dayEvents = allDay.filter((event) => touchesDay(event, date))
            return (
              <div
                key={date}
                ref={isToday ? todayHeader : undefined}
                data-testid={`day-head-${date}`}
                className="sticky top-0 z-30 flex flex-col gap-1 border-b border-l border-line/70 bg-[var(--glass-solid)] px-1.5 py-2 text-center backdrop-blur-xl"
              >
                <span className="sr-only">{heading.full}</span>
                <p
                  className={cn('text-xs', isToday ? 'font-semibold text-accent' : 'text-muted')}
                  aria-hidden
                >
                  {heading.weekday}
                </p>
                <p
                  className={cn(
                    'mx-auto flex size-8 items-center justify-center rounded-full text-base font-semibold tabular-nums',
                    isToday ? 'bg-accent text-surface' : 'text-ink',
                  )}
                  aria-hidden
                >
                  {heading.day}
                </p>
                {dayEvents.length > 0 && (
                  <ul className="flex flex-col gap-0.5 text-left" aria-label="All day">
                    {dayEvents.slice(0, ALL_DAY_SHOWN).map((event) => (
                      <li
                        key={`${event.calendar_id}-${event.uid}`}
                        className="truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium text-ink"
                        style={eventTint(calendars.get(event.calendar_id)?.color)}
                        title={`${event.title} · ${calendars.get(event.calendar_id)?.name ?? ''}`}
                      >
                        {event.title}
                      </li>
                    ))}
                    {dayEvents.length > ALL_DAY_SHOWN && (
                      <li
                        className="px-1.5 text-[11px] text-muted"
                        title={dayEvents
                          .slice(ALL_DAY_SHOWN)
                          .map((event) => event.title)
                          .join('\n')}
                      >
                        +{dayEvents.length - ALL_DAY_SHOWN} more
                      </li>
                    )}
                  </ul>
                )}
              </div>
            )
          })}

          <div className="sticky left-0 z-20 bg-[var(--glass-solid)] backdrop-blur-xl">
            {HOURS.map((hour) => (
              <div
                key={hour}
                className="relative pr-2 text-right text-[11px] tabular-nums text-muted"
                style={{ height: HOUR_PX }}
              >
                {hour > 0 && <span className="absolute -top-2 right-2">{hourLabel(hour)}</span>}
              </div>
            ))}
          </div>

          {days.map((date) => (
            <DayColumn
              key={date}
              date={date}
              blocks={visible}
              events={timed}
              calendars={calendars}
              isToday={date === today}
              nowMinutes={nowMinutes}
              preview={preview}
              onSlot={onSlot}
              onBlock={onBlock}
              onDrop={onDrop}
              onDragBlock={onDragBlock}
              onDragEnd={onDragEnd}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function touchesDay(event: CalendarEvent, date: string): boolean {
  return dayPlacement(event.start_at, event.end_at, date) !== null
}

/** A calendar's colour as a soft fill with a solid stripe, readable in both themes. */
function eventTint(color: string | undefined) {
  const tone = color ?? 'var(--muted)'
  return {
    background: `color-mix(in srgb, ${tone} 18%, transparent)`,
    boxShadow: `inset 3px 0 0 ${tone}`,
  }
}

type Placed =
  | { kind: 'block'; id: number; item: ScheduledBlock; at: { top: number; height: number } }
  | { kind: 'event'; id: number; event: CalendarEvent; at: { top: number; height: number } }

function DayColumn({
  date,
  blocks,
  events,
  calendars,
  isToday,
  nowMinutes,
  preview,
  onSlot,
  onBlock,
  onDrop,
  onDragBlock,
  onDragEnd,
}: {
  date: string
  blocks: ScheduledBlock[]
  events: CalendarEvent[]
  calendars: Map<number, CalendarLook>
  isToday: boolean
  nowMinutes: number
  preview: DragPreview | null
  onSlot: (date: string, time: string) => void
  onBlock: (item: ScheduledBlock) => void
  onDrop?: (date: string, minutes: number, item: DragItem) => void
  onDragBlock?: (item: ScheduledBlock) => void
  onDragEnd?: () => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const placed: Placed[] = []
  for (const item of blocks) {
    const at = dayPlacement(item.block.start_at, item.block.end_at, date)
    if (at !== null) placed.push({ kind: 'block', id: item.block.id, item, at })
  }
  events.forEach((event, index) => {
    const at = dayPlacement(event.start_at, event.end_at, date)
    // Events get negative ids so they share lanes with sessions without clashing.
    if (at !== null) placed.push({ kind: 'event', id: -(index + 1), event, at })
  })
  const lanes = assignLanes(placed.map(({ id, at }) => ({ id, ...at })))
  const heading = dayHeading(date).full

  function clickSlot(event: MouseEvent<HTMLButtonElement>, hour: number) {
    const rect = event.currentTarget.getBoundingClientRect()
    const lower = rect.height > 0 && event.clientY - rect.top > rect.height / 2
    onSlot(date, `${String(hour).padStart(2, '0')}:${lower ? '30' : '00'}`)
  }

  function pointerMinutes(event: DragEvent<HTMLDivElement>): number {
    const rect = event.currentTarget.getBoundingClientRect()
    return minutesAt(event.clientY - rect.top, HOUR_PX)
  }

  function dragOver(event: DragEvent<HTMLDivElement>) {
    if (onDrop === undefined || !event.dataTransfer.types.includes(DRAG_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setHover(pointerMinutes(event))
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    setHover(null)
    if (onDrop === undefined) return
    const item = decodeDrag(event.dataTransfer.getData(DRAG_TYPE))
    if (item === null) return
    event.preventDefault()
    onDrop(date, pointerMinutes(event), item)
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: drop target only; every action here also has a button (slots, Schedule)
    <div
      className={cn('relative border-l border-line/70', isToday && 'bg-accent/[0.05]')}
      style={{ height: HOUR_PX * 24 }}
      data-day={date}
      data-testid={`day-${date}`}
      onDragOver={dragOver}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHover(null)
      }}
      onDrop={drop}
    >
      {HOURS.map((hour) => (
        <button
          key={hour}
          type="button"
          className="block w-full border-t border-line/50 transition-colors hover:bg-[var(--glass-fill-hover)] focus-visible:bg-[var(--glass-fill-hover)] focus-visible:outline-offset-[-2px]"
          style={{ height: HOUR_PX }}
          aria-label={`Plan a session on ${heading} at ${hourLabel(hour)}`}
          onClick={(event) => clickSlot(event, hour)}
        />
      ))}

      {isToday && (
        <div
          className="pointer-events-none absolute inset-x-0 z-[11] h-0.5 bg-accent"
          style={{ top: (nowMinutes / 60) * HOUR_PX }}
          aria-hidden
        >
          <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-accent" />
        </div>
      )}

      {hover !== null && preview !== null && (
        <div
          className="pointer-events-none absolute inset-x-1 z-[12] rounded-lg border-2 border-dashed border-accent bg-accent/15 px-1.5 py-1 text-xs font-medium text-ink"
          style={{
            top: (hover / 60) * HOUR_PX,
            height: Math.max((Math.min(preview.minutes, 24 * 60 - hover) / 60) * HOUR_PX, 22),
          }}
          data-testid="drop-preview"
          aria-hidden
        >
          <span className="tabular-nums">{timeOf(hover)}</span>{' '}
          <span className="text-muted">{preview.label}</span>
        </div>
      )}

      {placed.map((entry) => {
        const lane = lanes.get(entry.id) ?? { lane: 0, lanes: 1 }
        const width = 100 / lane.lanes
        const height = Math.max((entry.at.height / 60) * HOUR_PX, 22)
        const style = {
          top: (entry.at.top / 60) * HOUR_PX,
          height,
          left: `calc(${lane.lane * width}% + 2px)`,
          width: `calc(${width}% - 4px)`,
        }
        if (entry.kind === 'event') {
          const look = calendars.get(entry.event.calendar_id)
          return (
            <div
              key={`e-${entry.event.calendar_id}-${entry.event.uid}-${entry.at.top}`}
              data-testid="cal-event"
              className="pointer-events-none absolute z-[5] overflow-hidden rounded-lg px-1.5 py-1 text-xs text-ink/80"
              style={{ ...style, ...eventTint(look?.color) }}
              title={`${entry.event.title} · ${look?.name ?? 'Calendar'}`}
            >
              <span className="block truncate font-medium">{entry.event.title}</span>
              {height >= 40 && (
                <span className="block truncate tabular-nums text-muted">
                  {formatTimeRange(entry.event.start_at, entry.event.end_at)}
                </span>
              )}
            </div>
          )
        }
        const { item } = entry
        const { block, task } = item
        const short = height < 40
        const state = block.unconfirmed ? 'Unconfirmed' : BLOCK_STATUS_LABELS[block.status]
        const movable = onDrop !== undefined && block.status === 'scheduled'
        const root = questRootOf(task)
        const tinted = root !== null && block.status === 'scheduled' && !block.unconfirmed
        return (
          <button
            key={block.id}
            type="button"
            data-testid={`cal-block-${block.id}`}
            data-status={block.status}
            draggable={movable}
            onDragStart={(event) => {
              if (!movable) return
              event.dataTransfer.setData(
                DRAG_TYPE,
                encodeDrag({ kind: 'block', blockId: block.id }),
              )
              event.dataTransfer.effectAllowed = 'move'
              onDragBlock?.(item)
            }}
            onDragEnd={() => onDragEnd?.()}
            onClick={() => onBlock(item)}
            className={cn(
              'group absolute z-10 overflow-hidden rounded-lg border px-1.5 py-1 text-left text-xs shadow-sm transition-[background-color,box-shadow,opacity]',
              block.status === 'scheduled' &&
                !block.unconfirmed &&
                'border-accent/40 border-l-4 border-l-accent bg-[var(--glass-solid)] text-ink hover:shadow-md',
              block.unconfirmed &&
                'border-warn/50 border-l-4 border-l-warn bg-[color-mix(in_srgb,var(--warn)_14%,var(--glass-solid))] text-ink',
              block.status === 'completed' &&
                'border-line bg-[var(--glass-inset)] text-muted hover:text-ink',
              block.status === 'cancelled' &&
                'border-dashed border-line bg-transparent text-muted line-through',
              block.status === 'missed' && 'border-dashed border-warn/50 bg-transparent text-muted',
              block.overlaps && 'ring-2 ring-warn/60',
              movable && 'cursor-grab active:cursor-grabbing',
            )}
            style={tinted ? { ...style, borderLeftColor: rootColour(root) } : style}
            title={root === null ? undefined : `${task.title} · ${root.title}`}
            aria-label={`${task.title}, ${formatTimeRange(block.start_at, block.end_at)}, ${state}${block.overlaps ? ', overlaps another session' : ''}`}
          >
            <span className={cn('flex items-center gap-1', short && 'truncate')}>
              {block.overlaps && <Layers className="size-3 shrink-0 text-warn" aria-hidden />}
              <span className="truncate font-medium">{task.title}</span>
              {movable && (
                <GripVertical
                  className="ml-auto size-3 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
                  aria-hidden
                />
              )}
            </span>
            {!short && (
              <span className="block truncate tabular-nums text-muted">
                {formatTimeRange(block.start_at, block.end_at)}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
