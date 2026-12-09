import type { ReactElement } from 'react'

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ROW_ACTION_LABEL, type RowAction } from '@/lib/habits'

/** The row menu for one habit's day (habits brief §7): `children` is the element that opens it. */
export function DayMenu({
  actions,
  onAction,
  open,
  onOpenChange,
  disabled = false,
  children,
}: {
  actions: RowAction[]
  onAction: (action: RowAction) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  disabled?: boolean
  children: ReactElement
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.map((action) => (
          <DropdownMenuItem key={action} onSelect={() => onAction(action)}>
            {ROW_ACTION_LABEL[action]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The same day actions on right-click (long press on a phone), in the glass menu. A day you
 * tick still ticks on a click; right-click reaches Not done, Freeze, and Open habit. */
export function DayContextMenu({
  actions,
  onAction,
  disabled = false,
  children,
}: {
  actions: RowAction[]
  onAction: (action: RowAction) => void
  disabled?: boolean
  children: ReactElement
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={disabled}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        {actions.map((action) => (
          <ContextMenuItem key={action} onSelect={() => onAction(action)}>
            {ROW_ACTION_LABEL[action]}
          </ContextMenuItem>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  )
}
