import { Play } from 'lucide-react'
import { type MouseEvent, type ReactNode, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import '@/components/home/homeCards.css'
import { useMinute } from '@/components/focus/ClockMode'
import { enterFocusFullscreen } from '@/components/shell/useFullscreen'
import { Button } from '@/components/ui/button'
import type { ScheduledBlock } from '@/lib/api'
import {
  currentSession,
  DIAL,
  dialPoint,
  dialSessions,
  dialTicks,
  hourAt,
  hoursInto,
  labelledStarts,
  minutesUntil,
  type Span,
  sessionAt,
  sessionSpan,
  sunSpan,
  type Tick,
} from '@/lib/dayDial'
import { daylight } from '@/lib/daylight'
import { clockFace, type FocusEntryState, sessionTimerLink } from '@/lib/focus'
import { formatMinutes } from '@/lib/format'
import { formatTime } from '@/lib/timeBlocks'
import { cn, todayIso } from '@/lib/utils'

/** Ticks run from here (further in for a session or sleep) out to `TICK_OUT`. */
const TICK_IN = 108
const TICK_IN_FILLED = 101
const TICK_OUT = 125
const BEAD_AT = 113
const DOT_AT = 131
const LABEL_AT = 139
const HOURS_AT = 86
const HOURS = [0, 6, 12, 18]

type Night = { started_at: string; ended_at: string }

const point = (radius: number, hour: number) =>
  dialPoint(radius, hour).map((value) => value.toFixed(1)) as [string, string]

/** The sun by day, the moon by night, at the time it is now. */
function Bead({ hour, day }: { hour: number; day: boolean }) {
  const [x, y] = point(BEAD_AT, hour)
  return (
    <g className="dial-bead" data-day={day} transform={`translate(${x} ${y})`}>
      <circle r="13" />
      {day ? (
        <g strokeWidth="1.6" strokeLinecap="round">
          <circle r="3.2" className="dial-bead-mark" />
          {Array.from({ length: 8 }, (_, i) => (
            <path
              // biome-ignore lint/suspicious/noArrayIndexKey: eight fixed rays
              key={i}
              d="M0 -5.9V-7.6"
              transform={`rotate(${i * 45})`}
              className="dial-bead-mark"
            />
          ))}
        </g>
      ) : (
        <path
          className="dial-bead-mark"
          d="M5.4 1.7A5.8 5.8 0 1 1 -1.7 -5.4 4.6 4.6 0 0 0 5.4 1.7Z"
        />
      )}
    </g>
  )
}

/** The ring itself. It only draws: the pointer and the list beside it do the choosing. `bare` leaves
 * out the hours and the start times, which are too small to read on a phone. */
function Ring({
  ticks,
  sessions,
  spans,
  picked,
  sleep,
  now,
  bare,
}: {
  ticks: Tick[]
  sessions: ScheduledBlock[]
  spans: Span[]
  picked: number | null
  sleep: Span | null
  now: { hour: number; day: boolean } | null
  bare: boolean
}) {
  const starts = spans.map((span) => span.from).filter((hour) => hour >= 0 && hour < 24)
  const bedtime = sleep === null ? null : (sleep.from + 24) % 24
  const labels = labelledStarts(bedtime === null ? starts : [...starts, bedtime])
  return (
    <svg viewBox={`-34 -8 ${DIAL + 68} ${DIAL + 16}`} fill="none" aria-hidden="true">
      {ticks.map((tick, i) => {
        const filled = tick.kind === 'session' || tick.kind === 'sleep'
        const item = tick.kind === 'session' ? sessions[tick.index] : null
        const [x1, y1] = point(filled ? TICK_IN_FILLED : TICK_IN, tick.hour)
        const [x2, y2] = point(i % 24 === 0 ? TICK_OUT + 3 : TICK_OUT, tick.hour)
        return (
          <path
            key={tick.hour}
            d={`M${x1} ${y1}L${x2} ${y2}`}
            className="dial-tick"
            data-kind={tick.kind}
            data-status={item?.block.status}
            data-picked={tick.kind === 'session' && tick.index === picked}
          />
        )
      })}
      {(bare ? [] : HOURS).map((hour) => {
        const [x, y] = point(HOURS_AT, hour)
        return (
          <text key={hour} x={x} y={Number(y) + 4} textAnchor="middle" className="dial-hour">
            {hour}
          </text>
        )
      })}
      {(bare ? [] : starts).map((hour) => {
        const [x, y] = point(DOT_AT, hour)
        return <circle key={hour} cx={x} cy={y} r="2.5" className="dial-dot" />
      })}
      {(bare ? [] : labels).map((hour) => {
        const [x, y] = point(LABEL_AT, hour)
        const side = Number(x) - DIAL / 2
        return (
          <text
            key={hour}
            x={x}
            y={Number(y) + 4}
            textAnchor={side > 12 ? 'start' : side < -12 ? 'end' : 'middle'}
            className="dial-start"
          >
            {hourText(hour)}
          </text>
        )
      })}
      {now !== null && <Bead hour={now.hour} day={now.day} />}
    </svg>
  )
}

function hourText(hour: number): string {
  const minutes = Math.round(hour * 60) % (24 * 60)
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/** A session's state at the end of its row: how long it is until it is answered. */
function rowNote({ block }: ScheduledBlock): string {
  if (block.status === 'completed') return 'Done'
  if (block.status === 'missed') return 'Didn’t happen'
  if (block.unconfirmed) return 'To answer'
  return formatMinutes(block.minutes)
}

type Row = { id: string; hour: number; at: string; node: ReactNode }

/**
 * The day as a 24-hour ring, midnight at the top: a tick for each quarter of an hour, brighter
 * while it is light outside, blue where you slept and in your colour where a session is. The sun
 * (or the moon) travels round it with the time, which stands in the middle. Beside it, the session
 * that matters now with **Start**, which opens the timer for its length and marks it done when the
 * time is up, and the day's sessions with sunrise or sunset between them. Pressing a session, on
 * the ring or in the list, puts its name in the middle; pressing it again brings the time back.
 *
 * On another *As of* day it shows that day's sessions, with no sun, no time to go and no Start.
 *
 * `compact` is a phone's: a small ring beside what matters now. This week, further down, has the list.
 */
export function DayDial({
  day,
  sessions: blocks,
  night,
  from,
  date = null,
  compact = false,
  className,
}: {
  /** The day Home shows. */
  day: string
  /** That day's sessions; null while they load or when they could not. */
  sessions: ScheduledBlock[] | null
  /** The night before, when there is sleep data. */
  night: Night | null
  /** The page to come back to from the timer. */
  from: string
  /** The date, which is also the "As of" control. From lg it shows only on another day. */
  date?: ReactNode
  compact?: boolean
  className?: string
}) {
  const now = useMinute()
  const isToday = day === todayIso(now)
  const [pickedId, setPickedId] = useState<number | null>(null)
  const sun = useMemo(() => daylight(day), [day])
  const { sessions, spans, sleep, light, ticks } = useMemo(() => {
    const sessions = dialSessions(blocks ?? [])
    const spans = sessions.map((item) => sessionSpan(day, item))
    const sleep =
      night === null
        ? null
        : { from: hoursInto(day, night.started_at), to: hoursInto(day, night.ended_at) }
    const light = sunSpan(day, sun)
    return { sessions, spans, sleep, light, ticks: dialTicks(spans, sleep, light) }
  }, [blocks, day, night, sun])

  const picked = sessions.findIndex((item) => item.block.id === pickedId)
  const shown = picked === -1 ? null : sessions[picked]
  const pick = (index: number | null) => {
    const id = index === null ? null : sessions[index].block.id
    setPickedId((current) => (current === id ? null : id))
  }
  const hour = hoursInto(day, now)
  const isLight = light === null ? hour >= 7 && hour < 19 : hour >= light.from && hour < light.to
  const current = isToday ? currentSession(sessions, now) : null

  /** A press on the ring picks the session under it; anywhere else brings the time back. */
  function onRing(event: MouseEvent<HTMLButtonElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width === 0) return
    const at = hourAt(
      ((event.clientX - box.left) / box.width) * DIAL,
      ((event.clientY - box.top) / box.height) * DIAL,
    )
    pick(at.radius < 90 ? null : sessionAt(spans, at.hour))
  }

  const rows: Row[] = sessions.map((item, index) => {
    const over = isToday && spans[index].to <= hour
    return {
      id: `session-${item.block.id}`,
      hour: spans[index].from,
      at: formatTime(item.block.start_at),
      node: (
        <button
          type="button"
          aria-pressed={index === picked}
          onClick={() => pick(index)}
          className={cn(
            'dial-row w-full rounded-xl text-left [--tap:0px] hover:bg-[var(--quiet-fill)] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
            index === picked && 'bg-[var(--quiet-fill)]',
          )}
        >
          <time className="w-11 shrink-0 text-muted tabular-nums">
            {formatTime(item.block.start_at)}
          </time>
          <span className="dial-key" data-status={item.block.status} aria-hidden />
          <span className={cn('min-w-0 flex-1 truncate', over ? 'text-ink/65' : 'text-ink')}>
            {item.task.title}
          </span>
          <span
            className={cn('shrink-0 text-xs', item.block.unconfirmed ? 'text-warn' : 'text-muted')}
          >
            {rowNote(item)}
          </span>
        </button>
      ),
    }
  })
  if (sun !== null && light !== null) {
    // By day the sunset; before dawn the sunrise; after dark there is no more light to mark.
    const next = !isToday || (hour >= light.from && hour < light.to) ? 'sunset' : 'sunrise'
    if (!isToday || hour < light.to) {
      const at = next === 'sunset' ? sun.sunset : sun.sunrise
      rows.push({
        id: next,
        hour: hoursInto(day, at),
        at: formatTime(at.toISOString()),
        node: (
          <p className="dial-row text-muted">
            <time className="w-11 shrink-0 tabular-nums">{formatTime(at.toISOString())}</time>
            <span className="dial-key" data-status="sun" aria-hidden />
            {next === 'sunset' ? 'Sunset' : 'Sunrise'}
          </p>
        ),
      })
    }
  }
  rows.sort((a, b) => a.hour - b.hour)

  return (
    <section
      aria-label="Your day"
      className={cn(
        'hero-pane hero-pane-warm grid items-center',
        compact
          ? 'grid-cols-[8.75rem_minmax(0,1fr)] gap-3 py-3 pr-3.5 pl-2.5'
          : 'grid-cols-1 gap-5 p-4 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:gap-7 md:py-5 md:pr-6 md:pl-4 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-5 lg:py-4 lg:pr-5 lg:pl-3',
        className,
      )}
    >
      <div className="dial relative mx-auto w-full max-w-[25rem]">
        <Ring
          ticks={ticks}
          sessions={sessions}
          spans={spans}
          picked={picked === -1 ? null : picked}
          sleep={sleep}
          now={isToday ? { hour, day: isLight } : null}
          bare={compact}
        />
        {/* The ring answers a pointer; the list beside it is how the keyboard picks a session. */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          onClick={onRing}
          className="dial-press absolute cursor-pointer rounded-full"
        />
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="w-[38%] text-center" aria-live="polite">
            {shown === null ? (
              <time
                className={cn(
                  'font-display leading-none font-semibold text-ink tabular-nums',
                  compact ? 'text-[1.2rem]' : 'text-[clamp(1.5rem,11cqw,2.9rem)]',
                )}
              >
                {clockFace(now).time}
              </time>
            ) : (
              <>
                <p className="line-clamp-3 font-display text-sm leading-tight font-semibold text-balance text-ink">
                  {shown.task.title}
                </p>
                <p className="mt-1 text-xs text-muted tabular-nums">
                  {formatTime(shown.block.start_at)}–{formatTime(shown.block.end_at)}
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      <div
        className={cn(
          'flex min-w-0 flex-col self-stretch lg:justify-center',
          compact && 'justify-center',
        )}
      >
        {/* From lg the month beside it has the date, so it is named only for another day. */}
        {!compact && (
          <div
            className={cn(
              'flex min-h-9',
              isToday ? 'lg:hidden' : 'lg:absolute lg:top-4 lg:right-5 lg:min-h-0',
            )}
          >
            {date}
          </div>
        )}
        {/* What comes next keeps one height, so the list under it never moves. */}
        <div
          className={cn('flex flex-col items-start', !compact && 'mt-4 min-h-[7.25rem] lg:mt-0')}
        >
          {isToday && blocks !== null && (
            <Next current={current} now={now} from={from} compact={compact} />
          )}
          {!isToday && (
            <p
              className={cn(
                'font-display font-semibold text-ink',
                compact ? 'text-base leading-tight' : 'text-xl',
              )}
            >
              {sessions.length === 0 ? 'No sessions on this day' : 'Sessions on this day'}
            </p>
          )}
        </div>
        {!compact && (
          <ul
            aria-label="Sessions"
            className="scroll-fade -mx-2 mt-2 max-h-56 min-h-0 flex-1 overflow-y-auto pb-4 sm:max-h-none sm:basis-0 lg:max-h-[9.5rem] lg:flex-none lg:pb-0"
          >
            {rows.map((row) => (
              <li key={row.id}>{row.node}</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

/** The session running now or the next one, with Start; or that nothing else is planned. */
function Next({
  current,
  now,
  from,
  compact,
}: {
  current: ReturnType<typeof currentSession>
  now: Date
  from: string
  compact: boolean
}) {
  if (current === null)
    return (
      <>
        <p className="text-sm text-muted">Nothing else planned</p>
        <p
          className={cn(
            'mt-0.5 font-display font-semibold text-ink',
            compact ? 'text-base leading-tight' : 'text-xl',
          )}
        >
          The rest of the day is yours
        </p>
      </>
    )
  const { block, task } = current.item
  // A session already under way is timed for what is left of it.
  const length = current.running ? minutesUntil(now, block.end_at) : block.minutes
  return (
    <>
      <p className="text-sm text-muted">
        {current.running
          ? `Now, until ${formatTime(block.end_at)}`
          : `Next, in ${formatMinutes(minutesUntil(now, block.start_at))}`}
      </p>
      <p
        className={cn(
          'mt-0.5 w-full font-display font-semibold text-ink',
          compact ? 'mb-2.5 line-clamp-2 text-base leading-tight' : 'mb-3 truncate text-xl',
        )}
        title={task.title}
      >
        {task.title}
      </p>
      <div className="flex items-center gap-3">
        <Button asChild className={cn('shrink-0 whitespace-nowrap', compact && 'h-11')}>
          <Link
            to={sessionTimerLink(block.id, task.title, length)}
            state={{ from } satisfies FocusEntryState}
            onClick={enterFocusFullscreen}
            title="Opens the timer. The session is marked done when the time is up"
          >
            <Play className="size-4 fill-current" aria-hidden />
            Start {formatMinutes(length)}
          </Link>
        </Button>
        <span className="text-sm whitespace-nowrap text-muted max-[23.5rem]:hidden">
          {current.running ? 'left' : `at ${formatTime(block.start_at)}`}
        </span>
      </div>
    </>
  )
}
