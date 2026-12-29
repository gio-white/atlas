import { CircleCheck, PenLine, Plus } from 'lucide-react'

import type { AddAction } from '@/components/shell/useHeaderAdd'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

/** The header's Add button: what the open page creates (`useHeaderAdd`), then a task for the
 * Inbox and an entry for a metric, which it offers everywhere. `round` is the + alone, for a phone. */
export function AddMenu({
  pageActions,
  onTask,
  onEntry,
  round = false,
}: {
  pageActions: AddAction[]
  onTask: () => void
  onEntry: () => void
  round?: boolean
}) {
  return (
    // Not modal: its items open dialogs, and a modal menu closing under a dialog leaves the
    // page unclickable once that dialog closes.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          aria-label={round ? 'Add' : undefined}
          className={cn('add-pill press font-semibold', round ? 'size-11 shrink-0 px-0' : 'px-3.5')}
        >
          <Plus className={round ? 'size-5' : 'size-4'} aria-hidden />
          {!round && 'Add'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {pageActions.map(({ label, icon: Icon, onSelect }) => (
          <DropdownMenuItem key={label} onSelect={onSelect}>
            <Icon className="size-4 text-accent" aria-hidden />
            {label}
          </DropdownMenuItem>
        ))}
        {pageActions.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={onTask}>
          <CircleCheck className="size-4 text-muted" aria-hidden />
          Task
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onEntry}>
          <PenLine className="size-4 text-muted" aria-hidden />
          Entry
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
