import { CalendarClock, CircleAlert, ListTodo } from 'lucide-react'

import type { SessionActions } from '@/components/quests/time/SessionRow'
import { SessionRow } from '@/components/quests/time/SessionRow'
import { TaskLine } from '@/components/quests/time/TaskLine'
import type { QuestTask, TodayQuests } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'

import { BlockEmpty, HomeBlock } from './HomeBlock'

type QuestBlockProps = {
  today: TodayQuests | null
  search: string
  className?: string
}

/** Sessions whose time has passed without an answer. Shown only when there are some. */
export function ToConfirmBlock({
  today,
  search,
  actions,
  className,
}: QuestBlockProps & { actions: SessionActions }) {
  if (today === null || today.unconfirmed.length === 0) return null
  const count = today.unconfirmed.length
  return (
    <HomeBlock
      id="to-confirm"
      title="To confirm"
      icon={CircleAlert}
      tone="accent"
      search={search}
      className={`border-warn/40 ${className ?? ''}`}
    >
      <p className="text-sm text-muted">
        {count === 1 ? '1 session to confirm' : `${count} sessions to confirm`}
      </p>
      <ol className="flex flex-col gap-3">
        {today.unconfirmed.map((item) => (
          <SessionRow key={item.block.id} item={item} actions={actions} showDay unconfirmed />
        ))}
      </ol>
    </HomeBlock>
  )
}

export function DueTodayBlock({
  today,
  search,
  onSchedule,
  className,
}: QuestBlockProps & { onSchedule: (task: QuestTask) => void }) {
  return (
    <HomeBlock
      id="due-today"
      title="Due today"
      icon={CalendarClock}
      search={search}
      unavailable={today === null}
      className={className}
    >
      {today !== null &&
        (today.due_today.length === 0 ? (
          <BlockEmpty>Nothing due today.</BlockEmpty>
        ) : (
          <ul className="divide-y divide-line">
            {today.due_today.map((task) => (
              <TaskLine
                key={task.id}
                task={task}
                onSchedule={onSchedule}
                meta={<DueLabel due={task.due_on} today={today.date} />}
              />
            ))}
          </ul>
        ))}
    </HomeBlock>
  )
}

export function UpNextBlock({
  today,
  search,
  onSchedule,
  className,
}: QuestBlockProps & { onSchedule: (task: QuestTask) => void }) {
  return (
    <HomeBlock
      id="up-next"
      title="Up next"
      icon={ListTodo}
      search={search}
      unavailable={today === null}
      className={className}
    >
      {today !== null &&
        (today.up_next.length === 0 ? (
          <BlockEmpty>No next steps yet. Add tasks to your quests.</BlockEmpty>
        ) : (
          <ul className="divide-y divide-line">
            {today.up_next.map((task) => (
              <TaskLine key={task.id} task={task} onSchedule={onSchedule} />
            ))}
          </ul>
        ))}
    </HomeBlock>
  )
}

function DueLabel({ due, today }: { due: string | null; today: string }) {
  if (due === null) return null
  if (due < today)
    return <span className="font-medium text-bad">Overdue · {shortDateLabel(due)}</span>
  return <span className="font-medium text-warn">Due today</span>
}
