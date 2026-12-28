import {
  ArrowUpRight,
  BedDouble,
  CalendarClock,
  CircleCheckBig,
  Clapperboard,
  type LucideIcon,
  Repeat,
  Smartphone,
} from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { StatusIcon } from '@/components/habits/StatusIcon'
import { type DayDetail, getDay } from '@/lib/api'
import { relativeDay, screenMinutes } from '@/lib/calendar'
import { shortDay } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { DAY_STATUS_LABEL } from '@/lib/habits'
import { viewKey } from '@/lib/pageViews'
import { formatClock } from '@/lib/sleep'
import { BLOCK_STATUS_LABELS, formatTimeRange } from '@/lib/timeBlocks'
import { cn, todayIso } from '@/lib/utils'
import { keepView, peekView } from '@/lib/viewCache'

const SCREEN_PARTS = [
  { key: 'screen_good', name: 'Good', className: 'bg-data-good' },
  { key: 'screen_neutral', name: 'Neutral', className: 'bg-data-neutral' },
  { key: 'screen_bad', name: 'Bad', className: 'bg-data-bad' },
] as const

/** One part of the day: its page (opened on that day), its figure, and what is behind it. */
function Part({
  icon: Icon,
  tone,
  title,
  to,
  day,
  figure,
  children,
}: {
  icon: LucideIcon
  tone: string
  title: string
  to: string
  day: string
  figure?: string
  children?: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 text-sm font-semibold">
          <Link
            to={{ pathname: to, search: day === todayIso() ? '' : `?on=${day}` }}
            className="group inline-flex items-center gap-2 rounded-lg text-ink hover:text-accent focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
          >
            <Icon className={cn('size-4 shrink-0', tone)} aria-hidden />
            {title}
            <ArrowUpRight
              className="size-3.5 text-muted motion-safe:transition-colors group-hover:text-accent"
              aria-hidden
            />
          </Link>
        </h3>
        {figure !== undefined && (
          <span className="shrink-0 text-sm font-medium text-ink tabular-nums">{figure}</span>
        )}
      </div>
      {children}
    </section>
  )
}

