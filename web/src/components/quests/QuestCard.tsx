import { ArrowRight, CalendarDays, Plus } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import type { ItemRef, QuestGoal, QuestTask, SideQuest } from '@/lib/api'
import { countLabel, doneTasksLabel, questDateLabel } from '@/lib/quests'
import { cn } from '@/lib/utils'

import { LEVEL_TONES, LevelTag, ParentTags, QuestRing, StatusChip } from './QuestVisuals'
import { useOpenTask } from './TaskDrawer'

type CardItem = {
  id: number
  title: string
  description: string | null
  status: QuestGoal['status']
  progress: number | null
  completed_with_open_items: boolean
  done_tasks: number
  total_tasks: number
  next_action: QuestTask | null
  path: ItemRef[]
}

function NextAction({ task, href, done }: { task: QuestTask | null; href: string; done: boolean }) {
  const openTask = useOpenTask()
  if (done) return null
  if (task === null) {
    return (
      <Link
        to={href}
        className="relative z-10 inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm text-muted hover:bg-[var(--glass-fill-hover)] hover:text-ink"
      >
        <Plus className="size-4" aria-hidden />
        Add a task
      </Link>
    )
  }
  return (
    <button
      type="button"
      className="relative z-10 flex min-h-10 w-full items-center gap-2 rounded-xl bg-[var(--glass-inset)] px-3 py-2 text-left ring-1 ring-line/70 ring-inset hover:bg-[var(--glass-fill-hover)]"
      onClick={() => openTask(task.id)}
    >
      <span className="text-xs font-medium text-accent">Next</span>
      <span className="min-w-0 flex-1 truncate text-sm text-ink">{task.title}</span>
      <ArrowRight className="size-3.5 shrink-0 text-accent" aria-hidden />
    </button>
  )
}

function CardShell({
  kind,
  item,
  href,
  date,
  counts,
  compact = false,
  surface = 'glass',
  showPath = true,
  actions,
  add,
}: {
  kind: 'goal' | 'side_quest'
  item: CardItem
  href: string
  date: string | null
  counts: string[]
  compact?: boolean
  /** `inset` for a card inside a glass panel (an ambition), `glass` for one on the backdrop. */
  surface?: 'glass' | 'inset'
  /** Show the levels above as tags (off where the section already says it). */
  showPath?: boolean
  actions?: ReactNode
  /** The button in the top right corner that adds the next level down (a milestone, a chapter). */
  add?: { label: string; onClick: () => void }
}) {
  const completed = item.status === 'completed'
  const done = doneTasksLabel(item.done_tasks, item.total_tasks)
  const body = (
    <>
      <span
        aria-hidden
        className={cn('absolute inset-x-0 top-0 h-1', LEVEL_TONES[kind].solid, 'opacity-70')}
      />
      {add !== undefined && <CornerAdd label={add.label} onClick={add.onClick} />}
      <div className="flex flex-wrap items-center gap-1.5 pr-10">
        <LevelTag kind={kind} />
        {showPath && <ParentTags path={item.path} />}
      </div>
      <div className="flex items-start gap-3">
        <QuestRing
          kind={kind}
          value={item.progress}
          completed={completed}
          size={compact ? 44 : 52}
        />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-[17px] leading-snug font-semibold tracking-tight text-ink">
            <Link
              to={href}
              className="min-w-0 after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent"
            >
              {item.title}
            </Link>
          </h3>
          {item.description !== null && !compact && (
            <p className="mt-0.5 line-clamp-2 text-sm text-muted">{item.description}</p>
          )}
          {item.progress === null && (
            <p className="mt-0.5 text-xs text-muted">Not broken down yet</p>
          )}
        </div>
        {actions !== undefined && <div className="relative z-10">{actions}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <StatusChip status={item.status} openItems={item.completed_with_open_items} />
        {date !== null && (
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="size-3" aria-hidden />
            {date}
          </span>
        )}
        {[...counts, ...(done === null ? [] : [done])].map((text) => (
          <span key={text}>{text}</span>
        ))}
      </div>
      <NextAction task={item.next_action} href={href} done={completed} />
    </>
  )
  const shell =
    'group/card relative flex flex-col gap-3 overflow-hidden p-4 pt-5 transition-[transform,box-shadow,background-color] duration-300 hover:-translate-y-0.5'
  if (surface === 'inset') {
    return (
      <article
        aria-label={item.title}
        className={cn(
          shell,
          'rounded-2xl bg-[var(--glass-inset)] ring-1 ring-line/70 ring-inset hover:bg-[var(--glass-fill-hover)]',
          completed && 'opacity-85',
        )}
      >
        {body}
      </article>
    )
  }
  return (
    <Glass
      as="article"
      variant="panel"
      radius={20}
      aria-label={item.title}
      className={cn(shell, 'rounded-[20px]', completed && 'opacity-85')}
    >
      {body}
    </Glass>
  )
}

/**
 * A round glass button in a card's top right corner that adds the next level down. It sits
 * above the card's stretched link, so pressing it never opens the card.
 */
export function CornerAdd({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="glass absolute top-3 right-3 z-10 inline-flex size-9 items-center justify-center rounded-full text-muted transition-[color,transform] duration-300 hover:scale-105 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      onClick={(event: MouseEvent) => {
        event.preventDefault()
        onClick()
      }}
    >
      <Plus className="size-4" aria-hidden />
    </button>
  )
}

export function GoalCard({
  goal,
  actions,
  surface,
  showPath,
  onAddMilestone,
}: {
  goal: QuestGoal
  actions?: ReactNode
  surface?: 'glass' | 'inset'
  showPath?: boolean
  onAddMilestone?: () => void
}) {
  return (
    <CardShell
      actions={actions}
      add={
        onAddMilestone === undefined
          ? undefined
          : { label: `Add a milestone to ${goal.title}`, onClick: onAddMilestone }
      }
      surface={surface}
      showPath={showPath}
      kind="goal"
      item={goal}
      href={`/quests/goals/${goal.id}`}
      date={goal.due_on === null ? null : `Due ${questDateLabel(goal.due_on)}`}
      counts={[countLabel(goal.milestone_count, 'milestone')]}
    />
  )
}

export function SideQuestCard({
  quest,
  onAddChapter,
}: {
  quest: SideQuest
  onAddChapter?: () => void
}) {
  return (
    <CardShell
      add={
        onAddChapter === undefined
          ? undefined
          : { label: `Add a chapter to ${quest.title}`, onClick: onAddChapter }
      }
      kind="side_quest"
      item={quest}
      href={`/quests/side-quests/${quest.id}`}
      date={quest.due_on === null ? null : `Due ${questDateLabel(quest.due_on)}`}
      counts={quest.chapter_count > 0 ? [countLabel(quest.chapter_count, 'chapter')] : []}
      compact
    />
  )
}
