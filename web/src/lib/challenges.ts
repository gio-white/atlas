import type {
  CatalogHabit,
  Challenge,
  ChallengeDifficulty,
  ChallengesView,
  ChallengeTier,
  ChallengeTotal,
} from './api'
import { dayLabel } from './dates'
import { formatMinutes } from './format'
import { frequencyLabel, sourceLine } from './habits'

/**
 * Challenges (docs/domain/challenges.md): their words and figures. Every number comes from the
 * API; this only words it.
 */

export const CHALLENGES_PATH = '/habits/challenges'

export const TIER_LABEL: Record<ChallengeTier, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
  diamond: 'Diamond',
}

/** The tier's metal, as a CSS colour (`--tier-*` in index.css). */
export function tierColor(tier: ChallengeTier | null): string {
  return tier === null ? 'var(--muted)' : `var(--tier-${tier})`
}

export const DIFFICULTY_LABEL: Record<ChallengeDifficulty, string> = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
  epic: 'Epic',
}

/** Steps on the difficulty scale, for its pips: Easy 1 … Epic 4. */
export const DIFFICULTY_LEVEL: Record<ChallengeDifficulty, number> = {
  easy: 1,
  normal: 2,
  hard: 3,
  epic: 4,
}

export const DIFFICULTIES: ChallengeDifficulty[] = ['easy', 'normal', 'hard', 'epic']
export const TIER_ORDER: ChallengeTier[] = ['bronze', 'silver', 'gold', 'platinum', 'diamond']

/** "57%"; a share is 0–1. */
export function percent(share: number | null): string {
  return share === null ? '—' : `${Math.floor(share * 100 + 1e-9)}%`
}

/** "7 days", "1 day". */
export function daysLabel(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`
}

/** The line under a challenge's title: where it stands in time, or how it ended. */
export function statusLine(challenge: Challenge): string {
  switch (challenge.state) {
    case 'upcoming':
      return `Starts ${dayLabel(challenge.starts_on)} · ${daysLabel(challenge.days)}`
    case 'running':
      return challenge.days_left === 1
        ? `Day ${challenge.day} of ${challenge.days} · Last day`
        : `Day ${challenge.day} of ${challenge.days} · ${daysLabel(challenge.days_left)} left`
    case 'waiting':
      return 'Ended · Waiting for the last data'
    case 'finished':
      return challenge.tier === null
        ? `Ended ${dayLabel(challenge.ends_on)} · No tier`
        : `Ended ${dayLabel(challenge.ends_on)} · ${TIER_LABEL[challenge.tier]} earned`
    case 'abandoned':
      return 'Abandoned'
  }
}

/** While it runs: "Bronze so far · Silver at 90%"; before any tier: "Bronze at 80%". */
export function tierLine(challenge: Challenge): string | null {
  if (challenge.state !== 'running') return null
  const parts: string[] = []
  if (challenge.tier !== null) parts.push(`${TIER_LABEL[challenge.tier]} so far`)
  if (challenge.next_tier !== null) {
    parts.push(`${TIER_LABEL[challenge.next_tier.tier]} at ${challenge.next_tier.threshold}%`)
  }
  return parts.length === 0 ? null : parts.join(' · ')
}

const PACE_LABEL = {
  kept: 'Complete',
  on_track: 'On track',
  behind: 'Behind',
  missed: 'Behind',
} as const

export function paceLabel(challenge: Challenge): string | null {
  return challenge.pace === null ? null : PACE_LABEL[challenge.pace]
}

/** A running total's figure: "3h 20m of 20h", "600 of 1,000 reps". */
export function totalFigure(total: Pick<ChallengeTotal, 'value' | 'target' | 'unit'>): string {
  if (total.unit === 'min') return `${formatMinutes(total.value)} of ${formatMinutes(total.target)}`
  const number = (value: number) => Math.round(value).toLocaleString('en-GB')
  const unit = total.unit === null ? '' : ` ${total.unit}`
  return `${number(total.value)} of ${number(total.target)}${unit}`
}

/** A habit's figure in a challenge: "4 of 7 days". */
export function habitFigure(done: number, target: number): string {
  return `${done} of ${target} ${target === 1 ? 'day' : 'days'}`
}

/** A catalog habit in one line: "Every day · Wake time before 07:00", "3× a week". */
export function catalogHabitLine(habit: CatalogHabit): string {
  const line = sourceLine({ ...habit, source_ref: null, source_ref_name: null })
  // A data habit is usually named after its rule: say the rule once.
  if (line === null || line === habit.name) return frequencyLabel(habit)
  return `${frequencyLabel(habit)} · ${line}`
}

/** A catalog total's target in words: "20h of sessions", "1,000 reps". */
export function catalogTotalLine(total: { target: number; unit: string | null }): string {
  if (total.unit === 'min') return `${formatMinutes(total.target)} of sessions`
  return `${Math.round(total.target).toLocaleString('en-GB')}${total.unit ? ` ${total.unit}` : ''}`
}

/** How many days after its end a finished challenge still shows on Home, to celebrate it. */
export const HOME_RESULT_DAYS = 3

/** The challenges Home shows: those running or waiting, and those that ended in the last few
 * days (not abandoned ones). */
export function homeChallenges(view: ChallengesView): Challenge[] {
  const asOf = Date.parse(view.as_of)
  return view.challenges.filter((challenge) => {
    if (challenge.state === 'running' || challenge.state === 'waiting') return true
    if (challenge.state !== 'finished') return false
    const ended = (asOf - Date.parse(challenge.ends_on)) / 86_400_000
    return ended >= 1 && ended <= HOME_RESULT_DAYS
  })
}

/** Your own challenge's tiers as you type them: "80, 90, 100" → [80, 90, 100], or an error. */
export function parseTiers(values: string[]): { tiers: number[] } | { error: string } {
  const tiers = values.filter((value) => value.trim() !== '').map((value) => Number(value))
  if (tiers.length === 0) return { error: 'Set at least one tier.' }
  if (tiers.some((tier) => !Number.isInteger(tier) || tier < 1 || tier > 100)) {
    return { error: 'Each tier is a whole percentage from 1 to 100.' }
  }
  if (tiers.some((tier, index) => index > 0 && tier <= tiers[index - 1])) {
    return { error: 'Each tier is higher than the one before.' }
  }
  return { tiers }
}

/** The day `days` days after `isoDate`, counting it as the first: a 7-day window from Monday
 * ends on Sunday. */
export function lastDay(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  const end = new Date(Date.UTC(year, month - 1, day + days - 1))
  return end.toISOString().slice(0, 10)
}
