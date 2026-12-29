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

import '@/components/home/homeCards.css'
import type { SessionActions } from '@/components/quests/time/useSessionActions'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Plan, ScheduledBlock, TodayQuests, WeekSoFar } from '@/lib/api'
import { parseIsoDate, weekdayLabel } from '@/lib/dates'
import { loadPlanPage, viewKey } from '@/lib/pageViews'
import {
  addDays,
  BLOCK_STATUS_LABELS,
  formatBlockDay,
  formatTimeRange,
  hasStarted,
  pathLabel,
  utcToLocal,
  weekDays,
  weekLabel,
  weekStart,
} from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'
import { keepView, peekView } from '@/lib/viewCache'

import { BlockEmpty, HomeBlock } from './HomeBlock'

/** Sessions starting on a local day, in time order; cancelled ones are left out. */
export function sessionsOn(blocks: ScheduledBlock[], day: string): ScheduledBlock[] {
  return blocks
    .filter(({ block }) => block.status !== 'cancelled' && utcToLocal(block.start_at).date === day)
    .sort((a, b) => a.block.start_at.localeCompare(b.block.start_at))
}

/** How a session's block looks: filled, outlined, striped, or faint. */
type BlockState = 'done' | 'planned' | 'ask' | 'missed'

export function blockState({ block }: ScheduledBlock): BlockState {
  if (block.status === 'completed') return 'done'
  if (block.status === 'missed' || block.status === 'cancelled') return 'missed'
  return block.unconfirmed ? 'ask' : 'planned'
}

const STATE_LABEL: Record<BlockState, string> = {
  done: BLOCK_STATUS_LABELS.completed,
  planned: BLOCK_STATUS_LABELS.scheduled,
  ask: 'Needs an answer',
  missed: BLOCK_STATUS_LABELS.missed,
}

/** The plan of the shown week, read again whenever Home reloads (`today` changes). */
export function useWeekPlan(monday: string, reloadKey: unknown): Plan | null {
  const [plan, setPlan] = useState<Plan | null>(() => peekView(viewKey.plan(monday)))
  useEffect(() => {
    let cancelled = false
    void reloadKey
    loadPlanPage(monday)
      .then((answer) => {
        // Plan opens on the same answer.
        keepView(viewKey.plan(monday), answer)
        if (!cancelled) setPlan(answer)
      })
      .catch(() => {
        if (!cancelled) setPlan(null)
      })
    return () => {
      cancelled = true
    }
  }, [monday, reloadKey])
  return plan
}

const arrow =
  'rounded-full flex size-8 items-center justify-center bg-[var(--quiet-fill)] text-muted hover:bg-[var(--quiet-fill-hover)] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'

/**
 * This week as blocks: a column per day, Monday to Sunday, with a block per session (on a phone a
 * row per day). A session that is over and has no answer yet is striped. Under the days, one row
 * says what to do with the block you pressed, or, with none pressed, asks about the oldest session
 * without an answer: did it happen? Sessions from earlier weeks ask there too. The row keeps its
 * height, so answering moves nothing. The arrows move a week at a time.
 */
export function WeekCard({
  today,
  week,
  asOf,
  search,
  actions,
  onPlan,
  className,
}: {
  today: TodayQuests | null
  week: WeekSoFar | null
  asOf: string
  search: string
  actions: SessionActions
  onPlan: () => void
  className?: string
}) {
  const [monday, setMonday] = useState(() => weekStart(asOf))
  const [picked, setPicked] = useState<number | null>(null)
  useEffect(() => setMonday(weekStart(asOf)), [asOf])
  const plan = useWeekPlan(monday, today)
  const current = monday === weekStart(asOf)

  // The As of day comes from Home's own read of today, so it shows even if the week fails.
  const onDay = (day: string) =>
    sessionsOn(today !== null && day === today.date ? today.blocks : (plan?.blocks ?? []), day)
  const waiting = [...(today?.unconfirmed ?? [])].sort((a, b) =>
    a.block.start_at.localeCompare(b.block.start_at),
  )
  const days = weekDays(monday).map((day) => ({ day, sessions: onDay(day) }))
  const chosen = days.flatMap(({ sessions }) => sessions).find(({ block }) => block.id === picked)
  const shown = chosen ?? waiting[0] ?? null

  function moveWeek(by: number) {
    setPicked(null)
    setMonday((from) => addDays(from, by * 7))
  }

  return (
    <HomeBlock
      id="this-week"
      title={current ? 'This week' : weekLabel(monday)}
      icon={CalendarDays}
      search={search}
      aside={
        current && week !== null && week.sessions_total > 0 ? (
          <>
            {week.sessions_kept} of {week.sessions_total}{' '}
            <span className="max-sm:sr-only">sessions </span>kept
          </>
        ) : undefined
      }
      control={
        <>
          <button
            type="button"
            aria-label="Previous week"
            onClick={() => moveWeek(-1)}
            className={arrow}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Next week"
            onClick={() => moveWeek(1)}
            className={arrow}
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={onPlan}
            className="max-sm:size-8 max-sm:px-0"
          >
            <CalendarPlus className="size-4 text-accent" aria-hidden />
            <span className="max-sm:sr-only">Plan a session</span>
          </Button>
        </>
      }
      unavailable={today === null}
      className={className}
    >
      <div className="@container flex min-h-0 flex-1 flex-col gap-3">
        <ol aria-label="Days" className="grid flex-1 grid-cols-1 gap-1.5 @min-[30rem]:grid-cols-7">
          {days.map(({ day, sessions }) => (
            <Day
              key={day}
              day={day}
              isAsOf={day === asOf}
              sessions={sessions}
              shown={shown?.block.id ?? null}
              onPick={(id) => setPicked(id === picked ? null : id)}
            />
          ))}
        </ol>
        <Answer item={shown} waiting={waiting} actions={actions} />
      </div>
    </HomeBlock>
  )
}

