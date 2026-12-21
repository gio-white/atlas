import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'

import { CategoryIcon, type IconId } from '@/components/library/CategoryIcon'

/** Search params worth carrying between Library pages (the `?on=` review date). */
export function useCarriedSearch(): string {
  const [params] = useSearchParams()
  const on = params.get('on')
  return on ? `?on=${on}` : ''
}

/**
 * The top of a Library page (a category, Insights): its icon, a short description, and its
 * actions. The title and the way back to Library are in the app's header ("Library › Books").
 */
export function SectionHeader({
  icon,
  title,
  description,
  children,
}: {
  icon: IconId
  title: string
  description: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-4">
        <CategoryIcon id={icon} className="size-12 sm:size-14" />
        <header className="flex flex-col gap-0.5">
          <h2 className="sr-only">{title}</h2>
          <p className="text-sm text-muted">{description}</p>
        </header>
      </div>
      {children}
    </div>
  )
}
