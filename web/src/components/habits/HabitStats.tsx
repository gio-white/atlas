import { ArrowDownRight, ArrowUpRight, ChartNoAxesColumn, Minus } from 'lucide-react'
import type { ReactNode } from 'react'

import { Glass } from '@/components/glass/Glass'
import type { HabitsSpanView } from '@/lib/api'
import { parseIsoDate } from '@/lib/dates'
import { DAY_STATUS_LABEL, shortDay } from '@/lib/habits'
import {
  BAR_TONE,
  type BarTone,
  habitsStats,
  PACE_LABEL,
  percent,
  SPAN_WORD,
  weekBands,
} from '@/lib/habitsPage'
import { cn } from '@/lib/utils'

/** A day's column when the page shows one habit: its bar's colour. */
/** The Month view's week tints, as on the calendar. */
const BAND_TINT = ['bg-accent-strong/[0.08]', 'bg-cyan-strong/[0.07]']

const COLUMN_TONE: Record<BarTone, string> = {
  done: 'bg-data-good',
  partial: 'bg-accent-strong',
  open: 'bg-accent-strong/40',
  missed: 'bg-data-bad/60',
  waiting: 'bg-data-neutral/50',
  frozen: 'bg-blue-strong/45',
  blank: 'bg-data-neutral/25',
  scheduled: 'bg-line',
  off: 'bg-transparent',
}

/**
 * Completion stats under the calendar, for the week or month shown. With no habit picked they
 * are across every active habit: Habits kept against the week or month before, check-ins against
 * the targets, how many habits are on track, the longest streak, Kept over the last 4 weeks, each
 * day's share done, and the last 8 weeks or 6 months. With a habit picked, the same figures for
 * that habit. In the Month view the days chart takes the full width, its weeks tinted.
 */
export function HabitStats({
  view,
  slug,
  today,
}: {
  view: HabitsSpanView
  slug: string | null
  today: string
}) {
  const stats = habitsStats(view, slug)
  const scope = stats.row === null ? 'All habits' : stats.row.habit.name
  const target = stats.row?.target ?? null
  const month = view.span === 'month'
  const word = SPAN_WORD[view.span]
  const bands = weekBands(view.days.map((item) => item.day))
  return (
    <Glass
      as="section"
      variant="panel"
      radius={20}
      aria-labelledby="habits-stats"
      className="relative flex min-w-0 flex-col gap-4 rounded-[20px] p-4 md:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="habits-stats"
          className="flex shrink-0 items-center gap-2 text-base font-semibold text-ink"
        >
          <ChartNoAxesColumn className="size-5 shrink-0 text-accent" aria-hidden />
          Completion stats
        </h2>
        <p
          className="min-w-0 truncate font-mono text-xs text-muted"
          title={`${word.this} · ${scope}`}
        >
          {word.this} · {scope}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Tile label={`Kept ${word.this.toLowerCase()}`}>
          <Figure>{percent(stats.kept.share)}</Figure>
          <Delta delta={stats.delta} last={word.last} />
        </Tile>
        <Tile label="Check-ins">
          <Figure>
            {stats.checkIns.done}
            <span className="text-muted"> / {stats.checkIns.target}</span>
          </Figure>
          <Note>{stats.checkIns.left} still possible</Note>
        </Tile>
        {stats.onTrack !== null ? (
          <Tile label="On track">
            <Figure>
              {stats.onTrack.count}
              <span className="text-muted"> / {stats.onTrack.of}</span>
            </Figure>
            <Note>habits kept or on pace</Note>
          </Tile>
        ) : (
          <Tile label="Pace">
            <Figure className={target?.pace === 'behind' ? 'text-accent' : undefined}>
              {target === null ? '—' : PACE_LABEL[target.pace]}
            </Figure>
            <Note>
              {target === null
                ? `Nothing due ${word.this.toLowerCase()}`
                : target.pace === 'kept'
                  ? 'Target reached'
                  : `${target.expected} expected by now`}
            </Note>
          </Tile>
        )}
        <Tile label={stats.row === null ? 'Longest streak' : 'Current streak'}>
          <Figure className="text-accent">{stats.streak?.figure ?? '—'}</Figure>
          <Note>
            {stats.row === null
              ? (stats.streak?.note ?? 'No streak yet')
              : `Best ${stats.bestStreak}`}
          </Note>
        </Tile>
        <Tile label="Kept, last 4 weeks" className="col-span-2 md:col-span-1">
          <Figure>{percent(stats.fourWeeks.share)}</Figure>
          <Note>
            {stats.fourWeeks.target === 0
              ? 'Nothing judged yet'
              : `${stats.fourWeeks.done} of ${stats.fourWeeks.target} kept`}
          </Note>
        </Tile>
      </div>

      <div
        className={cn(
          'grid gap-3 motion-safe:transition-[grid-template-columns] motion-safe:duration-500',
          month ? 'md:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)]' : 'md:grid-cols-2',
        )}
      >
        <Chart
          title="Each day"
          caption={stats.row === null ? 'Share of habits done' : 'This habit, day by day'}
          dense={month}
          bars={stats.days.map((item, index) => {
            const tone = item.status === null ? null : BAR_TONE[item.status]
            const height =
              item.status === null ? item.share : tone === 'off' ? 0 : tone === 'done' ? 1 : 0.35
            const date = parseIsoDate(item.day)
            return {
              key: item.day,
              label: month
                ? date.getDay() === 1 || index === 0
                  ? String(date.getDate())
                  : ''
                : date.toLocaleDateString('en-GB', { weekday: 'short' }),
              height,
              strong: item.day === today,
              tone: tone === null ? undefined : COLUMN_TONE[tone],
              band: month ? BAND_TINT[bands[index] % 2] : undefined,
              title:
                item.status === null
                  ? `${shortDay(item.day)}: ${percent(item.share)} done`
                  : `${shortDay(item.day)}: ${DAY_STATUS_LABEL[item.status]}`,
              value: item.status === null && !month ? percent(item.share) : null,
            }
          })}
        />
        <Chart
          title={month ? 'Last 6 months' : 'Last 8 weeks'}
          caption={month ? 'Habits kept each month' : 'Habits kept each week'}
          bars={stats.trend.map((item, index) => {
            const start = parseIsoDate(item.start)
            const last = index === stats.trend.length - 1
            return {
              key: item.start,
              label: last
                ? 'Now'
                : start.toLocaleDateString(
                    'en-GB',
                    month ? { month: 'short' } : { day: 'numeric', month: 'short' },
                  ),
              height: item.share,
              strong: last,
              title: `${
                month
                  ? start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
                  : `Week of ${shortDay(item.start)}`
              }: ${percent(item.share)} kept`,
              value: percent(item.share),
            }
          })}
        />
      </div>
    </Glass>
  )
}

