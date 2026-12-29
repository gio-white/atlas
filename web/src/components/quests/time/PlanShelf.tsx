import { Check, Clock3, Search, Sparkles, X } from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, useState } from 'react'

import { Glass } from '@/components/glass/Glass'
import { Segmented } from '@/components/glass/Segmented'
import { Input } from '@/components/ui/input'
import type { Plan, QuestTask, RescheduleItem, ScheduledBlock } from '@/lib/api'
import { shortDateLabel, shortDay, weekdayLabel } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { rescheduleNote, sessionMinutes, timeOf } from '@/lib/planDrag'
import { cn } from '@/lib/utils'

import { type Answer, taskColour } from './PlanGrid'
import type { DragStart } from './usePlanPointer'

type ShelfTab = 'plan' | 'past'
export type FreeTime = { date: string; minutes: number }

/** Tasks shown before a search field appears. */
const SEARCH_FROM = 8

/** What waits for a time, each task once: sessions to answer, past work that needs a new time
 * (`waiting`), each goal's next action, and the rest. */
export function shelfGroups(
  plan: Pick<Plan, 'not_scheduled' | 'unscheduled' | 'to_reschedule' | 'unconfirmed'> | null,
) {
  const waiting = plan?.to_reschedule ?? []
  // Sessions to answer whose task needs no new time: it has another session coming, or is done.
  const answers = (plan?.unconfirmed ?? []).filter(
    (item) => !waiting.some((other) => other.block?.id === item.block.id),
  )
  const next = (plan?.not_scheduled ?? []).filter(
    (task) => !waiting.some((other) => other.task.id === task.id),
  )
  const later = (plan?.unscheduled ?? []).filter(
    (task) => !next.some((other) => other.id === task.id),
  )
  return { answers, waiting, next, later }
}

/**
 * The tasks waiting for a time, beside the calendar (above it on a tablet, as a row that scrolls
 * sideways; a phone has `PhonePlan`). **To plan**: each goal's and side quest's next action first, then every other open
 * task without a session. **Past**: sessions still to answer and past work that needs a new time.
 * Drag a task onto a day, tap it and then a time, or take the next free time that fits.
 */
