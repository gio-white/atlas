import { type ReactNode, useEffect, useRef } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { MorphPill } from '@/components/glass/MorphPill'
import { cn } from '@/lib/utils'

export type Segment = {
  label: string
  to: string
  badge?: ReactNode
  /** Addresses opened from this page: it stays lit on them. */
  within?: readonly string[]
  /** Draw a thin etched glass divider before this segment (Quests' Plan). */
  dividerBefore?: boolean
}

/**
 * A glass segmented control of links: one capsule with a segment per page, and a warm glass pill
 * (`MorphPill`) under the page you are on that glides, stretching with its speed, when you
 * switch. Each segment is a real link with its own address; `aria-current` marks the active one.
 * Pressing a segment sinks it a little (`press`).
 */
export function SegmentedNav({
  label,
  segments,
  search = '',
  className,
}: {
  label: string
  segments: readonly Segment[]
  /** Query string kept on every link (`?on=` for a past day). */
  search?: string
  className?: string
}) {
  const { pathname } = useLocation()
  const listRef = useRef<HTMLDivElement>(null)

  // On a narrow screen the row scrolls sideways; keep the page you are on in view.
  useEffect(() => {
    void pathname
    listRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [pathname])

  return (
    <Glass
      as="nav"
      radius={999}
      aria-label={label}
      className={cn('relative max-w-full rounded-full p-1', className)}
    >
      <div
        ref={listRef}
        className="relative flex items-center overflow-x-auto touch:-my-1 touch:py-1 [scrollbar-width:none]"
      >
        {segments.map((segment) => {
          const inside = segment.within?.includes(pathname) ?? false
          return (
            <div key={segment.to} className="flex shrink-0 items-center">
              {segment.dividerBefore === true && (
                <span aria-hidden className="glass-divider mx-1 h-5 w-px" />
              )}
              <NavLink
                to={{ pathname: segment.to, search }}
                end
                className={({ isActive }) =>
                  cn(
                    'press relative inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap motion-safe:transition-colors focus-visible:outline-none sm:px-4',
                    isActive || inside
                      ? 'text-[var(--pill-ink)]'
                      : 'text-[var(--glass-ink-dim)] hover:text-ink',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {(isActive || inside) && <MorphPill layoutId={`segments-${label}`} />}
                    <span className="relative z-[1] inline-flex items-center gap-1.5">
                      {segment.label}
                      {segment.badge}
                    </span>
                  </>
                )}
              </NavLink>
            </div>
          )
        })}
      </div>
    </Glass>
  )
}