/** One day: its name and number, then its sessions as blocks. */
function Day({
  day,
  isAsOf,
  sessions,
  shown,
  onPick,
}: {
  day: string
  isAsOf: boolean
  sessions: ScheduledBlock[]
  shown: number | null
  onPick: (id: number) => void
}) {
  return (
    <li
      data-testid={`week-${day}`}
      data-today={isAsOf}
      aria-current={isAsOf ? 'date' : undefined}
      className="week-day flex min-w-0 items-center gap-3 p-1.5 @min-[30rem]:px-1 @min-[30rem]:h-[18rem] @min-[30rem]:flex-col @min-[30rem]:items-stretch @min-[30rem]:gap-2"
    >
      <p className="flex w-11 shrink-0 flex-col items-center py-0.5 text-xs text-muted @min-[30rem]:w-auto">
        {weekdayLabel(day)}
        <span
          className={cn(
            'font-display text-base leading-tight font-semibold tabular-nums',
            isAsOf ? 'text-accent' : 'text-ink',
          )}
        >
          {parseIsoDate(day).getDate()}
        </span>
      </p>
      <div className="flex min-w-0 flex-1 flex-col gap-1 @min-[30rem]:min-h-0 @min-[30rem]:overflow-y-auto @min-[30rem]:[scrollbar-width:none]">
        {sessions.map((item) => {
          const state = blockState(item)
          return (
            <button
              key={item.block.id}
              type="button"
              data-testid={`session-${item.block.id}`}
              data-state={state}
              aria-pressed={item.block.id === shown}
              aria-label={`${item.task.title}, ${formatTimeRange(item.block.start_at, item.block.end_at)}, ${STATE_LABEL[state]}`}
              title={item.task.title}
              onClick={() => onPick(item.block.id)}
              className="week-block m-0.5 min-h-10 shrink-0 px-2 py-1.5 @min-[30rem]:px-1.5 text-left text-xs leading-tight focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              <span className="block tabular-nums opacity-80">
                {utcToLocal(item.block.start_at).time}
              </span>
              <span className="line-clamp-3 break-words hyphens-auto">{item.task.title}</span>
            </button>
          )
        })}
      </div>
    </li>
  )
}

/** The row under the days: the session in hand and what you can do with it. */
function Answer({
  item,
  waiting,
  actions,
}: {
  item: ScheduledBlock | null
  waiting: ScheduledBlock[]
  actions: SessionActions
}) {
  const state = item === null ? null : blockState(item)
  const others = waiting.filter((other) => other.block.id !== item?.block.id).length
  return (
    <section
      aria-label="Session"
      data-state={state}
      className="week-answer flex min-h-32 flex-col justify-center gap-2.5 px-4 py-3 @min-[30rem]:min-h-[4.5rem] @min-[30rem]:flex-row @min-[30rem]:items-center"
    >
      {item === null || state === null ? (
        <div className="flex-1">
          <BlockEmpty>Nothing waiting for an answer.</BlockEmpty>
        </div>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink">{item.task.title}</p>
            <p className="line-clamp-2 text-xs text-muted">
              <span className="tabular-nums">
                {formatBlockDay(item.block.start_at)},{' '}
                {formatTimeRange(item.block.start_at, item.block.end_at)}
              </span>
              {state === 'ask' ? (
                <>
                  . Did it happen?
                  {others > 0 && ` ${others} more after this.`}
                </>
              ) : (
                <>
                  {' · '}
                  {STATE_LABEL[state]}
                  {item.task.path.length > 0 && <> · {pathLabel(item.task.path)}</>}
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {state === 'ask' && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={actions.busy}
                  onClick={() => actions.onSessionDone(item)}
                  aria-label={`Yes, it happened: ${item.task.title}`}
                >
                  Yes
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={actions.busy}
                  onClick={() => actions.onMissed(item)}
                  aria-label={`No, it didn’t happen: ${item.task.title}`}
                >
                  No
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={actions.busy}
                  onClick={() => actions.onEdit(item)}
                  aria-label={`Plan again: ${item.task.title}`}
                >
                  Plan again
                </Button>
              </>
            )}
            {state === 'planned' && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={actions.busy}
                onClick={() => actions.onSessionDone(item)}
                aria-label={`Session done: ${item.task.title}`}
              >
                <CalendarCheck className="size-4" aria-hidden />
                Session done
              </Button>
            )}
            {state !== 'ask' && <MoreMenu item={item} actions={actions} />}
          </div>
        </>
      )}
    </section>
  )
}

/** What else a session can do: finish its task, call it off, change it. */
function MoreMenu({ item, actions }: { item: ScheduledBlock; actions: SessionActions }) {
  const { block, task } = item
  const started = hasStarted(block)
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={actions.busy}
          aria-label={`More for ${task.title}`}
          className="rounded-full flex size-8 shrink-0 items-center justify-center text-muted hover:bg-[var(--quiet-fill)] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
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
        {block.status === 'scheduled' && (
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
  )
}
