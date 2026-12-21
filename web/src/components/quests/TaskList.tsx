import {
  Archive,
  ArrowDown,
  ArrowUp,
  Circle,
  CircleCheck,
  CircleDot,
  FolderInput,
  PanelRightOpen,
  Plus,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'

import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  createQuestTask,
  organizeTask,
  type ParentKind,
  type QuestTask,
  type TaskCreate,
  updateQuestTask,
} from '@/lib/api'
import {
  estimateLabel,
  type Positioned,
  pathLabel,
  questDateLabel,
  reorder,
  TASK_STATUS_LABELS,
  weightTag,
} from '@/lib/quests'
import { cn } from '@/lib/utils'

import { DragHandle, HOVER_CONTROLS, RowMenu, useDragReorder } from './RowControls'
import { useOpenTask } from './TaskDrawer'
import { errorMessage } from './useQuestView'

export type TaskHome = { kind: ParentKind; id: number } | 'standalone'

/** A place a task can move to from its row menu: another chapter, or the milestone itself. */
export type TaskDestination = { label: string; kind: ParentKind; id: number }

/** Round checkbox: completing a task is always this explicit click (or the drawer). */
export function TaskCheck({
  task,
  onChanged,
  onError,
}: {
  task: QuestTask
  onChanged: () => void
  onError?: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const done = task.status === 'completed'
  return (
    <button
      type="button"
      disabled={busy}
      aria-label={done ? `Reopen ${task.title}` : `Mark ${task.title} done`}
      className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-full motion-safe:transition-colors',
        done ? 'text-good' : 'text-muted hover:text-accent',
      )}
      onClick={async () => {
        setBusy(true)
        try {
          await updateQuestTask(task.id, { status: done ? 'todo' : 'completed' })
          onChanged()
        } catch (caught) {
          onError?.(errorMessage(caught, "Couldn't update the task."))
        } finally {
          setBusy(false)
        }
      }}
    >
      <TaskStatusIcon status={task.status} className="size-5" />
    </button>
  )
}

/** Done = check, in progress = dot, to do = empty circle; the same everywhere a task shows. */
export function TaskStatusIcon({
  status,
  className,
}: {
  status: QuestTask['status']
  className?: string
}) {
  const Icon = status === 'completed' ? CircleCheck : status === 'in_progress' ? CircleDot : Circle
  return <Icon className={className} aria-hidden />
}

