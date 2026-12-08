import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { cn } from '@/lib/utils'

export type Segment = { label: string; to: string; badge?: ReactNode }

type Thumb = { left: number; width: number }

/**
 * A glass segmented control of links: one pill with a segment per page and a lens (the thumb)
 * that slides under the page you are on. Each segment is a real link with its own address;
 * `aria-current` marks the active one.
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
  const [thumb, setThumb] = useState<Thumb | null>(null)

  // Measure the active segment and move the thumb under it, again when the pill resizes
  // (fonts loading, a badge appearing, the window changing).
  useLayoutEffect(() => {
    void pathname
    const list = listRef.current
    if (list === null) return
    function measure() {
      const active = list?.querySelector<HTMLElement>('[aria-current="page"]')
      if (active === null || active === undefined) {
        setThumb(null)
        return
      }
      setThumb({ left: active.offsetLeft, width: active.offsetWidth })
      active.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    return () => observer.disconnect()
  }, [pathname])

  return (
    <Glass
      as="nav"
      radius={999}
      aria-label={label}
      className={cn('relative max-w-full rounded-full p-1', className)}
    >
      <div ref={listRef} className="relative flex overflow-x-auto [scrollbar-width:none]">
        {thumb !== null && (
          <span
            aria-hidden
            data-testid="segment-thumb"
            className="glass-thumb absolute inset-y-0 rounded-full motion-safe:transition-[left,width] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.3,1.3,0.5,1)]"
            style={{ left: thumb.left, width: thumb.width }}
          />
        )}
        {segments.map((segment) => (
          <NavLink
            key={segment.to}
            to={{ pathname: segment.to, search }}
            end
            className={({ isActive }) =>
              cn(
                'relative z-10 inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap motion-safe:transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none sm:px-4',
                isActive ? 'text-ink' : 'text-muted hover:text-ink',
              )
            }
          >
            {segment.label}
            {segment.badge}
          </NavLink>
        ))}
      </div>
    </Glass>
  )
}
