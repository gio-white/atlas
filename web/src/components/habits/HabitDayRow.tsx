import { MoreHorizontal } from 'lucide-react'
import { useState } from 'react'

import type { HabitDayRow as Row } from '@/lib/api'
import {
  DAY_STATUS_LABEL,
  progressLabel,
  progressShare,
  type RowAction,
  reasonLine,
  rowActions,
  shortStreak,
  streakLabel,
} from '@/lib/habits'
import { cn } from '@/lib/utils'

import { DayMenu } from './DayMenu'
import { StatusIcon } from './StatusIcon'
import { Streak } from './Streak'

/**
 * One habit on the Day tab (habits brief §7): its status icon, name, reason line, and on the
 * right the period's progress and the streak. The icon ticks a habit you tick (and unticks it);
 * on a data habit, or a frozen day, it opens the row menu, as the row itself does.
 */
export function HabitDayRow({
  row,
  canUnfreeze,
  busy,
  onAction,
  onToggle,
  compact = false,
}: {
  row: Row
  /** Home's Habits card: shorter rows. */
  compact?: boolean
  canUnfreeze: boolean
  busy: boolean
  onAction: (action: RowAction) => void
  onToggle: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const { habit, result, streak, progress } = row
  const ticks = habit.rule.check === 'manual' && result.status !== 'frozen'
  const reason = reasonLine(row)
  const streakText = streakLabel(streak)
  const progressText = progressLabel(progress)
  const actions = rowActions(result, canUnfreeze)
  const status = DAY_STATUS_LABEL[result.status]

  return (
    <li className={cn('flex items-center gap-1 pl-1', busy && 'opacity-60')}>
      <button
        type="button"
        disabled={busy}
        className={cn(
          'flex shrink-0 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
          compact ? 'size-9' : 'size-11',
        )}
        {...(ticks
          ? { 'aria-pressed': result.status === 'done', 'aria-label': `Done: ${habit.name}` }
          : { 'aria-haspopup': 'menu' as const, 'aria-label': `${status}: ${habit.name}` })}
        onClick={() => (ticks ? onToggle() : setMenuOpen(true))}
      >
        <StatusIcon status={result.status} share={progressShare(row)} />
      </button>
      <DayMenu
        actions={actions}
        onAction={onAction}
        open={menuOpen}
        onOpenChange={setMenuOpen}
        disabled={busy}
      >
        <button
          type="button"
          aria-label={`${habit.name}, ${status}${reason === null ? '' : `, ${reason}`}`}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-3 rounded-xl pr-2 text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
            compact ? 'min-h-10 py-1 text-sm' : 'min-h-14 py-2',
          )}
        >
          {compact ? (
            <>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-ink">{habit.name}</span>
                {progressText !== null && (
                  <span className="truncate text-xs text-muted tabular-nums">{progressText}</span>
                )}
              </span>
              {/* Grey once it's safe for the day; orange while today could still break it. */}
              {streakText !== null && (
                <span
                  className={cn(
                    'shrink-0 font-mono text-xs tabular-nums',
                    result.status === 'done' || result.status === 'frozen'
                      ? 'text-muted'
                      : 'text-accent',
                  )}
                  title={
                    result.status === 'done' || result.status === 'frozen'
                      ? undefined
                      : 'Streak at stake today'
                  }
                >
                  <span aria-hidden>{shortStreak(streak)}</span>
                  <span className="sr-only">{streakText}</span>
                </span>
              )}
            </>
          ) : (
            <>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium text-ink">{habit.name}</span>
                {reason !== null && <span className="truncate text-xs text-muted">{reason}</span>}
              </span>
              {(progressText !== null || streakText !== null) && (
                // Stacked on a phone, so the name keeps its room; side by side from `sm`.
                <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs text-muted tabular-nums sm:flex-row sm:items-center sm:gap-1.5">
                  {progressText !== null && <span>{progressText}</span>}
                  {progressText !== null && streakText !== null && (
                    <span aria-hidden className="hidden sm:inline">
                      ·
                    </span>
                  )}
                  {streakText !== null && <Streak label={streakText} />}
                </span>
              )}
            </>
          )}
          {!compact && <MoreHorizontal className="size-4 shrink-0 text-muted" aria-hidden />}
        </button>
      </DayMenu>
    </li>
  )
}
