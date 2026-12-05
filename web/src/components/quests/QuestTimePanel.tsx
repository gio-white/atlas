import { CalendarPlus } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import type { QuestTask, QuestTime, ScheduledBlock } from '@/lib/api'
import { formatMinutes } from '@/lib/format'

import { Panel, PanelStat } from './Panel'
import { SessionLine } from './time/SessionLine'
import { TimeBlockDialog } from './time/TimeBlockDialog'
import { errorMessage } from './useQuestView'

const SHOWN = 6

type Dialog = { kind: 'new' } | { kind: 'edit'; item: ScheduledBlock }

/**
 * Time and sessions on a goal or side quest page: time logged in done sessions, the estimate left
 * on open tasks, and the item's sessions, newest first (`GET /views/goals/{id}/time`). Plan a
 * session plans one for the next action (or lets you pick a task when there is none); pressing a
 * session opens it.
 * `version` changes whenever the page reloads, so the panel reloads with it.
 */
export function QuestTimePanel({
  load,
  version,
  nextAction,
  onChanged,
}: {
  load: () => Promise<QuestTime>
  version: number
  nextAction: QuestTask | null
  onChanged: () => void
}) {
  const [time, setTime] = useState<QuestTime | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [dialog, setDialog] = useState<Dialog | null>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the page’s reload signal
  useEffect(() => {
    let live = true
    load()
      .then((value) => {
        if (!live) return
        setTime(value)
        setError(null)
      })
      .catch((caught) => live && setError(errorMessage(caught, 'Couldn’t load the time.')))
    return () => {
      live = false
    }
  }, [load, version])

  const sessions = time?.sessions ?? []
  const shown = showAll ? sessions : sessions.slice(0, SHOWN)

  return (
    <Panel
      id="quest-time"
      title="Time and sessions"
      action={
        <Button type="button" size="sm" onClick={() => setDialog({ kind: 'new' })}>
          <CalendarPlus className="size-3.5" aria-hidden />
          Plan a session
        </Button>
      }
    >
      {error !== null && time === null ? (
        <p role="status" className="text-sm text-muted">
          {error}
        </p>
      ) : time === null ? (
        <div className="h-24 animate-pulse rounded-xl bg-raised" role="status">
          <span className="sr-only">Loading</span>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-4">
            <PanelStat
              label="Time logged"
              value={time.logged_minutes > 0 ? formatMinutes(time.logged_minutes) : 'None yet'}
              hint="in sessions marked done"
            />
            <PanelStat
              label="Estimate left"
              value={
                time.estimate_left_minutes > 0
                  ? formatMinutes(time.estimate_left_minutes)
                  : time.unestimated_tasks > 0
                    ? 'Not estimated'
                    : 'Nothing left'
              }
              hint={
                time.unestimated_tasks === 0
                  ? 'on open tasks'
                  : time.unestimated_tasks === 1
                    ? '1 open task has no estimate'
                    : `${time.unestimated_tasks} open tasks have no estimate`
              }
            />
          </dl>
          <div className="flex flex-col gap-1 border-t border-line pt-3">
            <h3 className="text-xs text-muted">Sessions</h3>
            {sessions.length === 0 ? (
              <p className="text-sm text-muted">No sessions yet.</p>
            ) : (
              <ul className="flex flex-col">
                {shown.map((item) => (
                  <SessionLine
                    key={item.block.id}
                    item={item}
                    showDay
                    onOpen={(chosen) => setDialog({ kind: 'edit', item: chosen })}
                  />
                ))}
              </ul>
            )}
            {sessions.length > SHOWN && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => setShowAll((value) => !value)}
              >
                {showAll ? 'Show fewer' : `Show all ${sessions.length}`}
              </Button>
            )}
          </div>
        </>
      )}
      <TimeBlockDialog
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        block={dialog?.kind === 'edit' ? dialog.item.block : null}
        task={dialog?.kind === 'edit' ? dialog.item.task : nextAction}
        onSaved={onChanged}
      />
    </Panel>
  )
}
