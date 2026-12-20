import { ChevronLeft, Ellipsis, Gauge } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'

import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { Glass } from '@/components/glass/Glass'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { ItemRef, Pace, QuestKind, QuestStatus, QuestTask } from '@/lib/api'
import { itemHref, paceLabel, timeLeftLabel } from '@/lib/quests'
import { cn } from '@/lib/utils'

import { LEVEL_TONES, LevelTag, QuestBreadcrumb, QuestRing, StatusChip } from './QuestVisuals'
import { useOpenTask } from './TaskDrawer'
import { TaskCheck } from './TaskList'

/**
 * The head of an ambition, goal, or side quest page: a glass panel in the level's tone with the
 * breadcrumb, ring, title, facts, and a "…" menu (Edit, Complete, …). Under it, when there is
 * something to say: why it matters and what done means, then a strip with the Next task (tick it
 * here) and the pace. On a phone the breadcrumb shrinks to one back link and the ring sits
 * beside the title.
 */
export function QuestHero({
  kind,
  root,
  item,
  facts,
  menu,
  why,
  doneMeans,
  pace,
  onChanged,
  children,
}: {
  kind: Exclude<QuestKind, 'task' | 'chapter' | 'milestone'>
  root: { label: string; to: string }
  item: {
    title: string
    progress: number | null
    status: QuestStatus
    completed_with_open_items: boolean
    open_children: ItemRef[]
    path: ItemRef[]
    next_action: QuestTask | null
  }
  facts: (string | null)[]
  /** Entries of the head's "…" menu (`DropdownMenuItem`s). */
  menu: ReactNode
  why?: string | null
  doneMeans?: string | null
  pace?: Pace | null
  onChanged: () => void
  children?: ReactNode
}) {
  const completed = item.status === 'completed'
  const back = item.path.at(-1)
  const backHref = back === undefined ? root.to : (itemHref(back) ?? root.to)
  const showStrip = !completed && (item.next_action !== null || (pace ?? null) !== null)
  return (
    <Glass
      as="header"
      variant="panel"
      radius={24}
      className="relative flex flex-col gap-3 overflow-hidden rounded-[24px] p-4 pt-5 md:gap-4 md:p-6"
    >
      <span
        aria-hidden
        className={cn('absolute inset-x-0 top-0 h-1.5 opacity-70', LEVEL_TONES[kind].solid)}
      />
      <div className="hidden sm:block">
        <QuestBreadcrumb root={root} path={item.path} current={item.title} />
      </div>
      <Link
        to={backHref}
        className="-ml-1 inline-flex min-h-8 max-w-full items-center gap-1 self-start rounded-lg px-1 text-sm text-muted hover:text-ink sm:hidden"
      >
        <ChevronLeft className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{back?.title ?? root.label}</span>
      </Link>
      <div className="flex items-start gap-3 md:gap-4">
        <span className="sm:hidden">
          <QuestRing
            kind={kind}
            value={item.progress}
            completed={completed}
            openItems={item.completed_with_open_items}
            size={52}
          />
        </span>
        <span className="hidden sm:block">
          <QuestRing
            kind={kind}
            value={item.progress}
            completed={completed}
            openItems={item.completed_with_open_items}
            size={72}
          />
        </span>
        <div className="min-w-0 flex-1">
          <LevelTag kind={kind} className="hidden sm:inline-flex" />
          <h1 className="font-display text-xl font-semibold tracking-tight break-words text-ink sm:mt-1.5 md:text-3xl">
            {item.title}
          </h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <StatusChip
              status={item.status}
              openItems={item.completed_with_open_items}
              openCount={item.open_children.length}
            />
            {facts
              .filter((fact): fact is string => fact !== null)
              .map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm" aria-label="More actions">
              <Ellipsis className="size-4" aria-hidden />
              <span className="hidden md:inline">More</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
        </DropdownMenu>
      </div>
      {(why || doneMeans) && (
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {why && (
            <div className="rounded-2xl bg-[var(--glass-inset)] px-4 py-2.5">
              <dt className="text-xs font-medium text-muted">Why it matters</dt>
              <dd className="mt-0.5 text-ink">{why}</dd>
            </div>
          )}
          {doneMeans && (
            <div className="rounded-2xl bg-level-goal/10 px-4 py-2.5">
              <dt className="text-xs font-medium text-level-goal">Done means</dt>
              <dd className="mt-0.5 text-ink">{doneMeans}</dd>
            </div>
          )}
        </dl>
      )}
      {showStrip && (
        <NextAndPace next={item.next_action} pace={pace ?? null} onChanged={onChanged} />
      )}
      {children}
    </Glass>
  )
}

const PACE_TONE: Record<Pace['state'], string> = {
  on_pace: 'text-good',
  ahead: 'text-good',
  behind: 'text-warn',
  overdue: 'text-bad',
}

/** The Next task, tickable in place, and the pace against the item's date. */
function NextAndPace({
  next,
  pace,
  onChanged,
}: {
  next: QuestTask | null
  pace: Pace | null
  onChanged: () => void
}) {
  const openTask = useOpenTask()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-[var(--glass-inset)] p-1.5 sm:flex-row sm:items-center">
      {next !== null && (
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <TaskCheck task={next} onChanged={onChanged} onError={setError} />
          <button
            type="button"
            className="min-w-0 flex-1 py-1 text-left"
            onClick={() => openTask(next.id)}
          >
            <span className="block text-xs font-medium text-accent">Next</span>
            <span className="block truncate text-sm text-ink">{next.title}</span>
          </button>
        </div>
      )}
      {pace !== null && (
        <p
          className={cn(
            'flex items-center gap-2 px-3 py-1 text-sm sm:border-l sm:border-line',
            next === null && 'sm:border-l-0',
          )}
        >
          <Gauge className={cn('size-4 shrink-0', PACE_TONE[pace.state])} aria-hidden />
          <span className={cn('font-medium', PACE_TONE[pace.state])}>{paceLabel(pace)}</span>
          {pace.state !== 'overdue' && (
            <span className="text-muted">· {timeLeftLabel(pace.days_left)}</span>
          )}
        </p>
      )}
      {error !== null && (
        <p role="alert" className="px-3 text-sm text-bad">
          {error}
        </p>
      )}
    </div>
  )
}

/** A quest detail page over your Home background, as wide as the Quests tabs. */
export function QuestPage({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate mx-auto flex w-full max-w-[1352px] flex-col gap-5">
      <ChosenBackdrop />
      {children}
    </div>
  )
}

/** A titled glass panel for a page section (Quest map, tasks directly on a goal, …). */
export function QuestPanel({
  title,
  icon,
  hint,
  action,
  id,
  children,
  className,
}: {
  title: string
  icon?: ReactNode
  hint?: string
  action?: ReactNode
  id: string
  children: ReactNode
  className?: string
}) {
  return (
    <Glass
      as="section"
      variant="panel"
      radius={24}
      aria-labelledby={id}
      className={cn('flex flex-col gap-3 rounded-[24px] p-3 md:p-5', className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 px-1">
        <div className="min-w-0">
          <h2
            id={id}
            className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink"
          >
            {icon}
            {title}
          </h2>
          {hint !== undefined && <p className="text-xs text-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </Glass>
  )
}
