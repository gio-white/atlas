import { Check, Play } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import '@/components/home/homeCards.css'
import { enterFocusFullscreen } from '@/components/shell/useFullscreen'
import { type PinnedGoal, updateQuestTask } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'
import { type FocusEntryState, timerLinkFor } from '@/lib/focus'
import { formatMinutes } from '@/lib/format'
import { isCold, outlook, roadStops, weekName } from '@/lib/pinnedQuests'
import { progressLabel } from '@/lib/quests'
import { cn } from '@/lib/utils'

const TONE = { good: 'text-done', warn: 'text-warn', muted: 'text-muted' } as const

/** How far the goal is, as a ring round the figure. */
export function GoalRing({ progress }: { progress: number | null }) {
  const share = Math.max(0, Math.min(1, progress ?? 0)) * 100
  return (
    <span className="goal-ring">
      <svg viewBox="0 0 56 56" fill="none" aria-hidden="true">
        <circle cx="28" cy="28" r="24" />
        {share > 0 && (
          <circle
            cx="28"
            cy="28"
            r="24"
            pathLength="100"
            strokeDasharray={`${share} 100`}
            transform="rotate(-90 28 28)"
            data-fill
          />
        )}
      </svg>
      <span className="font-display text-sm font-semibold text-ink tabular-nums">
        {progress === null ? '—' : progressLabel(progress)}
      </span>
    </span>
  )
}

/** The road from the day it began to its date, with its milestones and today on it. In words under
 * it: the milestone ahead and the date. */
function Road({ pinned, asOf }: { pinned: PinnedGoal; asOf: string }) {
  const stops = roadStops(pinned, asOf)
  const today = stops.find((stop) => stop.kind === 'today')?.at ?? 0
  const ahead = pinned.milestones.find((milestone) => milestone.status !== 'completed')
  const due = pinned.goal.due_on
  return (
    <div className="goal-road">
      <div className="goal-way" aria-hidden>
        <i style={{ width: `${today * 100}%` }} />
        {stops.map((stop) => (
          <span
            key={stop.key}
            data-kind={stop.kind}
            data-done={stop.done || undefined}
            title={stop.label}
            style={{ left: `${stop.at * 100}%` }}
          />
        ))}
      </div>
      <p className="flex justify-between gap-3 text-xs whitespace-nowrap text-muted">
        <span className="truncate">{ahead === undefined ? 'No milestones left' : ahead.title}</span>
        <span className="text-ink">{due === null ? 'No date' : shortDateLabel(due)}</span>
      </p>
    </div>
  )
}

/** Ticking a goal's next step, and whether that failed. */
export function useStepTick(onChanged: () => Promise<void> | void) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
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
  return { busy, failed, tick }
}

/** Hours of finished sessions in each of the last six weeks, this week last. */
function Effort({ pinned }: { pinned: PinnedGoal }) {
  const most = Math.max(60, ...pinned.weeks.map((week) => week.minutes))
  const words =
    pinned.planned_minutes > 0
      ? `${formatMinutes(pinned.done_minutes)} of ${formatMinutes(pinned.planned_minutes)} done this week`
      : 'Nothing planned this week'
  return (
    <div className="goal-effort" title={words}>
      {pinned.weeks.map((week) => (
        <i
          key={week.start}
          title={`${weekName(week.start)}: ${formatMinutes(week.minutes)}`}
          data-empty={week.minutes === 0 || undefined}
          style={{ height: `${Math.max(12, (week.minutes / most) * 100)}%` }}
        />
      ))}
      <span className="sr-only">{words}</span>
    </div>
  )
}

/**
 * One pinned goal in one line, wide enough: its progress, its name with when it is done at this
 * pace, its road, the hours of six weeks, and its next step with a tick and **Start focus**. In a
 * narrow card the same parts stand under each other, without the hours.
 */
export function GoalLine({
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
  const { busy, failed, tick } = useStepTick(onChanged)
  const view = outlook(pinned, asOf)
  const next = goal.next_action
  const adds = Math.round((pinned.next_adds ?? 0) * 100)

  return (
    <li className="goal-line" data-cold={isCold(pinned) || undefined}>
      <GoalRing progress={goal.progress} />
      <div className="goal-name">
        <h3 className="text-sm leading-snug font-semibold text-ink md:text-base">
          <Link
            to={{ pathname: '/quests', search, hash: `goal-${goal.id}` }}
            title={goal.title}
            className="line-clamp-2 hover:text-accent focus-visible:text-accent focus-visible:outline-none"
          >
            {goal.title}
          </Link>
        </h3>
        <p className={cn('mt-0.5 text-xs', TONE[view.tone])}>{view.text}</p>
      </div>
      <Road pinned={pinned} asOf={asOf} />
      <Effort pinned={pinned} />
      <div className="goal-next">
        {next === null ? (
          <p className="px-2.5 py-2 text-sm text-muted">No next step yet</p>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void tick(next.id)}
              aria-label={`Done: ${next.title}`}
              title="Mark done"
              className="press grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-[var(--quiet-fill)] hover:text-done focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
            >
              <Check className="size-4" aria-hidden />
            </button>
            <p
              title={adds > 0 ? `${next.title}, adds ${adds}%` : next.title}
              className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug text-ink"
            >
              {next.title}
            </p>
            <Link
              to={timerLinkFor(next.title)}
              state={{ from: pathname + here } satisfies FocusEntryState}
              onClick={enterFocusFullscreen}
              aria-label={`Start focus: ${next.title}`}
              title="Start focus"
              className="press grid size-9 shrink-0 place-items-center rounded-full text-accent hover:bg-[var(--quiet-fill)] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              <Play className="size-4 fill-current" aria-hidden />
            </Link>
          </>
        )}
      </div>
      {failed && (
        <p role="alert" className="col-span-full text-sm text-bad">
          Couldn’t mark that done. Try again.
        </p>
      )}
    </li>
  )
}
