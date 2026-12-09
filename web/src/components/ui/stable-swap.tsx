import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * Layout stability: views that a switch swaps in place (Day / Week, a tab) share one grid cell,
 * so the box is always as big as the largest view and nothing around it moves when you switch.
 * The shown view fades in; the others stay laid out but invisible, inert, and hidden from
 * assistive tech. See docs/product/design-system.md, Layout stability.
 */
export function StableSwap<K extends string>({
  active,
  views,
  className,
}: {
  active: NoInfer<K>
  views: Record<K, ReactNode>
  className?: string
}) {
  const keys = Object.keys(views) as K[]
  return (
    <div className={cn('grid', className)}>
      {keys.map((key) => {
        const shown = key === active
        return (
          <div
            key={key}
            data-view={key}
            aria-hidden={shown ? undefined : true}
            inert={!shown}
            className={cn(
              'col-start-1 row-start-1 flex min-w-0 flex-col gap-4 motion-safe:transition-[opacity,visibility]',
              shown ? 'visible opacity-100' : 'invisible opacity-0',
            )}
          >
            {views[key]}
          </div>
        )
      })}
    </div>
  )
}
