import { ChevronRight, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import '@/components/home/homeCards.css'
import { Glass } from '@/components/glass/Glass'
import { cn } from '@/lib/utils'

import type { Bar } from './StatusCharts'

/** Seven days as small bars, each named by its weekday's first letter. */
export function MiniBars({ bars, scale }: { bars: Bar[]; scale: number }) {
  return (
    <ol className="mini-bars">
      {bars.map((bar) => {
        const total = bar.parts.reduce((sum, part) => sum + part.minutes, 0)
        return (
          <li key={bar.key} title={bar.label} data-current={bar.current || undefined}>
            <span className="mini-slot" aria-hidden>
              {total > 0 && (
                <span style={{ height: `${Math.max(8, (total / scale) * 100)}%` }}>
                  {bar.parts.map((part) => (
                    <i
                      key={part.className}
                      className={part.className}
                      style={{ height: `${(part.minutes / total) * 100}%` }}
                    />
                  ))}
                </span>
              )}
            </span>
            <span aria-hidden className="text-2xs leading-none">
              {typeof bar.name === 'string' && bar.name[0]}
            </span>
            <span className="sr-only">{bar.label}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** One low card: the figure and a note beside a week of bars. The heading leads to its page,
 * a press anywhere else opens its detail window. */
export function StatusLine({
  id,
  title,
  icon: Icon,
  tone,
  to,
  search,
  value,
  note,
  over = false,
  bars,
  onOpen,
  className,
}: {
  id: string
  title: string
  icon: LucideIcon
  tone: string
  to: string
  search: string
  value: string
  note: string
  over?: boolean
  bars: ReactNode
  onOpen: () => void
  className?: string
}) {
  return (
    <Glass
      as="section"
      variant="panel"
      radius={26}
      aria-labelledby={`home-${id}`}
      className={cn(
        'status-line relative grid min-h-[6.4rem] items-center gap-4 rounded-[26px] px-5 py-3',
        className,
      )}
    >
      <div className="min-w-0">
        <h2 id={`home-${id}`} className="text-sm font-semibold text-ink">
          <Link
            to={{ pathname: to, search }}
            className="relative z-[2] inline-flex items-center gap-1.5 whitespace-nowrap hover:text-accent focus-visible:text-accent focus-visible:outline-none"
          >
            <Icon className={cn('size-4 shrink-0', tone)} aria-hidden />
            {title}
            <ChevronRight className="-ml-0.5 size-3.5 text-muted" aria-hidden />
          </Link>
        </h2>
        <p
          className={cn(
            'mt-1 font-display text-[1.625rem] leading-tight font-bold tracking-tight whitespace-nowrap tabular-nums',
            over ? 'text-bad' : 'text-ink',
          )}
        >
          {value}
        </p>
        <p className="truncate text-xs text-muted" title={note}>
          {note}
        </p>
      </div>
      {bars}
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${title} details`}
        aria-haspopup="dialog"
        className="absolute inset-0 z-[1] cursor-pointer rounded-[inherit] hover:bg-ink/[0.03] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      />
    </Glass>
  )
}

export const FAILED = 'Couldn’t load this right now.'
