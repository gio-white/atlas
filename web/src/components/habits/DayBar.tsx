import { Snowflake } from 'lucide-react'

import type { BarTone } from '@/lib/habitsPage'
import { cn } from '@/lib/utils'

const HATCH =
  'repeating-linear-gradient(135deg, color-mix(in oklab, var(--data-neutral) 55%, transparent) 0 3px, transparent 3px 7px)'

/**
 * One day of a habit as a bar that fills with colour (see `BarTone`). `share` fills an In
 * progress bar from the left; `size` is `slim` for the Month view and `sm` for the legend.
 */
export function DayBar({
  tone,
  share = 0,
  size = 'md',
}: {
  tone: BarTone
  share?: number
  size?: 'md' | 'slim' | 'sm'
}) {
  const box =
    size === 'sm'
      ? 'h-2.5 w-5 rounded-[4px]'
      : size === 'slim'
        ? 'h-7 w-full rounded-md'
        : 'h-8 w-full rounded-lg'
  if (tone === 'off') {
    return (
      <span className={cn('flex items-center justify-center', box)} aria-hidden>
        <span
          className={cn(
            'h-0.5 rounded-full bg-line',
            size === 'sm' ? 'w-3' : size === 'slim' ? 'w-2' : 'w-3.5',
          )}
        />
      </span>
    )
  }
  return (
    <span
      aria-hidden
      className={cn(
        'relative block overflow-hidden motion-safe:transition-[background-color,box-shadow] motion-safe:duration-500',
        box,
        tone === 'done' &&
          'bg-data-good shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_0_14px_-4px_var(--data-good)]',
        tone === 'partial' && 'bg-accent-strong/15 ring-1 ring-accent-strong/60 ring-inset',
        tone === 'open' && 'bg-accent-strong/10 ring-[1.5px] ring-accent-strong/80 ring-inset',
        tone === 'missed' && 'bg-data-bad/55',
        tone === 'waiting' && 'ring-1 ring-data-neutral/50 ring-inset',
        tone === 'frozen' && 'bg-blue-strong/25 ring-1 ring-blue-strong/40 ring-inset',
        tone === 'blank' && 'bg-data-neutral/20',
        tone === 'scheduled' && 'bg-[var(--glass-inset)] ring-1 ring-line ring-inset',
      )}
      style={tone === 'waiting' ? { backgroundImage: HATCH } : undefined}
    >
      {tone === 'partial' && (
        <span
          className="absolute inset-y-0 left-0 bg-accent-strong motion-safe:transition-[width] motion-safe:duration-700"
          style={{ width: `${Math.round(Math.min(1, Math.max(0, share)) * 100)}%` }}
        />
      )}
      {tone === 'frozen' && size !== 'sm' && (
        <Snowflake className="absolute inset-0 m-auto size-3.5 text-blue" aria-hidden />
      )}
    </span>
  )
}
