import {
  Ban,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  CircleCheckBig,
  MoreHorizontal,
  Pencil,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import type { SessionActions } from '@/components/quests/time/useSessionActions'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getPlan, type ScheduledBlock, type TodayQuests, type WeekSoFar } from '@/lib/api'
import { parseIsoDate, weekdayLabel } from '@/lib/dates'
import {
  addDays,
  BLOCK_STATUS_LABELS,
  hasStarted,
  pathLabel,
  utcToLocal,
  weekDays,
  weekLabel,
  weekRangeUtc,
  weekStart,
} from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

import { BlockEmpty, HomeBlock } from './HomeBlock'

/** Sessions starting on a local day, in time order. */
export function sessionsOn(blocks: ScheduledBlock[], day: string): ScheduledBlock[] {
  return blocks
    .filter((item) => utcToLocal(item.block.start_at).date === day)
    .sort((a, b) => a.block.start_at.localeCompare(b.block.start_at))
}

/** Hours of sessions a day that fill a day's planned bar. */
const FULL_DAY_MINUTES = 4 * 60

/** Minutes of sessions planned on each local day, from the week's sessions. */
export function plannedMinutesByDay(blocks: ScheduledBlock[]): Map<string, number> {
  const minutes = new Map<string, number>()
  for (const { block } of blocks) {
    if (block.status === 'cancelled') continue
    const day = utcToLocal(block.start_at).date
    const length = (Date.parse(block.end_at) - Date.parse(block.start_at)) / 60000
    minutes.set(day, (minutes.get(day) ?? 0) + Math.max(0, length))
  }
  return minutes
}

/** The week's sessions for the shown week, read again whenever Home reloads (`today` changes). */
function useWeekPlan(monday: string, reloadKey: unknown) {
  const [blocks, setBlocks] = useState<ScheduledBlock[] | null>(null)
  useEffect(() => {
    let cancelled = false
    void reloadKey
    const range = weekRangeUtc(monday)
    getPlan(range.start, range.end)
      .then((plan) => {
        if (!cancelled) setBlocks(plan.blocks)
      })
      .catch(() => {
        if (!cancelled) setBlocks(null)
      })
    return () => {
      cancelled = true
    }
  }, [monday, reloadKey])
  return blocks
}

/**
 * This week: the seven days Monday to Sunday, each with two thin bars (soft: the share of that
 * day's habits done, for the As of week; strong: hours of sessions planned, full at 4h), and the
 * chosen day's sessions underneath (the As of day to start with), each with Session done and a menu for
 * the rest. The arrows move a week at a time.
 */
