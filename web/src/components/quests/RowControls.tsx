import { Ellipsis, GripVertical } from 'lucide-react'
import { type DragEvent, type ReactNode, useState } from 'react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { moveTo, type Positioned } from '@/lib/quests'
import { cn } from '@/lib/utils'

/**
 * Row controls show on hover or keyboard focus and always on touch screens. They keep their
 * space while hidden, so nothing moves when they appear (layout stability).
 */
export const HOVER_CONTROLS =
  'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100 motion-safe:transition-opacity motion-safe:duration-150'

/** The "…" menu of a row: edit, move, archive. Items are `DropdownMenuItem`s. */
export function RowMenu({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        className={cn(
          'rounded-full inline-flex size-9 shrink-0 items-center justify-center text-muted hover:bg-raised hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none data-[state=open]:opacity-100',
          className,
        )}
      >
        <Ellipsis className="size-4" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Drag handle for pointers; keyboard and touch use Move up / Move down in the row menu. */
export function DragHandle({ label, ...props }: { label: string } & DragProps) {
  return (
    <span
      {...props}
      role="img"
      aria-label={label}
      title="Drag to reorder"
      className={cn(
        'inline-flex size-6 shrink-0 cursor-grab items-center justify-center text-muted active:cursor-grabbing [@media(hover:none)]:hidden',
        HOVER_CONTROLS,
      )}
    >
      <GripVertical className="size-4" aria-hidden />
    </span>
  )
}

type DragProps = {
  draggable: boolean
  onDragStart: (event: DragEvent) => void
  onDragEnd: () => void
}

/**
 * Drag to reorder one list. `handle(index)` goes on the row's handle, `target(index)` on the
 * row itself; dropping sends the new positions through `commit`.
 */
export function useDragReorder(
  items: Positioned[],
  commit: (updates: Positioned[]) => Promise<void> | void,
) {
  const [from, setFrom] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)

  function handle(index: number): DragProps {
    return {
      draggable: true,
      onDragStart: (event) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', String(items[index]?.id ?? ''))
        setFrom(index)
      },
      onDragEnd: () => {
        setFrom(null)
        setOver(null)
      },
    }
  }

  function target(index: number) {
    return {
      onDragOver: (event: DragEvent) => {
        if (from === null) return
        event.preventDefault()
        if (over !== index) setOver(index)
      },
      onDrop: (event: DragEvent) => {
        if (from === null) return
        event.preventDefault()
        const updates = moveTo(items, from, index)
        setFrom(null)
        setOver(null)
        if (updates.length > 0) void commit(updates)
      },
      'data-drop-target': from !== null && over === index && from !== index ? '' : undefined,
    }
  }

  return { handle, target, dragging: from !== null }
}
