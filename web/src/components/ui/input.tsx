import type { ComponentProps } from 'react'

import { shortDay } from '@/lib/dates'
import { cn } from '@/lib/utils'

const FIELD =
  'h-9 w-full rounded-lg border border-line bg-canvas px-3 text-sm text-ink placeholder:text-muted motion-safe:transition-shadow motion-safe:duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

/** What a date or time box reads while you are not typing in it: "Mon 21 Dec 2026", "14:30". */
function written(type: string, value: string): string {
  if (value === '') return type === 'time' ? 'No time' : 'No date'
  return type === 'time' ? value.slice(0, 5) : `${shortDay(value)} ${value.slice(0, 4)}`
}

/**
 * The app's text box. A browser writes dates and times in its own language ("12/21/2026",
 * "02:30 PM"), so a date or time box shows Atlas's own form over the browser's until you focus
 * it to type.
 */
function Input({ className, type, value, ...props }: ComponentProps<'input'>) {
  if ((type === 'date' || type === 'time') && typeof value === 'string') {
    return (
      <span className={cn('date-field relative inline-flex h-9 w-full', className)}>
        <input
          type={type}
          value={value}
          className={cn(FIELD, 'h-full text-[length:inherit]')}
          {...props}
        />
        <span
          aria-hidden
          className={cn(
            'date-field-text pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm tabular-nums',
            value === '' ? 'text-muted' : 'text-ink',
          )}
        >
          {written(type, value)}
        </span>
      </span>
    )
  }
  return <input type={type} value={value} className={cn(FIELD, className)} {...props} />
}

export { Input }
