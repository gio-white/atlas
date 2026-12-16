import type { TierStep } from '@/lib/api'
import { percent, TIER_LABEL, tierColor } from '@/lib/challenges'
import { cn } from '@/lib/utils'

/**
 * A challenge's completion as one bar, with a tick in its metal at each tier's threshold and a
 * faint mark where a steady pace would be by now. Ticks already passed are solid.
 */
export function TierBar({
  completion,
  expected,
  tiers,
  className,
}: {
  completion: number | null
  expected: number | null
  tiers: TierStep[]
  className?: string
}) {
  const share = completion ?? 0
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(share * 100)}
        aria-label={`Completion ${percent(completion)}`}
        className="relative h-2.5 rounded-full bg-line/70"
      >
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-accent motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-soft"
          style={{ width: `${Math.min(share, 1) * 100}%` }}
        />
        {expected !== null && expected > 0 && expected < 1 && (
          <span
            aria-hidden
            title="A steady pace"
            className="absolute -top-1 -bottom-1 w-px bg-ink/50"
            style={{ left: `${expected * 100}%` }}
          />
        )}
        {tiers.map((step) => {
          const reached = share * 100 + 1e-9 >= step.threshold
          return (
            <span
              key={step.tier}
              aria-hidden
              className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border-2"
              style={{
                left: `${step.threshold}%`,
                borderColor: tierColor(step.tier),
                background: reached ? tierColor(step.tier) : 'var(--surface)',
              }}
            />
          )
        })}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-label="Tiers">
        {tiers.map((step) => (
          <li key={step.tier} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2 rotate-45 rounded-[1px]"
              style={{ background: tierColor(step.tier) }}
            />
            {TIER_LABEL[step.tier]} {step.threshold}%
          </li>
        ))}
      </ul>
    </div>
  )
}
