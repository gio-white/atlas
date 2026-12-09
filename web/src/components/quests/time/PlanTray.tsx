import { ChevronDown, Clock3, GripVertical, Sunrise } from 'lucide-react'
import { useState } from 'react'

import { Glass } from '@/components/glass/Glass'
import { LEVEL_TONES } from '@/components/quests/QuestVisuals'
import type { QuestTask, RescheduleItem } from '@/lib/api'
import { formatMinutes } from '@/lib/format'
import { DRAG_TYPE, encodeDrag, rescheduleNote, sessionMinutes } from '@/lib/planDrag'
import { cn } from '@/lib/utils'

export type TrayTab = 'next' | 'all' | 'reschedule'

const TABS: { id: TrayTab; label: string; short: string }[] = [
  { id: 'next', label: 'Next up', short: 'Next' },
  { id: 'all', label: 'Unscheduled', short: 'All' },
  { id: 'reschedule', label: 'Needs a new time', short: 'New time' },
]

/**
 * The shelf above the calendar: tasks with no upcoming session, as chips you drag onto a day
 * (or tap, then tap a time). Three layers: each goal's and side quest's Next up, every open
 * task that is unscheduled, and past work that needs a new time, which also offers a one-tap
 * "Tomorrow 9:00". The lists come from the API and ignore the week shown.
 */
export function PlanTray({
  nextUp,
  unscheduled,
  toReschedule,
  armed,
  onArm,
  onDragTask,
  onDragEnd,
  onTomorrow,
}: {
  nextUp: QuestTask[]
  unscheduled: QuestTask[]
  toReschedule: RescheduleItem[]
  armed: number | null
  onArm: (task: QuestTask | null) => void
  onDragTask: (task: QuestTask) => void
  onDragEnd: () => void
  onTomorrow: (item: RescheduleItem) => void
}) {
  const [tab, setTab] = useState<TrayTab>(toReschedule.length > 0 ? 'reschedule' : 'next')
  const [open, setOpen] = useState(true)
  const counts: Record<TrayTab, number> = {
    next: nextUp.length,
    all: unscheduled.length,
    reschedule: toReschedule.length,
  }

  return (
    <Glass
      as="section"
      variant="panel"
      radius={20}
      aria-label="Tasks to plan"
      className="relative flex flex-col gap-3 rounded-[20px] p-3"
      data-testid="plan-tray"
    >
      <div className="flex items-center justify-between gap-2">
        <fieldset
          aria-label="Show"
          className="flex min-w-0 gap-1 overflow-x-auto rounded-full bg-[var(--glass-inset)] p-1 ring-1 ring-line/60 ring-inset [scrollbar-width:none]"
        >
          {TABS.map(({ id, label, short }) => {
            const active = tab === id
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setTab(id)
                  setOpen(true)
                }}
                className={cn(
                  'inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm sm:px-3 font-medium whitespace-nowrap transition-[background-color,color,box-shadow] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                  active ? 'glass-thumb text-ink' : 'text-muted hover:text-ink',
                )}
              >
                <span className="sm:hidden" aria-hidden>
                  {short}
                </span>
                <span className="max-sm:sr-only">{label}</span>
                <span
                  className={cn(
                    'min-w-5 rounded-full px-1.5 text-xs tabular-nums',
                    id === 'reschedule' && counts[id] > 0
                      ? 'bg-warn/20 text-warn'
                      : 'bg-[var(--glass-fill-hover)] text-muted',
                  )}
                >
                  {counts[id]}
                </span>
              </button>
            )
          })}
        </fieldset>
        <div className="flex shrink-0 items-center gap-2">
          <p className="hidden text-xs text-muted lg:block">
            Drag onto a day, or tap a task then a time.
          </p>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="plan-tray-body"
            onClick={() => setOpen((value) => !value)}
            className="inline-flex size-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-[var(--glass-fill-hover)] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
          >
            <ChevronDown
              className={cn('size-4 transition-transform', !open && '-rotate-90')}
              aria-hidden
            />
            <span className="sr-only">{open ? 'Hide tasks' : 'Show tasks'}</span>
          </button>
        </div>
      </div>

      <div id="plan-tray-body" className="fold" data-open={open} inert={!open}>
        <div>
          {tab === 'reschedule' ? (
            <ChipRow empty="Nothing waiting: every past session is settled.">
              {toReschedule.map((item) => (
                <TaskChip
                  key={item.task.id}
                  task={item.task}
                  note={rescheduleNote(item.reason, item.block, item.task.due_on)}
                  warn
                  armed={armed === item.task.id}
                  onArm={onArm}
                  onDragTask={onDragTask}
                  onDragEnd={onDragEnd}
                  action={
                    <button
                      type="button"
                      onClick={() => onTomorrow(item)}
                      className="inline-flex min-h-7 items-center gap-1 rounded-full bg-[var(--glass-fill-hover)] px-2.5 text-xs font-medium text-ink ring-1 ring-line/60 transition-colors ring-inset hover:bg-[var(--glass-fill-active)] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                      aria-label={`Plan ${item.task.title} tomorrow at 9:00`}
                    >
                      <Sunrise className="size-3.5" aria-hidden />
                      Tomorrow 9:00
                    </button>
                  }
                />
              ))}
            </ChipRow>
          ) : (
            <ChipRow
              empty={
                tab === 'next'
                  ? 'Every next action has a session.'
                  : 'Every open task has a session.'
              }
            >
              {(tab === 'next' ? nextUp : unscheduled).map((task) => (
                <TaskChip
                  key={task.id}
                  task={task}
                  armed={armed === task.id}
                  onArm={onArm}
                  onDragTask={onDragTask}
                  onDragEnd={onDragEnd}
                />
              ))}
            </ChipRow>
          )}
        </div>
      </div>
    </Glass>
  )
}