export function PlanShelf({
  nextUp,
  unscheduled,
  toReschedule,
  unconfirmed,
  armed,
  today,
  onArm,
  onBegin,
  freeFor,
  onPlace,
  onAnswer,
}: {
  nextUp: QuestTask[]
  unscheduled: QuestTask[]
  toReschedule: RescheduleItem[]
  unconfirmed: ScheduledBlock[]
  armed: number | null
  today: string
  onArm: (task: QuestTask | null) => void
  onBegin: (event: ReactPointerEvent<HTMLElement>, start: DragStart) => void
  /** The next free time a session of this length fits in, if any. */
  freeFor: (minutes: number) => FreeTime | null
  onPlace: (task: QuestTask, at: FreeTime) => void
  onAnswer: (item: ScheduledBlock, answer: Answer) => void
}) {
  const [tab, setTab] = useState<ShelfTab>('plan')
  const [query, setQuery] = useState('')

  const { answers, next, later } = shelfGroups({
    not_scheduled: nextUp,
    unscheduled,
    to_reschedule: toReschedule,
    unconfirmed,
  })
  const planCount = next.length + later.length
  const pastCount = answers.length + toReschedule.length

  const needle = query.trim().toLowerCase()
  const matches = (task: QuestTask) =>
    needle === '' ||
    `${task.title} ${task.path.map((ref) => ref.title).join(' ')}`.toLowerCase().includes(needle)

  const doneFor = ({ task, block, reason }: RescheduleItem) =>
    reason === 'unconfirmed' && block !== null ? () => onAnswer({ task, block }, 'done') : undefined

  const card = (task: QuestTask, extra: Partial<React.ComponentProps<typeof TaskCard>> = {}) => (
    <TaskCard
      key={task.id}
      task={task}
      today={today}
      armed={armed === task.id}
      onArm={onArm}
      onBegin={onBegin}
      free={freeFor(sessionMinutes(task))}
      onPlace={onPlace}
      {...extra}
    />
  )

  return (
    <Glass
      as="section"
      variant="panel"
      radius={32}
      aria-label="Tasks to plan"
      className="flex min-h-0 flex-col gap-2.5 rounded-card p-3 lg:h-full"
      data-testid="plan-shelf"
    >
      <Segmented
        label="Show"
        kind="choice"
        size="md"
        fill
        value={tab}
        onChange={setTab}
        options={[
          { id: 'plan', label: 'To plan', badge: <Count value={planCount} /> },
          { id: 'past', label: 'Past', badge: <Count value={pastCount} warn /> },
        ]}
      />
      {tab === 'plan' && planCount >= SEARCH_FROM && (
        <div className="relative max-lg:hidden">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <Input
            aria-label="Find a task"
            placeholder="Find a task"
            className="rounded-full pl-9"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      <div className="relative -mx-3 flex min-h-0 flex-1 gap-2 overflow-x-auto px-3 [scrollbar-width:none] max-lg:min-h-28 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:[scrollbar-gutter:stable] lg:[scrollbar-width:thin]">
        {tab === 'plan' ? (
          <>
            {planCount === 0 && <Empty>Every open task has a session.</Empty>}
            {planCount > 0 && !next.some(matches) && !later.some(matches) && (
              <Empty>No task matches.</Empty>
            )}
            <Group title="Next up">{next.filter(matches).map((task) => card(task))}</Group>
            <Group title="Later">{later.filter(matches).map((task) => card(task))}</Group>
          </>
        ) : (
          <>
            {pastCount === 0 && <Empty>Nothing waiting: every past session is settled.</Empty>}
            <Group title="Did it happen?">
              {answers.map((item) => (
                <AnswerCard key={item.block.id} item={item} onAnswer={onAnswer} />
              ))}
            </Group>
            <Group title="Needs a new time">
              {toReschedule.map((item) =>
                card(item.task, {
                  note: rescheduleNote(item.reason, item.block, item.task.due_on),
                  onDone: doneFor(item),
                }),
              )}
            </Group>
          </>
        )}
      </div>
    </Glass>
  )
}

function Count({ value, warn = false }: { value: number; warn?: boolean }) {
  return (
    <span
      className={cn(
        'min-w-5 rounded-full px-1.5 text-center text-xs tabular-nums',
        warn && value > 0 ? 'bg-warn/20 text-warn' : 'bg-[var(--glass-fill-hover)] text-muted',
      )}
    >
      {value}
    </span>
  )
}

function Empty({ children }: { children: string }) {
  return <p className="px-1 py-3 text-sm text-muted">{children}</p>
}

function Group({ title, children }: { title: string; children: React.ReactNode[] }) {
  if (children.length === 0) return null
  return (
    <div className="flex shrink-0 gap-2 lg:flex-col lg:gap-1.5 lg:pb-2">
      <h3 className="px-1 font-sans text-xs font-medium text-muted max-lg:sr-only">{title}</h3>
      <ul aria-label={title} className="contents">
        {children}
      </ul>
    </div>
  )
}

const CARD =
  'plan-task relative flex shrink-0 flex-col gap-1.5 rounded-[20px] p-2.5 pl-3.5 max-lg:w-60'

function CardHead({ task }: { task: QuestTask }) {
  return (
    <>
      {task.parent !== null && (
        <span className="block truncate text-2xs text-muted">{task.parent.title}</span>
      )}
      <span className="line-clamp-2 text-sm font-medium text-ink">{task.title}</span>
    </>
  )
}

function TaskCard({
  task,
  note,
  today,
  armed,
  free,
  onArm,
  onBegin,
  onPlace,
  onDone,
}: {
  task: QuestTask
  note?: string
  today: string
  armed: boolean
  free: FreeTime | null
  onArm: (task: QuestTask | null) => void
  onBegin: (event: ReactPointerEvent<HTMLElement>, start: DragStart) => void
  onPlace: (task: QuestTask, at: FreeTime) => void
  onDone?: () => void
}) {
  const minutes = sessionMinutes(task)
  const colour = taskColour(task)
  const when = free === null ? '' : `${freeDay(free.date, today)} ${timeOf(free.minutes)}`
  return (
    <li
      data-testid={`shelf-task-${task.id}`}
      data-armed={armed || undefined}
      onPointerDown={(event) =>
        onBegin(event, {
          mode: 'move',
          item: { kind: 'task', taskId: task.id },
          label: task.title,
          colour,
          minutes,
        })
      }
      className={cn(CARD, 'cursor-grab select-none [-webkit-touch-callout:none]')}
      style={{ '--tone': colour } as React.CSSProperties}
    >
      <button
        type="button"
        aria-pressed={armed}
        onClick={() => onArm(armed ? null : task)}
        className="min-w-0 cursor-[inherit] rounded-lg text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
        aria-label={`${armed ? 'Cancel placing' : 'Place'} ${task.title}`}
      >
        <CardHead task={task} />
        {/* The whole card is the target. */}
        <span className="absolute inset-0 rounded-[inherit]" aria-hidden />
      </button>
      {note !== undefined && <p className="truncate text-xs text-warn">{note}</p>}
      <div className="mt-auto flex min-h-7 items-center gap-2 text-xs text-muted">
        {onDone !== undefined ? (
          <Quick label={`Session done: ${task.title}`} onClick={onDone}>
            <Check className="size-3.5 text-done" strokeWidth={2.5} aria-hidden />
            It happened
          </Quick>
        ) : (
          <>
            <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
              <Clock3 className="size-3" aria-hidden />
              {formatMinutes(minutes)}
            </span>
            {note === undefined && task.due_on !== null && (
              <span
                className={cn('truncate', task.due_on < today && 'text-warn')}
                title={`Due ${shortDay(task.due_on)}`}
              >
                Due {shortDateLabel(task.due_on)}
              </span>
            )}
            {task.priority === 'high' && <span className="text-warn">High</span>}
          </>
        )}
        {free !== null && (
          <Quick
            className="ml-auto"
            label={`Plan ${task.title} ${when}`}
            title="The next free time it fits in"
            onClick={() => onPlace(task, free)}
          >
            <Sparkles className="size-3.5 text-accent" aria-hidden />
            {when}
          </Quick>
        )}
      </div>
    </li>
  )
}

function AnswerCard({
  item,
  onAnswer,
}: {
  item: ScheduledBlock
  onAnswer: (item: ScheduledBlock, answer: Answer) => void
}) {
  return (
    <li
      className={CARD}
      style={{ '--tone': taskColour(item.task) } as React.CSSProperties}
      data-testid={`answer-${item.block.id}`}
    >
      <div className="min-w-0">
        <CardHead task={item.task} />
      </div>
      <p className="truncate text-xs text-warn">
        {rescheduleNote('unconfirmed', item.block, null)}
      </p>
      <div className="mt-auto flex flex-wrap gap-1.5">
        <Quick label={`Session done: ${item.task.title}`} onClick={() => onAnswer(item, 'done')}>
          <Check className="size-3.5 text-done" strokeWidth={2.5} aria-hidden />
          It happened
        </Quick>
        <Quick label={`Didn’t happen: ${item.task.title}`} onClick={() => onAnswer(item, 'missed')}>
          <X className="size-3.5 text-warn" strokeWidth={2.5} aria-hidden />
          It didn’t
        </Quick>
      </div>
    </li>
  )
}

function Quick({
  label,
  title,
  className,
  onClick,
  children,
}: {
  label: string
  title?: string
  className?: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}
      className={cn(
        'relative inline-flex shrink-0 min-h-7 items-center gap-1.5 rounded-full bg-[var(--glass-fill-hover)] px-2.5 text-xs font-medium whitespace-nowrap text-ink tabular-nums transition-colors hover:bg-[var(--glass-fill-active)] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
        className,
      )}
    >
      {children}
    </button>
  )
}

/** "Today", "Fri" within a week, or "Fri 1 Jan". */
export function freeDay(date: string, today: string): string {
  const gap = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
  return gap === 0 ? 'Today' : gap < 7 ? weekdayLabel(date) : shortDay(date)
}