export function TaskRow({
  task,
  onChanged,
  onError,
  showContext = false,
  onMove,
  canMoveUp = false,
  canMoveDown = false,
  destinations = [],
  drag,
  compact = false,
}: {
  task: QuestTask
  onChanged: () => void
  onError?: (message: string) => void
  showContext?: boolean
  onMove?: (direction: -1 | 1) => void
  canMoveUp?: boolean
  canMoveDown?: boolean
  /** Other chapters (or the milestone) this task can move to from its menu. */
  destinations?: TaskDestination[]
  drag?: { handle: ReturnType<ReturnType<typeof useDragReorder>['handle']>; target: object }
  compact?: boolean
}) {
  const openTask = useOpenTask()
  const done = task.status === 'completed'
  const counts = weightTag(task)
  const estimate = estimateLabel(task.estimate_minutes)
  const meta: string[] = []
  if (task.status === 'in_progress') meta.push(TASK_STATUS_LABELS.in_progress)
  if (task.priority === 'high' && !done) meta.push('High priority')
  if (task.due_on !== null) meta.push(`Due ${questDateLabel(task.due_on)}`)
  if (estimate !== null) meta.push(`About ${estimate}`)
  const context = showContext && task.path.length > 0 ? pathLabel(task.path) : null

  async function act(action: () => Promise<unknown>, failure: string) {
    try {
      await action()
      onChanged()
    } catch (caught) {
      onError?.(errorMessage(caught, failure))
    }
  }

  return (
    <li
      id={`task-${task.id}`}
      {...drag?.target}
      className={cn(
        'group/row relative flex scroll-mt-24 items-center gap-1 rounded-xl pr-1 hover:bg-raised/60 data-[drop-target]:before:absolute data-[drop-target]:before:inset-x-2 data-[drop-target]:before:-top-px data-[drop-target]:before:h-0.5 data-[drop-target]:before:rounded-full data-[drop-target]:before:bg-accent',
        compact ? 'min-h-10' : 'min-h-12',
      )}
      data-testid="task-row"
    >
      {drag !== undefined && <DragHandle label={`Reorder ${task.title}`} {...drag.handle} />}
      <TaskCheck task={task} onChanged={onChanged} onError={onError} />
      <button
        type="button"
        className="min-w-0 flex-1 py-1.5 text-left"
        onClick={() => openTask(task.id)}
      >
        <span
          className={cn(
            'block text-sm break-words',
            done ? 'text-muted line-through decoration-muted/60' : 'text-ink',
          )}
        >
          {task.title}
        </span>
        {(meta.length > 0 || context !== null) && (
          <span className="block text-xs text-muted">
            {[context, ...meta].filter(Boolean).join(' · ')}
          </span>
        )}
      </button>
      {counts !== null && (
        <span
          className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-xs tabular-nums text-muted"
          title="You set how much this task counts toward its milestone"
        >
          {counts}
        </span>
      )}
      <RowMenu label={`More for ${task.title}`} className={HOVER_CONTROLS}>
        <DropdownMenuItem onSelect={() => openTask(task.id)}>
          <PanelRightOpen className="size-4 text-muted" aria-hidden />
          Open
        </DropdownMenuItem>
        {onMove !== undefined && canMoveUp && (
          <DropdownMenuItem onSelect={() => onMove(-1)}>
            <ArrowUp className="size-4 text-muted" aria-hidden />
            Move up
          </DropdownMenuItem>
        )}
        {onMove !== undefined && canMoveDown && (
          <DropdownMenuItem onSelect={() => onMove(1)}>
            <ArrowDown className="size-4 text-muted" aria-hidden />
            Move down
          </DropdownMenuItem>
        )}
        {destinations.map((place) => (
          <DropdownMenuItem
            key={`${place.kind}-${place.id}`}
            onSelect={() =>
              void act(
                () => organizeTask(task.id, { parent_kind: place.kind, parent_id: place.id }),
                "Couldn't move the task.",
              )
            }
          >
            <FolderInput className="size-4 text-muted" aria-hidden />
            {place.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem
          onSelect={() =>
            void act(
              () => updateQuestTask(task.id, { archived: true }),
              "Couldn't archive the task.",
            )
          }
        >
          <Archive className="size-4 text-muted" aria-hidden />
          Archive
        </DropdownMenuItem>
      </RowMenu>
    </li>
  )
}

/** Send the position updates for one up/down move, then reload. */
export async function moveSibling(
  items: { id: number; position: number }[],
  index: number,
  direction: -1 | 1,
  save: (id: number, position: number) => Promise<unknown>,
) {
  await savePositions(reorder(items, index, direction), save)
}

export async function savePositions(
  updates: Positioned[],
  save: (id: number, position: number) => Promise<unknown>,
) {
  for (const update of updates) {
    await save(update.id, update.position)
  }
}

export function TaskList({
  tasks,
  home,
  onChanged,
  reorderable = true,
  showContext = false,
  addLabel = 'Add a task',
  emptyHint,
  destinations = [],
  compact = false,
}: {
  tasks: QuestTask[]
  /** Where new tasks go; omit to hide the add control. */
  home?: TaskHome
  onChanged: () => void
  reorderable?: boolean
  showContext?: boolean
  addLabel?: string
  emptyHint?: string
  /** Other places in the same milestone or side quest a task can move to. */
  destinations?: TaskDestination[]
  compact?: boolean
}) {
  const [error, setError] = useState<string | null>(null)
  const save = (id: number, position: number) => updateQuestTask(id, { position })

  async function commit(updates: Positioned[]) {
    setError(null)
    try {
      await savePositions(updates, save)
    } catch (caught) {
      setError(errorMessage(caught, "Couldn't reorder the tasks."))
    } finally {
      onChanged()
    }
  }
  const drag = useDragReorder(tasks, commit)

  return (
    <div className="flex flex-col gap-1">
      {tasks.length === 0 && emptyHint !== undefined && (
        <p className="px-2 py-1 text-sm text-muted">{emptyHint}</p>
      )}
      {tasks.length > 0 && (
        <ul className="flex flex-col">
          {tasks.map((task, index) => (
            <TaskRow
              key={task.id}
              task={task}
              onChanged={onChanged}
              onError={setError}
              showContext={showContext}
              compact={compact}
              destinations={destinations}
              drag={
                reorderable && tasks.length > 1
                  ? { handle: drag.handle(index), target: drag.target(index) }
                  : undefined
              }
              onMove={
                reorderable && tasks.length > 1
                  ? (dir) => void commit(reorder(tasks, index, dir))
                  : undefined
              }
              canMoveUp={index > 0}
              canMoveDown={index < tasks.length - 1}
            />
          ))}
        </ul>
      )}
      {error !== null && (
        <p role="alert" className="px-2 text-sm text-bad">
          {error}
        </p>
      )}
      {home !== undefined && <AddTask home={home} label={addLabel} onAdded={onChanged} />}
    </div>
  )
}

export function AddTask({
  home,
  label,
  onAdded,
}: {
  home: TaskHome
  label: string
  onAdded: () => void
}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const trimmed = title.trim()
    if (trimmed === '') return
    setBusy(true)
    setError(null)
    const body: TaskCreate =
      home === 'standalone'
        ? { title: trimmed, standalone: true }
        : { title: trimmed, parent_kind: home.kind, parent_id: home.id }
    try {
      await createQuestTask(body)
      setTitle('')
      onAdded()
    } catch (caught) {
      setError(errorMessage(caught, "Couldn't add the task."))
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="inline-flex min-h-10 items-center gap-2 self-start rounded-lg px-2 text-sm text-muted hover:bg-raised hover:text-ink"
        onClick={() => setOpen(true)}
      >
        <Plus className="size-4" aria-hidden />
        {label}
      </button>
    )
  }
  return (
    <form className="flex flex-col gap-1 px-1" onSubmit={onSubmit}>
      <div className="flex items-center gap-2">
        <Circle className="ml-2 size-5 shrink-0 text-muted/60" aria-hidden />
        <Input
          autoFocus
          aria-label="New task title"
          placeholder="What needs doing? Press Enter to add"
          value={title}
          readOnly={busy}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setOpen(false)
              setTitle('')
            }
          }}
          onBlur={() => {
            if (title.trim() === '') setOpen(false)
          }}
        />
      </div>
      {error !== null && (
        <p role="alert" className="px-2 text-sm text-bad">
          {error}
        </p>
      )}
    </form>
  )
}
