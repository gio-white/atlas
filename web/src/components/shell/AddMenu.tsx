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

/** The header's Add button: what the open page creates (`useHeaderAdd`), then a task for the
 * Inbox and an entry for a metric, which it offers everywhere. */
export function AddMenu({
  pageActions,
  onTask,
  onEntry,
}: {
  pageActions: AddAction[]
  onTask: () => void
  onEntry: () => void
}) {
  return (
    // Not modal: its items open dialogs, and a modal menu closing under a dialog leaves the
    // page unclickable once that dialog closes.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" className="add-pill press rounded-full px-3.5 font-semibold">
          <Plus className="size-4" aria-hidden />
          Add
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
