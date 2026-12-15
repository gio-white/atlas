import { Glass } from '@/components/glass/Glass'
import { Button } from '@/components/ui/button'
import type { CatalogEntry } from '@/lib/api'
import {
  catalogHabitLine,
  catalogTotalLine,
  daysLabel,
  TIER_LABEL,
  tierColor,
} from '@/lib/challenges'

import { BadgeEmblem } from './BadgeEmblem'
import { AuthorChip, DifficultyPips } from './ChallengeCard'

/**
 * A challenge you can join: its badge (not earned), who set it, how long and how hard, its tiers,
 * and what it asks. Join opens the join sheet; once joined it says so.
 */
export function CatalogCard({ entry, onJoin }: { entry: CatalogEntry; onJoin: () => void }) {
  const top = entry.tiers[entry.tiers.length - 1]?.tier ?? null
  return (
    <Glass
      as="article"
      variant="panel"
      radius={20}
      aria-labelledby={`catalog-${entry.key}`}
      className="relative flex flex-col gap-3 rounded-[20px] p-5"
    >
      <div className="flex items-start gap-3">
        <BadgeEmblem badge={entry.badge} tier={top} earned={false} size={48} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 id={`catalog-${entry.key}`} className="text-base font-semibold text-ink">
            {entry.title}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">{daysLabel(entry.days)}</span>
            <DifficultyPips difficulty={entry.difficulty} />
            <AuthorChip author={entry.author} />
          </div>
        </div>
      </div>
      <p className="text-sm text-muted">{entry.description}</p>
      <ul className="flex flex-col gap-1 text-sm text-ink" aria-label="What it asks">
        {entry.habits.map((habit) => (
          <li key={habit.key}>
            {habit.name} <span className="text-muted">· {catalogHabitLine(habit)}</span>
          </li>
        ))}
        {entry.totals.map((total) => (
          <li key={total.key}>
            {total.label} <span className="text-muted">· {catalogTotalLine(total)}</span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-label="Tiers">
        {entry.tiers.map((step) => (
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
      <div className="mt-auto flex justify-end pt-1">
        {entry.joined === null ? (
          <Button size="sm" onClick={onJoin}>
            Join
          </Button>
        ) : (
          <span className="text-xs font-medium text-good">Joined</span>
        )}
      </div>
    </Glass>
  )
}
