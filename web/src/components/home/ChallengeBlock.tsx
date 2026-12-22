import { Gift, Trophy } from 'lucide-react'

import { BadgeEmblem } from '@/components/challenges/BadgeEmblem'
import { TierBar } from '@/components/challenges/TierBar'
import type { Challenge } from '@/lib/api'
import {
  CHALLENGES_PATH,
  paceLabel,
  percent,
  statusLine,
  TIER_LABEL,
  tierColor,
  tierLine,
} from '@/lib/challenges'
import { cn } from '@/lib/utils'

import { HomeBlock } from './HomeBlock'

function Event({ challenge }: { challenge: Challenge }) {
  const finished = challenge.state === 'finished'
  const earned = finished && challenge.tier !== null
  const line = tierLine(challenge)
  const pace = paceLabel(challenge)
  return (
    <li className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <BadgeEmblem badge={challenge.badge} tier={challenge.tier} earned={earned} size={48} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-ink">{challenge.title}</p>
          <p className="text-xs text-muted">{statusLine(challenge)}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-display text-xl font-semibold text-ink tabular-nums">
            {percent(challenge.completion)}
          </p>
          {earned && challenge.tier !== null ? (
            <p className="text-xs font-semibold" style={{ color: tierColor(challenge.tier) }}>
              {TIER_LABEL[challenge.tier]} earned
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
      </div>
      {!finished && (
        <TierBar
          completion={challenge.completion}
          expected={challenge.expected}
          tiers={challenge.tiers}
        />
      )}
      {line !== null && <p className="-mt-1 text-xs text-muted">{line}</p>}
      {challenge.reward !== null && (
        <p className="flex items-center gap-2 text-xs text-muted">
          <Gift className="size-3.5 shrink-0 text-accent" aria-hidden />
          {earned ? `You earned it: ${challenge.reward}` : `Reward: ${challenge.reward}`}
        </p>
      )}
    </li>
  )
}

/**
 * Home's event card: shown only while a challenge runs, and for a few days after one ends with
 * its result. Each challenge with its badge, where it stands, its completion and pace, the tier
 * bar, and the reward. The heading leads to Habits → Challenges.
 */
export function ChallengeBlock({
  challenges,
  search,
  className,
}: {
  challenges: Challenge[]
  search: string
  className?: string
}) {
  if (challenges.length === 0) return null
  return (
    <HomeBlock
      id="challenges"
      title={challenges.length === 1 ? 'Challenge' : 'Challenges'}
      to={CHALLENGES_PATH}
      icon={Trophy}
      tone="accent"
      search={search}
      className={cn('ring-1 ring-accent/30', className)}
    >
      <ul className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {challenges.map((challenge) => (
          <Event key={challenge.id} challenge={challenge} />
        ))}
      </ul>
    </HomeBlock>
  )
}
