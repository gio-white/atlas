import type { HTMLAttributes } from 'react'

import { cn } from '@/lib/utils'

/** The app's one card: a calm, dense pane over your background, as on Home (decision 0027). */
function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('glass glass-panel relative rounded-card p-5', className)} {...props} />
}

function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mb-4 flex items-start justify-between gap-3', className)} {...props} />
}

function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-base font-semibold tracking-tight', className)} {...props} />
}

function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-muted', className)} {...props} />
}

export { Card, CardDescription, CardHeader, CardTitle }
