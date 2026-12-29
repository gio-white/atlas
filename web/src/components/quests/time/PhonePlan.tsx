import {
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Sparkles,
  X,
} from 'lucide-react'
import type { ReactNode } from 'react'

import '@/components/quests/time/phonePlan.css'
import { PhoneCard, PhoneSheet } from '@/components/phone/PhoneCard'
import { WeekStrip } from '@/components/phone/WeekStrip'
import { Button } from '@/components/ui/button'
import type { Plan, QuestTask, ScheduledBlock } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { rescheduleNote, sessionMinutes, timeOf } from '@/lib/planDrag'
import { addDays, weekDays } from '@/lib/timeBlocks'

import type { Answer } from './PlanGrid'
import { type FreeTime, freeDay, shelfGroups } from './PlanShelf'

/** What the bar counts and its window lists. A session that is over is asked about first, even when
 * its task needs a new time: "No" moves it to those. */
function waitingFor(plan: Plan | null) {
  const { waiting, next, later } = shelfGroups(plan)
  const answers = plan?.unconfirmed ?? []
  const again = waiting.filter(({ block }) => !answers.some((item) => item.block.id === block?.id))
  return { answers, again, next, later, tasks: again.length + next.length + later.length }
}

/** The week over the day on a phone: press a day to open it, or go to another week at its ends. */
export function PlanWeek({
  monday,
  plan,
  today,
  shown,
  onShow,
}: {
  monday: string
  /** Null while it loads: the days are there, their bars follow. */
  plan: Plan | null
  today: string
  shown: string
  onShow: (day: string) => void
}) {
  return (
    <PhoneCard className="phone-plan-week">
      <button type="button" aria-label="Previous week" onClick={() => onShow(addDays(shown, -7))}>
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <WeekStrip
        days={weekDays(monday)}
        totals={plan?.days ?? []}
        today={today}
        shown={shown}
        onShow={onShow}
      />
      <button type="button" aria-label="Next week" onClick={() => onShow(addDays(shown, 7))}>
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </PhoneCard>
  )
}

/** The bar under the day: how many tasks wait for a time, or the task you are placing. */
export function PlanBar({
  plan,
  armed,
  onOpen,
  onChoose,
  onCancel,
}: {
  plan: Plan | null
  armed: QuestTask | null
  onOpen: () => void
  /** Pick the time in the session window instead of on the day. */
  onChoose: (task: QuestTask) => void
  onCancel: () => void
}) {
  if (armed !== null)
    return (
      <div role="status" className="phone-plan-bar" data-placing>
        <span>
          Press a time for <b>{armed.title}</b>
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChoose(armed)}>
          Choose a time…
        </Button>
        <button type="button" className="phone-plan-cancel" aria-label="Cancel" onClick={onCancel}>
          <X className="size-4" aria-hidden />
        </button>
      </div>
    )
  const { answers, tasks: count } = waitingFor(plan)
  return (
    <button
      type="button"
      className="phone-plan-bar"
      aria-haspopup="dialog"
      disabled={plan === null}
      onClick={onOpen}
    >
      <b>
        {plan === null
          ? 'Tasks to plan'
          : count === 0
            ? 'Every open task has a session'
            : `${count} ${count === 1 ? 'task' : 'tasks'} to plan`}
      </b>
      {answers.length > 0 && <span>{answers.length} to answer</span>}
      <ChevronUp className="size-4" aria-hidden />
    </button>
  )
}

/** What waits, in a window from the bottom: sessions to answer, then tasks. Press a task and then
 * a time on the day, or the next free time beside it. */
export function PlanTasks({
  plan,
  today,
  freeFor,
  onArm,
  onPlace,
  onAnswer,
  onClose,
}: {
  plan: Plan
  today: string
  freeFor: (minutes: number) => FreeTime | null
  onArm: (task: QuestTask) => void
  onPlace: (task: QuestTask, at: FreeTime) => void
  onAnswer: (item: ScheduledBlock, answer: Answer) => void
  onClose: () => void
}) {
  const { answers, again, next, later, tasks } = waitingFor(plan)
  const empty = answers.length + tasks === 0
  const row = (task: QuestTask, note: string) => {
    const free = freeFor(sessionMinutes(task))
    const when = free === null ? '' : `${freeDay(free.date, today)} ${timeOf(free.minutes)}`
    return (
      <li key={task.id} className="phone-task">
        <button
          type="button"
          onClick={() => {
            onArm(task)
            onClose()
          }}
        >
          {task.title}
          <small>{note}</small>
        </button>
        {free !== null && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Plan ${task.title} ${when}`}
            onClick={() => {
              onPlace(task, free)
              onClose()
            }}
          >
            <Sparkles className="size-3.5 text-accent" aria-hidden />
            {when}
          </Button>
        )}
      </li>
    )
  }
  const plain = (task: QuestTask) =>
    row(
      task,
      [
        formatMinutes(sessionMinutes(task)),
        task.due_on === null ? task.parent?.title : `Due ${shortDateLabel(task.due_on)}`,
      ]
        .filter(Boolean)
        .join(' · '),
    )
  return (
    <PhoneSheet
      title="Tasks to plan"
      text={empty ? 'Every open task has a session.' : 'Press a task, then a time.'}
      onClose={onClose}
    >
      <Group title="Did it happen?">
        {answers.map((item) => (
          <li key={item.block.id} className="phone-task">
            <p>
              {item.task.title}
              <small>{rescheduleNote('unconfirmed', item.block, null)}</small>
            </p>
            <Button
              size="sm"
              variant="secondary"
              aria-label={`Session done: ${item.task.title}`}
              onClick={() => onAnswer(item, 'done')}
            >
              <Check className="size-3.5 text-done" strokeWidth={2.5} aria-hidden />
              Yes
            </Button>
            <Button
              size="sm"
              variant="secondary"
              aria-label={`Didn’t happen: ${item.task.title}`}
              onClick={() => onAnswer(item, 'missed')}
            >
              <X className="size-3.5 text-warn" strokeWidth={2.5} aria-hidden />
              No
            </Button>
          </li>
        ))}
      </Group>
      <Group title="Needs a new time">
        {again.map(({ task, block, reason }) =>
          row(task, rescheduleNote(reason, block, task.due_on)),
        )}
      </Group>
      <Group title="Next up">{next.map(plain)}</Group>
      <Group title="Later">{later.map(plain)}</Group>
    </PhoneSheet>
  )
}

function Group({ title, children }: { title: string; children: ReactNode[] }) {
  if (children.length === 0) return null
  return (
    <section>
      <h3 className="text-xs font-medium text-muted">{title}</h3>
      <ul aria-label={title} className="phone-rows">
        {children}
      </ul>
    </section>
  )
}

/** The way back to today from another day, for the options window. */
export function BackToToday({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <Button type="button" variant="secondary" disabled={disabled} onClick={onClick}>
      <CalendarCheck className="size-4" aria-hidden />
      Go to today
    </Button>
  )
}
