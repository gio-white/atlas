import type {
  AreaFocus,
  AreaLink,
  AreaLinkScore,
  AreaReading,
  AreaThing,
  Energy,
  EnergyPart,
  EnergyPartKind,
  Season,
} from '@/lib/api'
import { shiftPeriodDate } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { formatClock } from '@/lib/sleep'

/** How Prism's answers are worded. Every score comes from the server; nothing is worked out here. */

const READING_NAMES: Record<AreaReading, string> = {
  asleep_minutes: 'Time asleep',
  bad_app_minutes: 'Time on bad apps',
  steps: 'Steps',
  workout_minutes: 'Workouts',
}

/** The name of something that counts toward an area. */
export function thingName(thing: { name: string | null; reading: AreaReading | null }): string {
  return thing.name ?? (thing.reading === null ? 'Something' : READING_NAMES[thing.reading])
}

/** One habit, goal, or reading, whatever area it is in. */
export function thingKey({ habit, goal, reading }: Omit<AreaThing, 'name'>): string {
  return `${habit}/${goal}/${reading}`
}

export function sameThing(a: Omit<AreaThing, 'name'>, b: Omit<AreaThing, 'name'>): boolean {
  return thingKey(a) === thingKey(b)
}

/** A score as it is written: whole, and a dash without one. */
export function scoreText(score: number | null): string {
  return score === null ? '—' : String(Math.round(score))
}

/** "+7", "−3", "0". */
export function signed(points: number): string {
  const whole = Math.round(points)
  if (whole === 0) return '0'
  return whole > 0 ? `+${whole}` : `−${-whole}`
}

/** "+7 in 30 days"; null while there is nothing to compare with. */
export function changeLine(change: number | null): string | null {
  if (change === null) return null
  return Math.round(change) === 0 ? 'Same as 30 days ago' : `${signed(change)} in 30 days`
}

function every(days: number): string {
  if (days === 1) return 'a day'
  return days === 7 ? 'a week' : `every ${days} days`
}

/** "Every day", "Every week", "Every 90 days", for a choice. */
export function everyLabel(days: number): string {
  if (days === 1) return 'Every day'
  return days === 7 ? 'Every week' : `Every ${days} days`
}

/** An amount a thing can be asked for, with its unit. */
export function amountText(thing: Pick<AreaLink, 'habit' | 'reading'>, amount: number): string {
  if (thing.habit !== null) return amount === 1 ? 'Once' : `${amount} times`
  return thing.reading === 'steps'
    ? `${amount.toLocaleString('en-GB')} steps`
    : formatMinutes(amount)
}

/** What a thing is asked for, in a few words, under its name. */
export function linkNote(link: AreaLinkScore): string {
  if (link.fading) return 'Ended, fades with time'
  const own =
    link.target !== null && link.every_days !== null
      ? { target: link.target, every_days: link.every_days }
      : null
  const asked = own ?? link.usual
  if (link.habit !== null) {
    if (own === null) return 'Habit'
    return own.target === 1
      ? `Habit, once ${every(own.every_days)}`
      : `Habit, ${own.target} ${every(own.every_days)}`
  }
  const kind = link.goal !== null ? 'Goal, ' : ''
  if (asked === null) return link.goal !== null ? 'Goal' : 'From your devices'
  const amount = amountText(link, asked.target)
  const limit = link.reading === 'bad_app_minutes' ? 'at most ' : ''
  const text = `${kind}${limit}${amount} ${every(asked.every_days)}`
  return text[0].toUpperCase() + text.slice(1)
}

const PART_NAMES: Record<EnergyPartKind, string> = {
  heart_rate_variability: 'Heart rate variability',
  last_night: 'Last night’s sleep',
  resting_heart_rate: 'Resting heart rate',
  week_sleep: 'Sleep over seven nights',
  bedtime: 'Bedtime',
  recent_effort: 'Recent effort',
}

export function partName(kind: EnergyPartKind): string {
  return PART_NAMES[kind]
}

/** A part's figure beside what it is compared with. */
export function partNote({ kind, value, usual }: EnergyPart): string {
  switch (kind) {
    case 'heart_rate_variability':
      return `${Math.round(value)} ms, usually ${Math.round(usual)} ms`
    case 'resting_heart_rate':
      return `${Math.round(value)} beats a minute, usually ${Math.round(usual)}`
    case 'last_night':
      return `${formatMinutes(value)}, your goal is ${formatMinutes(usual)}`
    case 'week_sleep':
      return `${formatMinutes(value)} a night, your goal is ${formatMinutes(usual)}`
    case 'bedtime':
      return `${formatClock(value)}, usually ${formatClock(usual)}`
    case 'recent_effort':
      return `${Math.round(value).toLocaleString('en-GB')} steps a day, usually ${Math.round(usual).toLocaleString('en-GB')}`
  }
}

/** What pulls the level down, said after "Fair" or "Low", and the same against a "High". */
const PULLS: Record<EnergyPartKind, [string, string]> = {
  heart_rate_variability: [
    'heart less rested than usual',
    'though your heart is less rested than usual',
  ],
  last_night: ['after a short night', 'even after a short night'],
  resting_heart_rate: ['heart rate above usual', 'though your heart rate is above usual'],
  week_sleep: ['short on sleep this week', 'though short on sleep this week'],
  bedtime: ['off your usual bedtime', 'though off your usual bedtime'],
  recent_effort: ['after days of more effort', 'even after days of more effort'],
}
/** A part under this is worth naming: your usual scores 75. */
const PULLS_BELOW = 70

/** An energy level as one word. */
export function energyWord(level: number): string {
  return level >= 80 ? 'High' : level >= 60 ? 'Fair' : 'Low'
}

/** The level in a few words: "High", "Fair, after a short night". */
export function energyNote(energy: Energy): string {
  const { level, parts } = energy
  if (level === null) return 'No data for last night'
  const word = energyWord(level)
  const lost = (part: EnergyPart) => part.share * (100 - part.score)
  const [most] = parts.filter((part) => part.score < PULLS_BELOW).sort((a, b) => lost(b) - lost(a))
  if (most === undefined) return word
  const [because, despite] = PULLS[most.kind]
  return `${word}, ${word === 'High' ? despite : because}`
}

export function listNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** What a season is about, by its main areas. */
export function mainAreas(focus: Pick<AreaFocus, 'name' | 'main'>[]): string {
  const main = focus.filter((one) => one.main)
  return main.length === 0 ? 'Every area the same' : listNames(main.map((one) => one.name))
}

/** The first day after a season as it was planned, for the one you put behind it. */
export function dayAfter(season: Season): string {
  return shiftPeriodDate(season.starts_on, 'day', season.days)
}

export const MOST_MAIN = 3
export const MOST_FOCUS = 5
const MAIN_FOCUS = MOST_FOCUS
const REST_FOCUS = 2
const NORMAL_FOCUS = 3

/** Your own season's focus as you put it together: the main areas lead and the others step back,
 * unless you set one yourself. This is what is sent, so it is stored as you see it. */
export function ownFocus(
  areas: { area: string; name: string }[],
  main: string[],
  set: Record<string, number>,
): AreaFocus[] {
  const rest = main.length === 0 ? NORMAL_FOCUS : REST_FOCUS
  const focus = areas.map(({ area }) => set[area] ?? (main.includes(area) ? MAIN_FOCUS : rest))
  const all = focus.reduce((sum, one) => sum + one, 0)
  return areas.map(({ area, name }, index) => ({
    area,
    name,
    focus: focus[index],
    share: all === 0 ? 0 : focus[index] / all,
    main: focus[index] > NORMAL_FOCUS,
  }))
}
