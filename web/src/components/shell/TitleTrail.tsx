import { ChevronRight } from 'lucide-react'
import { motion } from 'motion/react'
import { Link } from 'react-router-dom'

import { DOCK_ICONS } from '@/components/shell/DockIcons'
import type { DestinationId, PageTitle } from '@/lib/nav'
import { cn } from '@/lib/utils'

/**
 * The page's title: the destination's dock icon on a small warm glass bead, then, on a page
 * inside another (a habit, a Library category), the page above as a quiet link and a chevron,
 * then the page's name in bold. A quest's page holds its own name, so there the trail stops at
 * the page above, as a link with a chevron after it. Pointing at it plays the icon's
 * motion, as in the dock.
 */
export function TitleTrail({
  destination,
  title,
  search,
  bead = true,
  beside = false,
  className,
}: {
  destination: DestinationId
  title: PageTitle
  search: string
  /** The icon before it. A phone's row has no room for one, and its dock shows it. */
  bead?: boolean
  /** The section's tabs are beside it: the page above, whose tab is lit, needs a wide screen. */
  beside?: boolean
  className?: string
}) {
  const Icon = DOCK_ICONS[destination]
  return (
    <motion.div
      initial={false}
      animate="rest"
      whileHover="play"
      className={cn('flex min-w-0 items-center gap-2.5', className)}
    >
      {bead && (
        <span
          aria-hidden
          className="title-bead flex size-8 shrink-0 items-center justify-center rounded-full"
        >
          <span className="flex size-[18px]">
            <Icon />
          </span>
        </span>
      )}
      {title.parent !== null && (
        <>
          <Link
            to={{ pathname: title.parent.to, search }}
            className={cn(
              'shrink-0 rounded-full font-display text-xl font-semibold text-[var(--glass-ink-dim)] hover:text-ink focus-visible:outline-none',
              beside && 'max-xl:hidden',
            )}
          >
            {title.parent.label}
          </Link>
          <ChevronRight
            aria-hidden
            className={cn('size-4 shrink-0 text-[var(--glass-ink-dim)]', beside && 'max-xl:hidden')}
          />
        </>
      )}
      <h1 className="min-w-0 truncate font-display text-xl font-bold tracking-tight text-ink">
        {title.to === undefined ? (
          title.title
        ) : (
          <Link
            to={{ pathname: title.to, search }}
            className="hover:text-accent focus-visible:text-accent focus-visible:outline-none"
          >
            {title.title}
          </Link>
        )}
      </h1>
      {title.to !== undefined && (
        <ChevronRight aria-hidden className="size-4 shrink-0 text-[var(--glass-ink-dim)]" />
      )}
    </motion.div>
  )
}
