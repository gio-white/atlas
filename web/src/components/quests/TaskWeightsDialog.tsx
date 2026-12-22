import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { type QuestTask, setTaskWeights } from '@/lib/api'
import { evenWeights, rebalance } from '@/lib/quests'

import { TaskStatusIcon } from './TaskList'
import { errorMessage } from './useQuestView'

/** Whole percents from the API's shares, nudged so they add up to exactly 100. */
function startingWeights(tasks: QuestTask[]): Record<number, number> {
  if (tasks.every((task) => task.weight === null)) return evenWeights(tasks.map((task) => task.id))
  const rounded = Object.fromEntries(
    tasks.map((task) => [task.id, Math.round((task.weight_share ?? 0) * 100)]),
  )
  const drift = 100 - Object.values(rounded).reduce((sum, value) => sum + value, 0)
  if (drift !== 0 && tasks.length > 0) rounded[tasks[0].id] += drift
  return rounded
}

/**
 * How much each task counts toward its milestone or side quest, as percentages that always add
 * up to 100: changing one spreads the difference over the others. "Even split" clears them.
 */
export function TaskWeightsDialog({
  open,
  onOpenChange,
  parent,
  tasks,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  parent: { kind: 'milestone' | 'side_quest'; id: number; title: string }
  /** Every task in it, chapters included, in page order. */
  tasks: QuestTask[]
  onSaved: () => void
}) {
  const [weights, setWeights] = useState<Record<number, number>>(() => startingWeights(tasks))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ids = tasks.map((task) => task.id).join(',')

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the dialog opens or the task set changes
  useEffect(() => {
    if (open) {
      setWeights(startingWeights(tasks))
      setError(null)
    }
  }, [open, ids])

  async function save(next: Record<number, number> | null) {
    setBusy(true)
    setError(null)
    try {
      await setTaskWeights(parent, next)
      onSaved()
      onOpenChange(false)
    } catch (caught) {
      setError(errorMessage(caught, "Couldn't save the weights."))
    } finally {
      setBusy(false)
    }
  }

  const total = Object.values(weights).reduce((sum, value) => sum + value, 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>How much each task counts</DialogTitle>
          <DialogDescription>
            Share of “{parent.title}” for each task. They always add up to 100%: change one and the
            others adjust.
          </DialogDescription>
        </DialogHeader>
        {tasks.length === 0 ? (
          <p className="text-sm text-muted">Add tasks first.</p>
        ) : (
          <ul className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto" aria-label="Tasks">
            {tasks.map((task) => (
              <li key={task.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5">
                <TaskStatusIcon
                  status={task.status}
                  className={task.status === 'completed' ? 'size-4 text-done' : 'size-4 text-muted'}
                />
                <label htmlFor={`weight-${task.id}`} className="min-w-0 flex-1 text-sm text-ink">
                  {task.title}
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={weights[task.id] ?? 0}
                  aria-hidden
                  tabIndex={-1}
                  className="hidden w-28 accent-[var(--color-accent)] sm:block"
                  onChange={(event) =>
                    setWeights(rebalance(weights, task.id, Number(event.target.value)))
                  }
                />
                <span className="flex items-center gap-1">
                  <input
                    id={`weight-${task.id}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    value={weights[task.id] ?? 0}
                    className="h-9 w-16 rounded-lg border border-line bg-canvas px-2 text-right text-base tabular-nums text-ink sm:text-sm"
                    onChange={(event) =>
                      setWeights(rebalance(weights, task.id, Number(event.target.value || 0)))
                    }
                  />
                  <span className="text-sm text-muted">%</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted" role="status">
          Total {total}%
        </p>
        {error !== null && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            className="mr-auto"
            disabled={busy || tasks.length === 0}
            onClick={() => void save(null)}
          >
            Even split
          </Button>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || tasks.length === 0 || total !== 100}
            onClick={() => void save(weights)}
          >
            Save weights
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