function Tile({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-1 rounded-2xl bg-[var(--glass-inset)] p-3 ring-1 ring-line/70 ring-inset',
        className,
      )}
    >
      <p className="text-xs font-medium text-muted">{label}</p>
      {children}
    </div>
  )
}

function Figure({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p className={cn('font-display text-2xl font-semibold text-ink tabular-nums', className)}>
      {children}
    </p>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="truncate text-xs text-muted">{children}</p>
}

function Delta({ delta, last }: { delta: number | null; last: string }) {
  if (delta === null) return <Note>No figure {last}</Note>
  const Icon = delta > 0 ? ArrowUpRight : delta < 0 ? ArrowDownRight : Minus
  return (
    <p
      className={cn(
        'flex items-center gap-1 text-xs font-medium',
        delta > 0 ? 'text-good' : delta < 0 ? 'text-accent' : 'text-muted',
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {delta > 0 ? '+' : ''}
      {delta} pts vs {last}
    </p>
  )
}

type ChartBar = {
  key: string
  label: string
  height: number | null
  strong: boolean
  tone?: string
  /** The Month view's week tint behind the column. */
  band?: string
  title: string
  value: string | null
}

/** A small column chart: one column per day, week, or month, its height the share. `dense`
 * packs a month of days with no gaps inside a week. */
function Chart({
  title,
  caption,
  bars,
  dense = false,
}: {
  title: string
  caption: string
  bars: ChartBar[]
  dense?: boolean
}) {
  return (
    <figure className="flex min-w-0 flex-col gap-2 rounded-2xl bg-[var(--glass-inset)] p-3 ring-1 ring-line/70 ring-inset">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-ink">{title}</span>
        <span className="text-[11px] text-muted">{caption}</span>
      </figcaption>
      <ul className={cn('flex h-28 items-end', dense ? 'gap-0' : 'gap-1.5')}>
        {bars.map((bar) => (
          <li
            key={bar.key}
            title={bar.title}
            className={cn(
              'flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1',
              dense && 'px-[1.5px] pt-1',
              bar.band,
            )}
          >
            <span className="sr-only">{bar.title}</span>
            {bar.value !== null && (
              <span
                aria-hidden
                className={cn(
                  'text-[10px] tabular-nums',
                  bar.strong ? 'font-semibold text-ink' : 'text-muted',
                )}
              >
                {bar.value}
              </span>
            )}
            <span aria-hidden className="relative flex w-full flex-1 items-end">
              <span
                className={cn(
                  'w-full motion-safe:transition-[height] motion-safe:duration-700',
                  dense ? 'rounded-sm' : 'rounded-md',
                  bar.tone ??
                    (bar.strong
                      ? 'bg-accent-strong shadow-[0_0_14px_-4px_var(--accent-strong)]'
                      : 'bg-blue-strong/70'),
                  bar.height === null && 'h-1 bg-line',
                )}
                style={
                  bar.height === null
                    ? undefined
                    : { height: `${Math.max(bar.height * 100, bar.height > 0 ? 6 : 3)}%` }
                }
              />
            </span>
            <span
              aria-hidden
              className={cn(
                'h-3 text-[10px] whitespace-nowrap',
                bar.strong ? 'font-semibold text-accent' : 'text-muted',
              )}
            >
              {bar.label}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  )
}