function Names({ label, names }: { label?: string; names: string[] }) {
  if (names.length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      {label !== undefined && <p className="text-xs text-muted">{label}</p>}
      <ul className="flex flex-col gap-1 text-sm text-ink">
        {names.map((name, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: names can repeat and are never reordered
          <li key={index} className="break-words">
            {name}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The chosen day beside the calendar: only the parts that hold something that day (sessions,
 * habits, sleep, screen time, tasks, titles), each heading a way into its page on that day, and
 * a button that shows the page behind the calendar (`place`) as of it.
 */
export function DayPanel({
  day,
  place,
  onShow,
}: {
  day: string
  place: string
  onShow: () => void
}) {
  const today = todayIso()
  const [loaded, setLoaded] = useState<DayDetail | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const detail = loaded?.figures.day === day ? loaded : peekView<DayDetail>(viewKey.day(day))

  useEffect(() => {
    let cancelled = false
    // Stepping quickly over days with the arrow keys reads only the day you stop on.
    const timer = window.setTimeout(() => {
      getDay(day)
        .then((next) => {
          keepView(viewKey.day(day), next)
          if (cancelled) return
          setLoaded(next)
          setFailed(null)
        })
        .catch(() => {
          if (!cancelled) setFailed(day)
        })
    }, 80)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [day])

  return (
    <aside aria-label="Chosen day" className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex flex-col gap-0.5">
        <p className="text-xs text-muted">{relativeDay(day, today)}</p>
        <h2 className="font-display text-xl font-semibold text-ink">{shortDay(day)}</h2>
      </header>
      <div className="flex min-h-0 flex-1 flex-col cal-scroll gap-5 lg:overflow-y-auto">
        {detail !== null ? (
          <Parts day={day} detail={detail} ahead={day > today} />
        ) : (
          <p className="text-sm text-muted" role="status">
            {failed === day ? 'Couldn’t load this day. Is Atlas running?' : 'Loading…'}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onShow}
        className="press inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-[var(--quiet-fill)] px-4 text-sm font-medium text-ink hover:bg-[var(--quiet-fill-hover)] focus-visible:outline-none"
      >
        {day === today ? `Show ${place} for today` : `Show ${place} on this day`}
      </button>
    </aside>
  )
}

function Parts({ day, detail, ahead }: { day: string; detail: DayDetail; ahead: boolean }) {
  const { figures } = detail
  const screen = screenMinutes(figures)
  const hasTasks =
    detail.tasks_completed.length + detail.tasks_due.length + detail.milestones_completed.length > 0
  const empty =
    detail.sessions.length === 0 &&
    detail.habits.length === 0 &&
    figures.sleep_minutes === null &&
    screen === 0 &&
    !hasTasks &&
    detail.titles_finished.length === 0
  if (empty)
    return (
      <p className="text-sm text-muted">
        {ahead ? 'Nothing planned for this day yet.' : 'Nothing recorded on this day.'}
      </p>
    )
  return (
    <>
      {detail.sessions.length > 0 && (
        <Part
          icon={CalendarClock}
          tone="text-accent"
          title="Sessions"
          to="/quests/plan"
          day={day}
          figure={
            figures.sessions_total > 0
              ? `${figures.sessions_kept} of ${detail.sessions.length} done`
              : `${figures.sessions_planned} planned`
          }
        >
          <ul className="flex flex-col gap-2">
            {detail.sessions.map(({ block, title }) => (
              <li key={block.id} className="flex flex-col">
                <span className="truncate text-sm text-ink">{title}</span>
                <span className="text-xs text-muted tabular-nums">
                  {formatTimeRange(block.start_at, block.end_at)} ·{' '}
                  {block.unconfirmed ? 'To confirm' : BLOCK_STATUS_LABELS[block.status]}
                </span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {detail.habits.length > 0 && (
        <Part
          icon={Repeat}
          tone="text-accent"
          title="Habits"
          to="/habits"
          day={day}
          figure={`${figures.habits_done} of ${figures.habits_total}`}
        >
          <ul className="flex flex-col gap-1.5">
            {detail.habits.map((habit) => (
              <li key={habit.slug} className="flex min-w-0 items-center gap-2 text-sm text-ink">
                {/* No figure here for a partial ring, so in progress is an empty circle too. */}
                <StatusIcon status={habit.status === 'in_progress' ? 'open' : habit.status} small />
                <span className="truncate">{habit.name}</span>
                <span className="sr-only">{DAY_STATUS_LABEL[habit.status]}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {figures.sleep_minutes !== null && (
        <Part
          icon={BedDouble}
          tone="text-blue"
          title="Sleep"
          to="/prism/sleep"
          day={day}
          figure={formatMinutes(figures.sleep_minutes)}
        >
          <p className="text-xs text-muted tabular-nums">
            In bed {formatClock(detail.bed_offset)}, up {formatClock(detail.wake_offset)}
          </p>
        </Part>
      )}
      {screen > 0 && (
        <Part
          icon={Smartphone}
          tone="text-cyan"
          title="Screen time"
          to="/prism/screen-time"
          day={day}
          figure={formatMinutes(screen)}
        >
          <span className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
            {SCREEN_PARTS.filter((part) => figures[part.key] > 0).map((part) => (
              <span
                key={part.key}
                className={part.className}
                style={{ width: `${(figures[part.key] / screen) * 100}%` }}
              />
            ))}
          </span>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
            {SCREEN_PARTS.filter((part) => figures[part.key] > 0).map((part) => (
              <li key={part.key} className="flex items-center gap-1.5 tabular-nums">
                <span className={cn('size-2 rounded-full', part.className)} aria-hidden />
                {part.name} {formatMinutes(figures[part.key])}
              </li>
            ))}
          </ul>
        </Part>
      )}
      {hasTasks && (
        <Part icon={CircleCheckBig} tone="text-accent" title="Tasks" to="/quests" day={day}>
          <Names label="Done" names={detail.tasks_completed} />
          <Names label="Milestones reached" names={detail.milestones_completed} />
          <Names label="Due" names={detail.tasks_due} />
        </Part>
      )}
      {detail.titles_finished.length > 0 && (
        <Part icon={Clapperboard} tone="text-accent" title="Finished" to="/library" day={day}>
          <Names names={detail.titles_finished.map((title) => title.name)} />
        </Part>
      )}
    </>
  )
}
