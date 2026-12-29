import { type ReactNode, useState } from 'react'

import {
  ApiError,
  cancelTimeBlock,
  completeTimeBlock,
  missTimeBlock,
  type ScheduledBlock,
} from '@/lib/api'
import { notifyInboxChanged } from '@/lib/quests'

import { TimeBlockDialog } from './TimeBlockDialog'
import { useOutcomeAchieved } from './useOutcome'

/** What a session row can do; each opens its own question or saves at once. */
export type SessionActions = {
  onSessionDone: (item: ScheduledBlock) => void
  onCancel: (item: ScheduledBlock) => void
  /** Didn't happen: for a session whose start has passed. */
  onMissed: (item: ScheduledBlock) => void
  onOutcome: (item: ScheduledBlock) => void
  onEdit: (item: ScheduledBlock) => void
  busy: boolean
}

/**
 * The session controls Home and Plan share. "Session done" calls only the block-complete
 * endpoint; "Outcome achieved" calls only the task update. A status line confirms each.
 */
export function useSessionActions(refresh: () => void | Promise<void>): {
  actions: SessionActions
  status: string | null
  error: string | null
  dialogs: ReactNode
} {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<ScheduledBlock | null>(null)
  /** The page, and the count on Quests. */
  const changed = async () => {
    notifyInboxChanged()
    await refresh()
  }
  const outcome = useOutcomeAchieved(async () => {
    setStatus('Task completed.')
    await changed()
  })

  async function run(action: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      await action()
      setStatus(done)
      await changed()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : failed)
    } finally {
      setBusy(false)
    }
  }

  const actions: SessionActions = {
    busy: busy || outcome.pendingId !== null,
    onSessionDone: ({ block, task }) =>
      void run(
        () => completeTimeBlock(block.id),
        `Session done. “${task.title}” stays open until you mark the outcome.`,
        'Couldn’t mark the session done.',
      ),
    onCancel: ({ block }) =>
      void run(
        () => cancelTimeBlock(block.id),
        'Session cancelled.',
        'Couldn’t cancel the session.',
      ),
    onMissed: ({ block }) =>
      void run(
        () => missTimeBlock(block.id),
        'Marked as didn’t happen.',
        'Couldn’t mark the session.',
      ),
    onOutcome: ({ task }) => {
      setStatus(null)
      outcome.request(task)
    },
    onEdit: (item) => setEditing(item),
  }

  const dialogs = (
    <>
      {outcome.dialog}
      <TimeBlockDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        block={editing?.block}
        task={editing?.task}
        onSaved={async () => {
          setStatus('Session updated.')
          await changed()
        }}
      />
    </>
  )

  return { actions, status, error: error ?? outcome.error, dialogs }
}
