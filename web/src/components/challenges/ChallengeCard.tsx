import { Gift } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { Button } from '@/components/ui/button'
import type { Challenge, ChallengeDifficulty } from '@/lib/api'
import {
  DIFFICULTY_LABEL,
  DIFFICULTY_LEVEL,
  habitFigure,
  paceLabel,
  percent,
  statusLine,
  TIER_LABEL,
  tierColor,
  tierLine,
  totalFigure,
} from '@/lib/challenges'
import { cn } from '@/lib/utils'

import { BadgeEmblem } from './BadgeEmblem'
import { TierBar } from './TierBar'

/** Easy to Epic as four pips, the label beside them. */
export function DifficultyPips({ difficulty }: { difficulty: ChallengeDifficulty }) {
  const level = DIFFICULTY_LEVEL[difficulty]
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span aria-hidden className="inline-flex gap-0.5">
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={cn('h-2.5 w-1 rounded-full', step <= level ? 'bg-accent' : 'bg-line')}
          />
        ))}
      </span>
      {DIFFICULTY_LABEL[difficulty]}
    </span>
  )
}

/** Who set the challenge: the catalog's author, or you. */
export function AuthorChip({ author }: { author: string | null }) {
  return (
    <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-[11px] text-muted">
      {author === null ? 'Your own' : `By ${author}`}
    </span>
  )
}

function PartRow({ name, figure, share }: { name: string; figure: string; share: number | null }) {
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate text-ink">{name}</span>
        <span className="shrink-0 font-mono text-xs text-muted tabular-nums">{figure}</span>
      </div>
      <div className="h-1 rounded-full bg-line/70" aria-hidden>
        <div
          className="h-full rounded-full bg-ink/40"
          style={{ width: `${Math.min(share ?? 0, 1) * 100}%` }}
        />
      </div>
    </li>
  )
}

/**
 * One of your challenges on the Challenges page: its badge, who set it, how hard it is, where it
 * stands, the tier bar, each habit and running total, and the reward. Running: Abandon. Any time:
 * Edit (title, description, reward) and Delete, each asked twice.
 */
export function ChallengeCard({
  challenge,
  search,
  onEdit,
  onAbandon,
  onDelete,
}: {
  challenge: Challenge
  search: string
  onEdit: () => void
  onAbandon: () => Promise<void>
  onDelete: () => Promise<void>
}) {
  const [asking, setAsking] = useState<'abandon' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const finished = challenge.state === 'finished'
  const earned = finished && challenge.tier !== null
  const pace = paceLabel(challenge)
  const line = tierLine(challenge)

  async function confirm(action: 'abandon' | 'delete') {
    if (asking !== action) {
      setAsking(action)
      return
    }
    setBusy(true)
    try {
      await (action === 'abandon' ? onAbandon() : onDelete())
    } finally {
      setBusy(false)
      setAsking(null)
    }
  }

  return (
    <Glass
      as="article"
      variant="panel"
      radius={20}
      aria-labelledby={`challenge-${challenge.id}`}
      className={cn(
        'relative flex flex-col gap-4 rounded-[20px] p-5 md:p-6',
        challenge.state === 'abandoned' && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-4">
        <BadgeEmblem badge={challenge.badge} tier={challenge.tier} earned={earned} size={60} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={`challenge-${challenge.id}`} className="text-base font-semibold text-ink">
              {challenge.title}
            </h3>
            <AuthorChip author={challenge.author} />
          </div>
          <p className="text-sm text-muted">{statusLine(challenge)}</p>
          <DifficultyPips difficulty={challenge.difficulty} />
        </div>
        {challenge.state !== 'upcoming' && (
          <div className="shrink-0 text-right">
            <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
              {percent(challenge.completion)}
            </p>
            {earned && challenge.tier !== null ? (
              <p className="text-xs font-semibold" style={{ color: tierColor(challenge.tier) }}>
                {TIER_LABEL[challenge.tier]}
              </p>
            ) : (
              pace !== null && (
                <p
                  className={cn(
                    'text-xs font-medium',
                    challenge.pace === 'behind' ? 'text-warn' : 'text-good',
                  )}
                >
                  {pace}
                </p>
              )
            )}
          </div>
        )}
      </div>

      {challenge.description !== null && (
        <p className="text-sm text-muted">{challenge.description}</p>
      )}

      <TierBar
        completion={challenge.state === 'upcoming' ? null : challenge.completion}
        expected={challenge.expected}
        tiers={challenge.tiers}
      />
      {line !== null && <p className="-mt-2 text-xs text-muted">{line}</p>}

      {(challenge.habits.length > 0 || challenge.totals.length > 0) && (
        <ul className="flex flex-col gap-3" aria-label="What counts">
          {challenge.habits.map((habit) => (
            <PartRow
              key={habit.slug}
              name={habit.name}
              figure={habitFigure(habit.done, habit.target)}
              share={habit.completion}
            />
          ))}
          {challenge.totals.map((total) => (
            <PartRow
              key={total.id}
              name={total.item === null ? total.label : `${total.label} · ${total.item.title}`}
              figure={totalFigure(total)}
              share={total.completion}
            />
          ))}
        </ul>
      )}

      {challenge.reward !== null && (
        <p className="flex items-center gap-2 text-sm text-ink">
          <Gift className="size-4 shrink-0 text-accent" aria-hidden />
          <span>
            <span className="text-muted">Reward: </span>
            {challenge.reward}
          </span>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {challenge.habits.length > 0 && (
          <Link
            to={{ pathname: '/habits', search }}
            className="mr-auto text-xs font-medium text-accent hover:underline"
          >
            Tick today’s habits
          </Link>
        )}
        <Button variant="ghost" size="sm" onClick={onEdit}>
          Edit
        </Button>
        {challenge.state === 'running' && (
          <Button
            variant={asking === 'abandon' ? 'destructive' : 'ghost'}
            size="sm"
            disabled={busy}
            onClick={() => void confirm('abandon')}
          >
            {asking === 'abandon' ? 'Abandon for good' : 'Abandon'}
          </Button>
        )}
        <Button
          variant={asking === 'delete' ? 'destructive' : 'ghost'}
          size="sm"
          disabled={busy}
          onClick={() => void confirm('delete')}
        >
          {asking === 'delete' ? 'Delete for good' : 'Delete'}
        </Button>
      </div>
    </Glass>
  )
}
