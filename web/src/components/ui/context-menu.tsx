import * as ContextMenuPrimitive from '@radix-ui/react-context-menu'
import { Check } from 'lucide-react'
import type { ComponentProps } from 'react'

import { ignoreWhileClosing, leaveWindowFocused } from '@/components/ui/leaving'
import { cn } from '@/lib/utils'

/**
 * A right-click menu (long press on touch) in the liquid-glass style: a small glass pane that
 * grows softly out of the pointer. Radix handles the pointer, the keyboard (the Menu key,
 * Shift+F10), focus, and closing.
 */
const ContextMenu = ContextMenuPrimitive.Root
const ContextMenuTrigger = ContextMenuPrimitive.Trigger
const ContextMenuGroup = ContextMenuPrimitive.Group
const ContextMenuRadioGroup = ContextMenuPrimitive.RadioGroup

function ContextMenuContent({
  className,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        data-slot="context-menu-content"
        collisionPadding={12}
        onCloseAutoFocus={leaveWindowFocused}
        className={cn(
          'glass glass-panel menu-pop relative z-50 flex min-w-60 flex-col rounded-2xl p-1.5 text-ink outline-none',
          className,
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  )
}

const ITEM =
  'relative flex min-h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-sm outline-none select-none motion-safe:transition-colors data-[disabled]:cursor-default data-[disabled]:opacity-50 data-[highlighted]:bg-[var(--glass-fill-active)]'

function ContextMenuItem({
  className,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Item>) {
  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
      onPointerLeave={ignoreWhileClosing}
      className={cn(ITEM, className)}
      {...props}
    />
  )
}

function ContextMenuRadioItem({
  className,
  children,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.RadioItem>) {
  return (
    <ContextMenuPrimitive.RadioItem
      data-slot="context-menu-radio-item"
      onPointerLeave={ignoreWhileClosing}
      className={cn(ITEM, 'pr-8', className)}
      {...props}
    >
      {children}
      <ContextMenuPrimitive.ItemIndicator className="absolute right-2.5 grid place-items-center">
        <Check className="size-4 text-accent" aria-hidden />
      </ContextMenuPrimitive.ItemIndicator>
    </ContextMenuPrimitive.RadioItem>
  )
}

function ContextMenuLabel({
  className,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Label>) {
  return (
    <ContextMenuPrimitive.Label
      className={cn(
        'px-2.5 pt-2 pb-1 text-2xs font-semibold tracking-wide text-muted uppercase',
        className,
      )}
      {...props}
    />
  )
}

function ContextMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      className={cn('mx-2 my-1 h-px bg-line', className)}
      {...props}
    />
  )
}

export {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
}
