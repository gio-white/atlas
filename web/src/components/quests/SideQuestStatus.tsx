import { CalendarDays, Flame } from 'lucide-react'
import { Link } from 'react-router-dom'

import type { SideQuests } from '@/lib/api'
import { questDateLabel, sideQuestStatus } from '@/lib/quests'

import { Panel, PanelStat } from './Panel'
import { useOpenTask } from './TaskDrawer'

/**
 * The Side quests tab's status panel: active side quests and their tasks done, standalone tasks
 * done, the most urgent high-priority task, and the next deadline. Each item opens its task or
 * side quest. Every count is a sum of what the API sent (`sideQuestStatus`).
 */
export function SideQuestStatus({ view }: { view: SideQuests }) {
  const status = sideQuestStatus(view)
  const openTask = useOpenTask()
  const deadline = status.nextDeadline
  return (
    <Panel id="side-quest-status" title="Status">
      <dl className="grid grid-cols-2 gap-4">
        <PanelStat
          label="Active side quests"
          value={status.active}
          hint={
            status.totalTasks > 0 ? `${status.doneTasks} of ${status.totalTasks} tasks done` : null
          }
        />
        <PanelStat
          label="Standalone tasks"
          value={`${status.standaloneDone} of ${status.standaloneTotal}`}
          hint="done"
        />
      </dl>
      <div className="flex flex-col gap-1 border-t border-line pt-3">
        <h3 className="flex items-center gap-1.5 text-xs text-muted">
          <Flame className="size-3.5 text-accent" aria-hidden />
          Most urgent
        </h3>
        {status.urgent === null ? (
          <p className="text-sm text-muted">No high-priority tasks open.</p>
        ) : (
          <button
            type="button"
            className="-mx-2 flex min-h-10 flex-col items-start rounded-lg px-2 py-1 text-left hover:bg-raised"
            onClick={() => status.urgent !== null && openTask(status.urgent.id)}
          >
            <span className="text-sm font-medium text-ink">{status.urgent.title}</span>
            <span className="text-xs text-muted">
              {status.urgent.due_on === null
                ? 'High priority'
                : `High priority · Due ${questDateLabel(status.urgent.due_on)}`}
            </span>
          </button>
        )}
      </div>
      <div className="flex flex-col gap-1 border-t border-line pt-3">
        <h3 className="flex items-center gap-1.5 text-xs text-muted">
          <CalendarDays className="size-3.5 text-accent" aria-hidden />
          Next deadline
        </h3>
        {deadline === null ? (
          <p className="text-sm text-muted">Nothing has a due date.</p>
        ) : deadline.href !== null ? (
          <Link
            to={deadline.href}
            className="-mx-2 flex min-h-10 flex-col rounded-lg px-2 py-1 hover:bg-raised"
          >
            <span className="text-sm font-medium text-ink">{deadline.title}</span>
            <span className="text-xs text-muted">Due {questDateLabel(deadline.dueOn)}</span>
          </Link>
        ) : (
          <button
            type="button"
            className="-mx-2 flex min-h-10 flex-col items-start rounded-lg px-2 py-1 text-left hover:bg-raised"
            onClick={() => deadline.taskId !== null && openTask(deadline.taskId)}
          >
            <span className="text-sm font-medium text-ink">{deadline.title}</span>
            <span className="text-xs text-muted">Due {questDateLabel(deadline.dueOn)}</span>
          </button>
        )}
      </div>
    </Panel>
  )
}
