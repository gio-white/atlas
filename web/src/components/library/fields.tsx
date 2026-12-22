import { ChevronDown, type LucideIcon } from 'lucide-react'
import type { ComponentProps, SelectHTMLAttributes } from 'react'

import { cn } from '@/lib/utils'

const CAPSULE =
  'h-9 w-full rounded-full bg-[var(--quiet-fill)] text-sm text-ink placeholder:text-muted hover:bg-[var(--quiet-fill-hover)] motion-safe:transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'

/** A text box in a page's toolbar: a quiet glass capsule with an icon, like the buttons beside it. */
export function CapsuleInput({
  icon: Icon,
  className,
  ...props
}: ComponentProps<'input'> & { icon: LucideIcon }) {
  return (
    <span className={cn('relative block', className)}>
      <Icon
        className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted"
        aria-hidden
      />
      <input className={cn(CAPSULE, 'pr-4 pl-10')} {...props} />
    </span>
  )
}

/** A list to pick from in a page's toolbar or a table row, as a quiet capsule. */
export function CapsuleSelect({
  className,
  small = false,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { small?: boolean }) {
  return (
    <span className={cn('relative inline-block', className)}>
      <select
        className={cn(
          CAPSULE,
          'cursor-pointer appearance-none truncate pr-8 pl-3.5 [&>option]:bg-surface',
          small && 'h-8 text-xs',
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-muted"
        aria-hidden
      />
    </span>
  )
}
