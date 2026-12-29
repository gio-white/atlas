import { ChevronRight, type LucideIcon } from 'lucide-react'
import { type ReactNode, useId } from 'react'
import { Link, type To } from 'react-router-dom'

import '@/components/prism/prism.css'
import { Glass } from '@/components/glass/Glass'
import { cn } from '@/lib/utils'

/** A glass card of Prism's pages: a title, which leads somewhere with `to`, and what is beside it. */
export function PrismCard({
  title,
  icon: Icon,
  tone = 'text-accent',
  to,
  aside,
  id,
  className,
  children,
}: {
  title: string
  icon?: LucideIcon
  /** The icon's colour, for a section with one of its own. */
  tone?: string
  to?: To
  aside?: ReactNode
  id?: string
  className?: string
  children: ReactNode
}) {
  const heading = useId()
  const name = (
    <>
      {Icon !== undefined && <Icon className={cn('size-5 shrink-0', tone)} aria-hidden />}
      {title}
    </>
  )
  return (
    <Glass
      as="section"
      id={id}
      variant="panel"
      radius={32}
      aria-labelledby={heading}
      className={cn('prism-card rounded-card', className)}
    >
      <header>
        <h3 id={heading}>
          {to === undefined ? (
            name
          ) : (
            <Link to={to}>
              {name}
              <ChevronRight className="-ml-1 size-4 text-muted" aria-hidden />
            </Link>
          )}
        </h3>
        {aside}
      </header>
      {children}
    </Glass>
  )
}
