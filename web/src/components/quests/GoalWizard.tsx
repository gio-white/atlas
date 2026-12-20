import { type FormEvent, useEffect, useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  type Ambition,
  createMilestone,
  createQuestGoal,
  createQuestTask,
  listAmbitions,
} from '@/lib/api'
import { parseFirstSteps } from '@/lib/quests'
import { cn } from '@/lib/utils'

import { DateField, focusOnMount } from './Pickers'
import { LevelIcon } from './QuestVisuals'
import { errorMessage } from './useQuestView'

const STEPS = ['The outcome', 'When it is done', 'First steps'] as const

const TEXTAREA =
  'w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

/**
 * A new goal in three short steps: the outcome and why it matters, what done means and by when,
 * then the first steps (milestones with their tasks, or tasks). Only the title is required;
 * every other field can be skipped. Saving opens the new goal.
 */
export function GoalWizard({
  open,
  onOpenChange,
  ambitionId = null,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  ambitionId?: number | null
  onSaved?: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open && (
          <WizardForm
            ambitionId={ambitionId}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function WizardForm({
  ambitionId,
  onClose,
  onSaved,
}: {
  ambitionId: number | null
  onClose: () => void
  onSaved?: () => void
}) {
  const id = useId()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [title, setTitle] = useState('')
  const [why, setWhy] = useState('')
  const [ambition, setAmbition] = useState(ambitionId === null ? '' : String(ambitionId))
  const [ambitions, setAmbitions] = useState<Ambition[]>([])
  const [doneMeans, setDoneMeans] = useState('')
  const [due, setDue] = useState('')
  const [firstSteps, setFirstSteps] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const steps = parseFirstSteps(firstSteps)

  useEffect(() => {
    listAmbitions()
      .then((all) => setAmbitions(all.filter((item) => item.status === 'active')))
      .catch(() => setAmbitions([]))
  }, [])

  function next(event: FormEvent) {
    event.preventDefault()
    if (title.trim() === '') {
      setStep(0)
      setError('Give the goal a title.')
      return
    }
    setError(null)
    if (step < STEPS.length - 1) setStep(step + 1)
    else void save()
  }

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const goal = await createQuestGoal({
        title: title.trim(),
        description: why.trim() === '' ? null : why.trim(),
        success_description: doneMeans.trim() === '' ? null : doneMeans.trim(),
        due_on: due === '' ? null : due,
        ambition_id: ambition === '' ? null : Number(ambition),
      })
      for (const item of steps) {
        if (item.tasks.length === 0) {
          await createQuestTask({ title: item.title, parent_kind: 'goal', parent_id: goal.id })
          continue
        }
        const milestone = await createMilestone({ title: item.title, goal_id: goal.id })
        for (const task of item.tasks) {
          await createQuestTask({ title: task, parent_kind: 'milestone', parent_id: milestone.id })
        }
      }
      onSaved?.()
      onClose()
      navigate(`/quests/goals/${goal.id}`)
    } catch (caught) {
      setError(errorMessage(caught, "Couldn't save the goal."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={next}>
      <DialogHeader>
        <DialogTitle>New goal</DialogTitle>
        <DialogDescription>
          Step {step + 1} of {STEPS.length}: {STEPS[step]}
        </DialogDescription>
      </DialogHeader>
      <ol className="flex gap-1.5" aria-hidden>
        {STEPS.map((name, index) => (
          <li
            key={name}
            className={cn(
              'h-1 flex-1 rounded-full motion-safe:transition-colors',
              index <= step ? 'bg-accent' : 'bg-line',
            )}
          />
        ))}
      </ol>

      {step === 0 && (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-title`}>What do you want to reach?</Label>
            <Input
              id={`${id}-title`}
              autoFocus
              placeholder="An outcome, like “Move to Copenhagen”"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-why`}>Why it matters (optional)</Label>
            <textarea
              id={`${id}-why`}
              rows={2}
              className={TEXTAREA}
              placeholder="The reason you will come back to on a slow week"
              value={why}
              onChange={(event) => setWhy(event.target.value)}
            />
          </div>
          {ambitions.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-ambition`}>Part of an ambition (optional)</Label>
              <Select
                id={`${id}-ambition`}
                value={ambition}
                onChange={(event) => setAmbition(event.target.value)}
              >
                <option value="">No ambition</option>
                {ambitions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </>
      )}

      {step === 1 && (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-done`}>Done means (optional)</Label>
            <textarea
              id={`${id}-done`}
              rows={2}
              ref={focusOnMount}
              className={TEXTAREA}
              placeholder="How you will know it is reached, like “Signed a lease in Copenhagen”"
              value={doneMeans}
              onChange={(event) => setDoneMeans(event.target.value)}
            />
          </div>
          <DateField label="Due date (optional)" value={due} onChange={setDue} presets="goal" />
        </>
      )}

      {step === 2 && (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-steps`}>First steps (optional)</Label>
            <textarea
              id={`${id}-steps`}
              rows={5}
              ref={focusOnMount}
              className={TEXTAREA}
              placeholder={'Find a flat\n  Set a budget\n  Write to three agencies\nBook a visit'}
              value={firstSteps}
              onChange={(event) => setFirstSteps(event.target.value)}
            />
            <p className="text-xs text-muted">
              One step per line. Indent the lines under a step to make it a milestone with tasks.
            </p>
          </div>
          {steps.length > 0 && (
            <ul aria-label="What will be created" className="flex flex-col gap-1 text-sm">
              {steps.map((item) => (
                <li key={item.title} className="flex flex-col gap-1">
                  <span className="flex items-center gap-2 text-ink">
                    <LevelIcon kind={item.tasks.length > 0 ? 'milestone' : 'task'} label />
                    {item.title}
                  </span>
                  {item.tasks.map((task) => (
                    <span key={task} className="ml-6 flex items-center gap-2 text-muted">
                      <LevelIcon kind="task" label />
                      {task}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {error !== null && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        {step > 0 ? (
          <Button type="button" variant="ghost" onClick={() => setStep(step - 1)}>
            Back
          </Button>
        ) : (
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        )}
        <div className="flex gap-2">
          {step > 0 && step < STEPS.length - 1 && (
            <Button type="button" variant="outline" onClick={() => setStep(step + 1)}>
              Skip
            </Button>
          )}
          <Button type="submit" disabled={busy}>
            {step < STEPS.length - 1 ? 'Next' : 'Create goal'}
          </Button>
        </div>
      </div>
    </form>
  )
}
