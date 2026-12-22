import { Ban, CalendarCheck, CircleAlert, Pencil } from 'lucide-react'

import type { SessionActions } from '@/components/quests/time/useSessionActions'
import type { ScheduledBlock, TodayQuests } from '@/lib/api'
import { formatBlockDay, utcToLocal } from '@/lib/timeBlocks'

import { HomeBlock } from './HomeBlock'

type QuestBlockProps = {
  today: TodayQuests | null
  search: string
  className?: string
}

/**
 * Sessions from earlier days without an answer, one compact line each: when, what, and
 * Done / Didn't happen / Edit. Shown only when there are some.
 */
export function ToConfirmBlock({
  today,
  search,
  actions,
  className,
}: QuestBlockProps & { actions: SessionActions }) {
  // The As of day's own sessions are answered in This week, so they never show twice.
  const waiting =
    today?.unconfirmed.filter((item) => utcToLocal(item.block.start_at).date < today.date) ?? []
  if (waiting.length === 0) return null
  const count = waiting.length
  return (
    <HomeBlock
      id="to-confirm"
      title="To confirm"
      icon={CircleAlert}
      tone="accent"
      aside={count === 1 ? '1 session' : `${count} sessions`}
      search={search}
      className={className}
    >
      <ol className="grid grid-cols-1 gap-1.5 lg:grid-cols-2 2xl:grid-cols-3">
        {waiting.map((item) => (
          <ConfirmLine key={item.block.id} item={item} actions={actions} />
        ))}
      </ol>
    </HomeBlock>
  )
}

function ConfirmLine({ item, actions }: { item: ScheduledBlock; actions: SessionActions }) {
  const { block, task } = item
  return (
    <li
      data-testid={`confirm-${block.id}`}
      className="flex min-h-11 flex-wrap items-center gap-x-3 rounded-lg bg-raised py-1.5 pr-1 pl-3 sm:flex-nowrap sm:py-1"
    >
      <span className="flex min-w-0 flex-1 gap-1.5 text-xs text-muted sm:block sm:w-[5.5rem] sm:flex-none">
        <span className="sm:block">{formatBlockDay(block.start_at)}</span>
        <span className="text-ink tabular-nums">
          {utcToLocal(block.start_at).time}–{utcToLocal(block.end_at).time}
        </span>
      </span>
      <span
        className="min-w-0 flex-1 truncate text-sm text-ink max-sm:order-first max-sm:basis-full max-sm:pt-1"
        title={task.title}
      >
        {task.title}
      </span>
      <button
        type="button"
        disabled={actions.busy}
        onClick={() => actions.onSessionDone(item)}
        aria-label={`Done: ${task.title}`}
        title="Session done"
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-ink hover:bg-surface hover:text-done focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
      >
        <CalendarCheck className="size-4 text-done" aria-hidden />
        <span className="hidden sm:inline">Done</span>
      </button>
      <button
        type="button"
        disabled={actions.busy}
        onClick={() => actions.onMissed(item)}
        aria-label={`Didn’t happen: ${task.title}`}
        title="Didn’t happen"
        className="squircle flex size-8 shrink-0 items-center justify-center text-muted hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
      >
        <Ban className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        disabled={actions.busy}
        onClick={() => actions.onEdit(item)}
        aria-label={`Edit session: ${task.title}`}
        title="Edit session"
        className="squircle flex size-8 shrink-0 items-center justify-center text-muted hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
      >
        <Pencil className="size-4" aria-hidden />
      </button>
    </li>
  )
}