export function WeekCard({
  today,
  week,
  asOf,
  search,
  actions,
  onPlan,
  habitsWeek = null,
  className,
}: {
  today: TodayQuests | null
  week: WeekSoFar | null
  asOf: string
  search: string
  actions: SessionActions
  onPlan: () => void
  /** The As of week's habits, day by day (from Home's Habits read). */
  habitsWeek?: { day: string; done: number; total: number }[] | null
  className?: string
}) {
  const [selected, setSelected] = useState(asOf)
  useEffect(() => setSelected(asOf), [asOf])
  const monday = weekStart(selected)
  const plan = useWeekPlan(monday, today)
  const current = monday === weekStart(asOf)

  // The As of day comes from Home's own read of today, so it shows even if the week fails.
  const sessions =
    today !== null && selected === today.date ? today.blocks : sessionsOn(plan ?? [], selected)
  const busyDays = new Set((plan ?? []).map((item) => utcToLocal(item.block.start_at).date))
  if (today !== null && today.blocks.length > 0) busyDays.add(today.date)
  const planned = plannedMinutesByDay(plan ?? today?.blocks ?? [])
  const habitsOn = new Map((habitsWeek ?? []).map((day) => [day.day, day]))

  function moveWeek(delta: number) {
    const next = addDays(monday, delta * 7)
    setSelected(weekStart(asOf) === next ? asOf : next)
  }

  const dayTitle =
    selected === asOf ? 'Today' : `${weekdayLabel(selected)} ${parseIsoDate(selected).getDate()}`

  return (
    <HomeBlock
      id="this-week"
      title={current ? 'This week' : weekLabel(monday)}
      icon={CalendarDays}
      search={search}
      aside={
        current && week !== null && week.sessions_total > 0
          ? `${week.sessions_kept} of ${week.sessions_total} sessions kept`
          : undefined
      }
      unavailable={today === null}
      className={className}
    >
      {/* Side by side when the card is wide, stacked when it is the centre of Home's field of
          view. */}
      <div className="@container flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-4 @xl:grid @xl:grid-cols-12 @xl:items-start">
          <div className="flex flex-col gap-2 @xl:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted">{weekLabel(monday)}</p>
              <div className="flex gap-1">
                <button
                  type="button"
                  aria-label="Previous week"
                  onClick={() => moveWeek(-1)}
                  className="squircle flex size-7 items-center justify-center border border-line bg-raised text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  <ChevronLeft className="size-4" aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label="Next week"
                  onClick={() => moveWeek(1)}
                  className="squircle flex size-7 items-center justify-center border border-line bg-raised text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              </div>
            </div>
            <fieldset className="grid grid-cols-7 gap-1 text-center">
              <legend className="sr-only">Day</legend>
              {weekDays(monday).map((day) => {
                const chosen = day === selected
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={chosen}
                    onClick={() => setSelected(day)}
                    className={cn(
                      'flex flex-col items-center gap-1 rounded-lg border py-2 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                      chosen
                        ? 'border-accent-strong bg-accent-strong/15'
                        : 'border-transparent bg-raised hover:border-line',
                    )}
                  >
                    <span className={cn('text-xs', chosen ? 'text-accent' : 'text-muted')}>
                      {weekdayLabel(day)}
                    </span>
                    <span className="font-display text-base font-medium text-ink tabular-nums">
                      {parseIsoDate(day).getDate()}
                    </span>
                    <DayBars habits={habitsOn.get(day) ?? null} minutes={planned.get(day) ?? 0} />
                    {busyDays.has(day) && <span className="sr-only">, has sessions</span>}
                  </button>
                )
              })}
            </fieldset>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2 @xl:col-span-5">
            {/* Plan a session sits beside the day's name and the list keeps one height, scrolling
                inside, so neither the button nor the cards below move as days change. */}
            <div className="flex min-h-8 items-center justify-between gap-2">
              <p className="text-xs text-muted">{dayTitle}</p>
              <Button type="button" size="sm" variant="outline" onClick={onPlan}>
                <CalendarPlus className="size-4 text-accent" aria-hidden />
                Plan a session
              </Button>
            </div>
            <div className="scroll-fade -mx-1 h-44 overflow-y-auto px-1 pb-4 xl:h-auto xl:min-h-0 xl:flex-1">
              {sessions.length === 0 ? (
                <BlockEmpty>
                  {selected === asOf ? 'No sessions today.' : 'No sessions on this day.'}
                </BlockEmpty>
              ) : (
                <ol className="flex flex-col gap-1.5">
                  {sessions.map((item) => (
                    <SessionLine key={item.block.id} item={item} actions={actions} />
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      </div>
    </HomeBlock>
  )
}

/** A day tile's two thin bars: habits done (soft) over hours planned (strong). */
function DayBars({
  habits,
  minutes,
}: {
  habits: { done: number; total: number } | null
  minutes: number
}) {
  const habitShare = habits === null || habits.total === 0 ? 0 : habits.done / habits.total
  const planShare = Math.min(1, minutes / FULL_DAY_MINUTES)
  return (
    <span className="flex w-7 flex-col gap-0.5" aria-hidden>
      <span className="h-1 overflow-hidden rounded-full bg-ink/10">
        <span
          className="block h-full rounded-full bg-[var(--brand-soft)]"
          style={{ width: `${habitShare * 100}%` }}
        />
      </span>
      <span className="h-1 overflow-hidden rounded-full bg-ink/10">
        <span
          className="block h-full rounded-full bg-accent-strong"
          style={{ width: `${planShare * 100}%` }}
        />
      </span>
    </span>
  )
}

/** One session on This week: its time, task, and path; Session done; and a menu for the rest. */
function SessionLine({ item, actions }: { item: ScheduledBlock; actions: SessionActions }) {
  const { block, task } = item
  const scheduled = block.status === 'scheduled'
  const started = block.unconfirmed || hasStarted(block)
  return (
    <li
      data-testid={`session-${block.id}`}
      className={cn(
        'flex items-center gap-2 rounded-lg bg-raised py-1.5 pr-1 pl-3',
        !scheduled && 'opacity-80',
      )}
    >
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'truncate text-sm text-ink',
            task.status === 'completed' && 'line-through decoration-muted',
          )}
        >
          {task.title}
        </p>
        <p className="truncate text-xs text-muted">
          <span className="tabular-nums">
            <span>{utcToLocal(block.start_at).time}</span>–
            <span>{utcToLocal(block.end_at).time}</span>
          </span>
          {task.path.length > 0 && <> · {pathLabel(task.path)}</>}
          {!scheduled && <> · {BLOCK_STATUS_LABELS[block.status]}</>}
        </p>
      </div>
      {scheduled && (
        <button
          type="button"
          disabled={actions.busy}
          onClick={() => actions.onSessionDone(item)}
          aria-label={`Session done: ${task.title}`}
          title="Session done"
          className="squircle flex size-8 shrink-0 items-center justify-center text-muted hover:bg-surface hover:text-done focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
        >
          <CalendarCheck className="size-4" aria-hidden />
        </button>
      )}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={actions.busy}
            aria-label={`More for ${task.title}`}
            className="squircle flex size-8 shrink-0 items-center justify-center text-muted hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {task.status !== 'completed' && (
            <DropdownMenuItem onSelect={() => actions.onOutcome(item)}>
              <CircleCheckBig className="size-4 text-done" aria-hidden />
              Outcome achieved
            </DropdownMenuItem>
          )}
          {scheduled && (
            <DropdownMenuItem
              onSelect={() => (started ? actions.onMissed(item) : actions.onCancel(item))}
            >
              <Ban className="size-4 text-muted" aria-hidden />
              {started ? 'Didn’t happen' : 'Cancel session'}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => actions.onEdit(item)}>
            <Pencil className="size-4 text-muted" aria-hidden />
            Edit session
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}
