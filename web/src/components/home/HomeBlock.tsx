import { ChevronRight, type LucideIcon, Maximize2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { cn } from '@/lib/utils'

/** Where a block leads, keeping the "As of" date. */
export type BlockLink = { label: string; to: string }

/** A block's section tone, for its heading icon: orange (accent), blue (sleep), cyan (screen). */
export type BlockTone = 'accent' | 'blue' | 'cyan' | 'ink'

const TONE_TEXT: Record<BlockTone, string> = {
  accent: 'text-accent',
  blue: 'text-blue',
  cyan: 'text-cyan',
  ink: 'text-ink',
}

/**
 * A card with a heading. It is a liquid glass card over Home's background. It loads and fails on its own: with `unavailable` it shows a one-line
 * message instead of its content. `to` makes the heading the doorway into its section;
 * `action` adds a separate link on the right ("Earlier notes"), and `aside` a quiet figure there
 * ("3 of 6 done") as a small chip, and `control` a small control there (the Day / Week switch).
 * `icon` sits before the title in the block's `tone` (a phone's titles have none). `expand` adds a small button at the far
 * right that opens the block's detail window.
 */
export function HomeBlock({
  id,
  title,
  to,
  action,
  aside,
  control,
  expand,
  icon: Icon,
  tone = 'ink',
  search,
  unavailable = false,
  className,
  children,
}: {
  id: string
  title: string
  to?: string
  action?: BlockLink
  aside?: ReactNode
  control?: ReactNode
  expand?: { label: string; onOpen: () => void }
  icon?: LucideIcon
  tone?: BlockTone
  search: string
  unavailable?: boolean
  className?: string
  children: ReactNode
}) {
  const headingId = `home-${id}`
  return (
    <Glass
      as="section"
      variant="panel"
      radius={32}
      aria-labelledby={headingId}
      className={cn(
        'relative flex flex-col gap-3 rounded-card p-4 max-md:rounded-[28px] md:gap-4 md:p-6 lg:px-5.5 lg:py-5',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id={headingId}
          className="flex min-w-0 items-center gap-2 text-base font-semibold whitespace-nowrap text-ink"
        >
          {Icon !== undefined && (
            <Icon className={cn('size-5 shrink-0 max-md:hidden', TONE_TEXT[tone])} aria-hidden />
          )}
          {to === undefined ? (
            title
          ) : (
            <Link
              to={{ pathname: to, search }}
              className="inline-flex items-center gap-1 hover:text-accent focus-visible:text-accent focus-visible:outline-none"
            >
              {title}
              <ChevronRight className="size-4 text-muted" aria-hidden />
            </Link>
          )}
        </h2>
        {aside !== undefined && (
          <span className="shrink-0 rounded-full border border-line bg-raised px-2.5 py-0.5 text-xs text-muted tabular-nums">
            {aside}
          </span>
        )}
        {(control !== undefined || expand !== undefined) && (
          <div className="flex shrink-0 items-center gap-2">
            {control}
            {expand !== undefined && (
              <button
                type="button"
                onClick={expand.onOpen}
                aria-label={expand.label}
                title={expand.label}
                aria-haspopup="dialog"
                className="rounded-full flex size-10 items-center justify-center bg-raised text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                <Maximize2 className="size-4" aria-hidden />
              </button>
            )}
          </div>
        )}
        {action !== undefined && (
          <Link
            to={{ pathname: action.to, search }}
            className="shrink-0 text-xs font-medium text-accent hover:underline"
          >
            {action.label}
          </Link>
        )}
      </div>
      {unavailable ? (
        <p className="text-sm text-muted" role="status">
          Couldn’t load this right now.
        </p>
      ) : (
        children
      )}
    </Glass>
  )
}

/** The one-line empty state a block shows when there is nothing to list. */
export function BlockEmpty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted">{children}</p>
}
