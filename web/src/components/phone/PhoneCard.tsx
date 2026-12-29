import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, type To } from 'react-router-dom'

import '@/components/phone/phone.css'
import { Glass } from '@/components/glass/Glass'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/** A card of the phone's own pages: a glass pane, closer packed than the desktop's, with a title
 * that leads to its page (`to`) and a figure beside it (`aside`). */
export function PhoneCard({
  id,
  title,
  to,
  aside,
  className,
  children,
}: {
  id?: string
  title?: string
  to?: To
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <Glass
      as="section"
      variant="panel"
      radius={28}
      id={id}
      aria-label={title}
      className={cn('phone-card', className)}
    >
      {title !== undefined && (
        <header>
          <h2>
            {to === undefined ? (
              title
            ) : (
              <Link to={to}>
                {title}
                <ChevronRight className="size-4 text-muted" aria-hidden />
              </Link>
            )}
          </h2>
          {aside}
        </header>
      )}
      {children}
    </Glass>
  )
}

/** A window of the phone's own pages. Like every window there it slides up from the bottom
 * (`dialog-content` in `index.css`). */
export function PhoneSheet({
  title,
  text,
  onClose,
  children,
}: {
  title: string
  /** A line under the title; without one, the title is all there is. */
  text?: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={cn(text === undefined && 'sr-only')}>
            {text ?? title}
          </DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}
