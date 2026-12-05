import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * A titled card for the right-hand column of the quest pages (Side quests status, Plan's Not
 * scheduled yet and Today, a goal's Time and sessions). On phones it stacks under the main column.
 */
export function Panel({
  id,
  title,
  action,
  children,
  className,
}: {
  id: string
  title: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} className="text-sm font-semibold tracking-tight text-ink">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** One figure in a panel: a small label over a large value, with an optional line under it. */
export function PanelStat({
  label,
  value,
  hint,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-display text-xl font-semibold tabular-nums text-ink">{value}</dd>
      {hint !== undefined && hint !== null && <dd className="text-xs text-muted">{hint}</dd>}
    </div>
  )
}

/** The 8/4 split the quest pages share: main column left, panels right (stacked on phones). */
export function SplitLayout({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <div className="flex min-w-0 flex-col gap-8 lg:col-span-8">{main}</div>
      <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20 lg:col-span-4">
        {aside}
      </aside>
    </div>
  )
}
