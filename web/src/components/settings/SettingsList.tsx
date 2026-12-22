import type { ReactNode } from 'react'

import { PageHeader } from '@/components/PageState'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

/** A Settings page: one column in the middle of the screen, wide enough to read (decision 0027). */
export function SettingsPage({
  title,
  description,
  action,
  children,
}: {
  title: string
  description: string
  /** The page's own button, at the right of its description. */
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title={title} description={description} />
        {action}
      </div>
      {children}
    </div>
  )
}

/** Rows that belong together in one card, under a small heading, with a line between them. */
export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      {title !== undefined && <h3 className="px-5 text-xs font-medium text-muted">{title}</h3>}
      <Card className="divide-y divide-line p-0">{children}</Card>
    </section>
  )
}

/** One setting: its name and what it does on the left, its control on the right (or, with
 * `stacked`, under them). */
export function SettingsRow({
  label,
  hint,
  stacked = false,
  className,
  children,
}: {
  label: ReactNode
  hint?: string
  stacked?: boolean
  className?: string
  children?: ReactNode
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4',
        stacked && 'flex-col items-stretch',
        className,
      )}
    >
      <div className={cn('min-w-0', !stacked && 'flex-1 basis-56')}>
        <div className="text-sm font-medium text-ink">{label}</div>
        {hint !== undefined && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  )
}
