import { type ReactNode, useId } from 'react'

import { MorphPill } from '@/components/glass/MorphPill'
import { cn } from '@/lib/utils'

export type SegmentedOption<T extends string> = {
  id: T
  /** The option's words; also its name for screen readers. */
  label: string
  /** Shorter words for a phone. */
  short?: string
  /** An icon before the label, from `md` up (a phone keeps the words only). */
  icon?: ReactNode
  /** On a phone, the icon alone instead of the words. */
  iconOnly?: boolean
  /** A count or mark after the label. */
  badge?: ReactNode
}

const SIZE = {
  /** In a card's heading. */
  sm: 'min-h-7 px-3 text-xs',
  /** In a page's toolbar or a settings row. */
  md: 'min-h-8 px-3.5 text-sm',
  /** Alone on the focus screen. */
  lg: 'min-h-10 px-2.5 text-sm min-[380px]:px-3 sm:px-3.5 md:px-4',
} as const

/**
 * The app's one switch (decision 0027): a recessed capsule with the header's warm glass pill
 * (`MorphPill`) under the chosen option, gliding to the next one. `kind` says what it does for a
 * screen reader: `view` changes what a card or page shows (a tab list), `choice` sets a value
 * (pressed buttons). Every option keeps its width, so nothing around the switch moves.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = 'sm',
  kind = 'view',
  fill = false,
  disabled = false,
  className,
}: {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (next: T) => void
  label: string
  size?: keyof typeof SIZE
  kind?: 'view' | 'choice'
  /** Share the whole width equally between the options. */
  fill?: boolean
  disabled?: boolean
  className?: string
}) {
  const id = useId()
  const view = kind === 'view'
  // Spread, because which ARIA attributes fit depends on the role.
  const box = { role: view ? 'tablist' : 'group', 'aria-label': label }
  return (
    <div
      {...box}
      className={cn(
        'switch-well inline-flex max-w-full shrink-0 rounded-full p-0.5',
        fill && 'flex w-full',
        className,
      )}
    >
      {options.map((option) => {
        const chosen = value === option.id
        return (
          <button
            key={option.id}
            type="button"
            {...(view ? { role: 'tab', 'aria-selected': chosen } : { 'aria-pressed': chosen })}
            disabled={disabled}
            onClick={() => onChange(option.id)}
            className={cn(
              'relative inline-flex min-w-0 items-center justify-center rounded-full font-medium whitespace-nowrap motion-safe:transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-60',
              SIZE[size],
              fill && 'flex-1',
              chosen ? 'text-[var(--pill-ink)]' : 'text-muted hover:text-ink',
            )}
          >
            {chosen && <MorphPill layoutId={`switch-${id}`} />}
            <span className="relative z-[1] inline-flex items-center gap-1.5">
              {option.icon !== undefined && (
                <span
                  className={cn('md:inline-flex', option.iconOnly ? 'inline-flex' : 'hidden')}
                  aria-hidden
                >
                  {option.icon}
                </span>
              )}
              {option.iconOnly ? (
                <span className="max-md:sr-only">{option.label}</span>
              ) : option.short === undefined ? (
                option.label
              ) : (
                <>
                  <span className="sm:hidden" aria-hidden>
                    {option.short}
                  </span>
                  <span className="max-sm:sr-only">{option.label}</span>
                </>
              )}
              {option.badge}
            </span>
          </button>
        )
      })}
    </div>
  )
}
