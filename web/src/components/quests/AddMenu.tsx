import { Plus } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createQuestTask, type QuestKind } from '@/lib/api'

import { LevelIcon } from './QuestVisuals'
import { useOpenTask } from './TaskDrawer'
import { errorMessage } from './useQuestView'

export type AddOption = { kind: QuestKind; label: string; onSelect: () => void }

/**
 * The labelled "+" in a card's top right corner. It opens a menu of everything that can be
 * created there (a milestone, a task, …) and sits above the card's stretched link, so pressing
 * it never opens the card.
 */
export function CornerAdd({ title, options }: { title: string; options: AddOption[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Add to ${title}`}
        className="absolute top-3 right-3 z-10 inline-flex h-8 items-center gap-1 rounded-full bg-[var(--quiet-fill)] px-2 text-xs sm:px-3 font-medium text-ink transition-colors duration-200 hover:bg-[var(--quiet-fill-hover)] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none data-[state=open]:text-ink"
      >
        <Plus className="size-4" aria-hidden />
        <span className="max-sm:sr-only">Add</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="text-xs font-normal text-muted">
          Add to {title}
        </DropdownMenuLabel>
        {options.map((option) => (
          <DropdownMenuItem key={option.label} onSelect={option.onSelect}>
            <LevelIcon kind={option.kind} />
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A task straight onto an ambition, goal, milestone, or side quest; opens it once added. */
export function NewTaskDialog({
  parent,
  onOpenChange,
  onAdded,
}: {
  parent: {
    kind: 'ambition' | 'goal' | 'milestone' | 'side_quest'
    id: number
    title: string
  } | null
  onOpenChange: (open: boolean) => void
  onAdded: () => void
}) {
  return (
    <Dialog open={parent !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        {parent !== null && (
          <NewTaskForm parent={parent} onDone={() => onOpenChange(false)} onAdded={onAdded} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function NewTaskForm({
  parent,
  onDone,
  onAdded,
}: {
  parent: { kind: 'ambition' | 'goal' | 'milestone' | 'side_quest'; id: number; title: string }
  onDone: () => void
  onAdded: () => void
}) {
  const id = useId()
  const openTask = useOpenTask()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = title.trim()
    if (trimmed === '') {
      setError('Give it a title.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const task = await createQuestTask({
        title: trimmed,
        parent_kind: parent.kind,
        parent_id: parent.id,
      })
      onAdded()
      onDone()
      openTask(task.id)
    } catch (caught) {
      setError(errorMessage(caught, "Couldn't add the task."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>New task</DialogTitle>
        <DialogDescription>In {parent.title}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>What needs doing?</Label>
        <Input
          id={`${id}-title`}
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      {error !== null && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      <DialogActions>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          Add task
        </Button>
      </DialogActions>
    </form>
  )
}
