import { Chip } from '@/components/quests/QuestVisuals'
import type { ScheduledBlock } from '@/lib/api'
import {
  BLOCK_STATUS_LABELS,
  formatBlockDay,
  formatDuration,
  formatTimeRange,
} from '@/lib/timeBlocks'

/** The status a session shows: Unconfirmed while a planned session has ended unanswered. */
export function sessionStatusLabel(item: ScheduledBlock): string {
  return item.block.unconfirmed ? 'Unconfirmed' : BLOCK_STATUS_LABELS[item.block.status]
}

/**
 * One session in a panel list (Plan's Today, a goal's Time and sessions): time, task, length, and
 * status. Pressing it opens the session dialog, where it can be edited or answered.
 */
export function SessionLine({
  item,
  showDay = false,
  onOpen,
}: {
  item: ScheduledBlock
  showDay?: boolean
  onOpen: (item: ScheduledBlock) => void
}) {
  const { block, task } = item
  const status = sessionStatusLabel(item)
  const tone = block.unconfirmed
    ? 'warn'
    : block.status === 'scheduled'
      ? 'accent'
      : block.status === 'completed'
        ? 'good'
        : 'muted'
  return (
    <li>
      <button
        type="button"
        className="-mx-2 flex w-[calc(100%+1rem)] min-h-11 items-start gap-3 rounded-lg px-2 py-2 text-left hover:bg-raised"
        aria-label={`${task.title}, ${formatTimeRange(block.start_at, block.end_at)}, ${status}`}
        onClick={() => onOpen(item)}
      >
        <span className="w-24 shrink-0 font-mono text-xs leading-5 text-muted tabular-nums">
          {showDay && <span className="block">{formatBlockDay(block.start_at)}</span>}
          {formatTimeRange(block.start_at, block.end_at)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className={
              block.status === 'cancelled'
                ? 'truncate text-sm text-muted line-through'
                : 'truncate text-sm text-ink'
            }
          >
            {task.title}
          </span>
          <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <Chip tone={tone}>{status}</Chip>
            {formatDuration(block.minutes)}
          </span>
        </span>
      </button>
    </li>
  )
}
