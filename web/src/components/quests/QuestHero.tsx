import { Pencil } from 'lucide-react'
import type { ReactNode } from 'react'

import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { Glass } from '@/components/glass/Glass'
import { Button } from '@/components/ui/button'
import type { ItemRef, QuestKind, QuestStatus } from '@/lib/api'
import { cn } from '@/lib/utils'

import { LEVEL_TONES, LevelTag, QuestBreadcrumb, QuestRing, StatusChip } from './QuestVisuals'

/**
 * The head of an ambition, goal, or side quest page: a glass panel in the level's tone with the
 * breadcrumb (the levels above as tags), the level tag, ring, title, facts, and Edit. Anything
 * passed as children (success description, completion) sits inside the same panel.
 */
export function QuestHero({
  kind,
  root,
  item,
  facts,
  onEdit,
  switcher,
  children,
}: {
  kind: Exclude<QuestKind, 'task' | 'chapter' | 'milestone'>
  root: { label: string; to: string }
  item: {
    title: string
    description: string | null
    progress: number | null
    status: QuestStatus
    completed_with_open_items: boolean
    path: ItemRef[]
  }
  facts: (string | null)[]
  onEdit: () => void
  /** Beside Edit: the Overview / Tree switch. */
  switcher?: ReactNode
  children?: ReactNode
}) {
  const completed = item.status === 'completed'
  return (
    <Glass
      as="header"
      variant="panel"
      radius={24}
      className="relative flex flex-col gap-4 overflow-hidden rounded-[24px] p-4 pt-5 md:p-6"
    >
      <span
        aria-hidden
        className={cn('absolute inset-x-0 top-0 h-1.5 opacity-70', LEVEL_TONES[kind].solid)}
      />
      <QuestBreadcrumb root={root} path={item.path} current={item.title} />
      <div className="flex flex-wrap items-start gap-4">
        <QuestRing kind={kind} value={item.progress} completed={completed} size={72} />
        <div className="min-w-0 flex-1 basis-60">
          <LevelTag kind={kind} />
          <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-ink md:text-3xl">
            {item.title}
          </h1>
          {item.description !== null && (
            <p className="mt-1 text-sm text-muted">{item.description}</p>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <StatusChip status={item.status} openItems={item.completed_with_open_items} />
            {facts
              .filter((fact): fact is string => fact !== null)
              .map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {switcher}
          <Button type="button" variant="outline" size="sm" onClick={onEdit}>
            <Pencil className="size-3.5" aria-hidden />
            Edit
          </Button>
        </div>
      </div>
      {children}
    </Glass>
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