function ChipRow({ empty, children }: { empty: string; children: React.ReactNode[] }) {
  if (children.length === 0) return <p className="px-1 py-3 text-sm text-muted">{empty}</p>
  return (
    <ul className="-mx-2 flex snap-x scroll-px-2 gap-2 overflow-x-auto px-2 pt-1 pb-2 [scrollbar-width:thin]">
      {children}
    </ul>
  )
}

function TaskChip({
  task,
  note,
  warn = false,
  armed,
  action,
  onArm,
  onDragTask,
  onDragEnd,
}: {
  task: QuestTask
  note?: string
  warn?: boolean
  armed: boolean
  action?: React.ReactNode
  onArm: (task: QuestTask | null) => void
  onDragTask: (task: QuestTask) => void
  onDragEnd: () => void
}) {
  const parent = task.parent
  const tone = LEVEL_TONES[parent?.kind ?? 'task']
  const minutes = sessionMinutes(task)
  return (
    <li
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, encodeDrag({ kind: 'task', taskId: task.id }))
        event.dataTransfer.effectAllowed = 'move'
        onDragTask(task)
      }}
      onDragEnd={onDragEnd}
      data-testid={`tray-task-${task.id}`}
      className={cn(
        'group flex w-60 shrink-0 snap-start cursor-grab flex-col gap-1.5 rounded-2xl bg-[var(--glass-inset)] p-2.5 ring-1 ring-inset transition-[box-shadow,background-color,transform] hover:-translate-y-px hover:bg-[var(--glass-fill-hover)] active:cursor-grabbing',
        armed ? 'ring-2 ring-accent' : warn ? 'ring-warn/40' : 'ring-line/60',
      )}
    >
      <button
        type="button"
        aria-pressed={armed}
        onClick={() => onArm(armed ? null : task)}
        className="flex min-w-0 flex-col gap-1 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
        aria-label={`${armed ? 'Cancel placing' : 'Place'} ${task.title}`}
      >
        {parent !== null && (
          <span
            className={cn('flex min-w-0 items-center gap-1.5 text-[11px] font-medium', tone.text)}
          >
            <span className={cn('size-1.5 shrink-0 rounded-full', tone.solid)} aria-hidden />
            <span className="truncate">{parent.title}</span>
          </span>
        )}
        <span className="flex items-start gap-1">
          <span className="line-clamp-2 flex-1 text-sm font-medium text-ink">{task.title}</span>
          <GripVertical
            className="mt-0.5 size-3.5 shrink-0 text-muted opacity-60 transition-opacity group-hover:opacity-100"
            aria-hidden
          />
        </span>
      </button>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Clock3 className="size-3" aria-hidden />
          {formatMinutes(minutes)}
        </span>
        {task.status === 'in_progress' && <span className="text-accent">In progress</span>}
        {task.priority === 'high' && <span className="text-warn">High</span>}
        {note !== undefined && <span className={cn(warn && 'text-warn')}>{note}</span>}
      </div>
      {armed && <p className="text-xs font-medium text-accent">Now tap a time on the calendar</p>}
      {action !== undefined && <div className="flex">{action}</div>}
    </li>
  )
}
