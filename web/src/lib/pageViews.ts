import {
  type AreaSuggestion,
  type AreaView,
  type CatalogEntry,
  type ChallengesView,
  type EnergyView,
  getArea,
  getChallengeCatalog,
  getChallenges,
  getEnergy,
  getHabitDetail,
  getHabitsSpan,
  getHealthView,
  getHome,
  getInbox,
  getPlan,
  getPrism,
  getQuestMap,
  getScreenDashboard,
  getSeasonScores,
  getSideQuestsView,
  getSleepView,
  getThisWeek,
  type Habit,
  type HabitFreeze,
  type HabitSpan,
  type HabitsSpanView,
  type HealthView,
  listAreaSuggestions,
  listCaptures,
  listFreezes,
  listHabits,
  listLibraryTitles,
  listLibraryTopics,
  listNotes,
  listSeasonPresets,
  listSeasons,
  type PrismView,
  type Season,
  type SeasonPreset,
  type SeasonScores,
} from '@/lib/api'
import { canSave, isOffline } from '@/lib/offline'
import { rangeDays, SLEEP_RANGES, type SleepRange, sleepRange } from '@/lib/sleep'
import { weekRangeUtc, weekStart } from '@/lib/timeBlocks'
import { keepView, peekView } from '@/lib/viewCache'

/**
 * The keys pages remember their views under (`useRememberedView`), and the reads behind the pages
 * that `preloadPageViews` warms, in one place so a page and the preload can never disagree.
 */
export const viewKey = {
  home: (asOf: string) => `home:${asOf}`,
  habits: (span: HabitSpan, asOf: string) => `habits:${span}:${asOf}`,
  habit: (slug: string, asOf: string) => `habit:${slug}:${asOf}`,
  challenges: (asOf: string) => `challenges:${asOf}`,
  plan: (monday: string) => `plan:${monday}`,
  week: (asOf: string) => `week:${asOf}`,
  sleep: (range: SleepRange, asOf: string) => `sleep:${range}:${asOf}`,
  health: (range: SleepRange, asOf: string) => `health:${range}:${asOf}`,
  screen: (period: string, asOf: string) => `screen:${period}:${asOf}`,
  library: (period: string, asOf: string) => `library:${period}:${asOf}`,
  prism: (asOf: string) => `prism:${asOf}`,
  prismNights: (asOf: string) => `prism-nights:${asOf}`,
  balance: (asOf: string) => `balance:${asOf}`,
  trend: (days: number, asOf: string) => `prism-trend:${days}:${asOf}`,
  seasons: (today: string) => `seasons:${today}`,
  days: (start: string, end: string) => `days:${start}:${end}`,
  day: (day: string) => `day:${day}`,
  quest: (name: string) => `quest:${name}`,
}

export type HabitsLoaded = { view: HabitsSpanView; freezes: HabitFreeze[]; archived: Habit[] }

export function habitsLoaded(
  view: HabitsSpanView,
  freezes: HabitFreeze[],
  habits: Habit[],
): HabitsLoaded {
  return { view, freezes, archived: habits.filter((habit) => habit.archived_at !== null) }
}

export async function loadHabitsPage(day: string, span: HabitSpan): Promise<HabitsLoaded> {
  const [view, freezes, habits] = await Promise.all([
    getHabitsSpan(span, day),
    listFreezes(),
    listHabits(),
  ])
  return habitsLoaded(view, freezes, habits)
}

export type ChallengesLoaded = { view: ChallengesView; catalog: CatalogEntry[] }

export async function loadChallengesPage(asOf: string): Promise<ChallengesLoaded> {
  const [view, catalog] = await Promise.all([getChallenges(asOf), getChallengeCatalog(asOf)])
  return { view, catalog }
}

export function loadPlanPage(monday: string) {
  const range = weekRangeUtc(monday)
  return getPlan(range.start, range.end)
}

/** Prism's overview. Health may be missing: only its own card needs it. */
export type PrismLoaded = {
  prism: PrismView
  energy: EnergyView
  seasons: Season[]
  suggestions: AreaSuggestion[]
  /** Its last week, for the overview's Health. */
  health: HealthView | null
}

export async function loadPrismPage(asOf: string): Promise<PrismLoaded> {
  const [prism, energy, seasons, suggestions, health] = await Promise.all([
    getPrism(asOf),
    getEnergy(asOf),
    listSeasons(asOf),
    listAreaSuggestions(),
    getHealthView(asOf, rangeDays('week')).catch(() => null),
  ])
  return { prism, energy, seasons, suggestions, health }
}

/** Balance with every area's own answer, by slug, so opening another area waits for nothing. */
export type BalanceLoaded = {
  prism: PrismView
  compared: SeasonScores[]
  areas: Record<string, AreaView>
}

export async function loadBalancePage(asOf: string): Promise<BalanceLoaded> {
  const [prism, compared] = await Promise.all([getPrism(asOf), getSeasonScores(asOf)])
  const areas = await Promise.all(prism.areas.map((area) => getArea(area.slug, asOf)))
  return { prism, compared, areas: Object.fromEntries(areas.map((view) => [view.area.slug, view])) }
}

export type SeasonsLoaded = { seasons: Season[]; presets: SeasonPreset[] }

export async function loadSeasonPage(today: string): Promise<SeasonsLoaded> {
  const [seasons, presets] = await Promise.all([listSeasons(today), listSeasonPresets()])
  return { seasons, presets }
}

/**
 * Read the main pages' views as each page opens by default (Quests, Side quests, Inbox, Plan,
 * Habits, Challenges, Prism, Balance, This week, Sleep, Health, Screen time) for `asOf`, one after another, and remember
 * each, so the first visit to a page shows content at once. A view already remembered is skipped;
 * a failed read is left to the page, which reads again when it opens.
 */
export async function preloadPageViews(asOf: string): Promise<void> {
  const monday = weekStart(asOf)
  const range = sleepRange.read()
  const reads: [string, () => Promise<unknown>][] = [
    [viewKey.quest('quest-map'), getQuestMap],
    [viewKey.habits('week', asOf), () => loadHabitsPage(asOf, 'week')],
    [viewKey.plan(monday), () => loadPlanPage(monday)],
    [viewKey.quest('side-quests'), getSideQuestsView],
    [viewKey.quest('inbox'), getInbox],
    [viewKey.prism(asOf), () => loadPrismPage(asOf)],
    [viewKey.balance(asOf), () => loadBalancePage(asOf)],
    [viewKey.week(asOf), () => getThisWeek(asOf)],
    [viewKey.sleep(range, asOf), () => getSleepView(asOf, rangeDays(range))],
    [viewKey.health(range, asOf), () => getHealthView(asOf, rangeDays(range))],
    [viewKey.screen('week', asOf), () => getScreenDashboard('week', asOf)],
    [viewKey.challenges(asOf), () => loadChallengesPage(asOf)],
  ]
  for (const [key, read] of reads) {
    if (peekView(key) !== null) continue
    try {
      const value = await read()
      if (value != null && peekView(key) === null) keepView(key, value)
    } catch {
      // The page reads again when it opens and shows its own error.
    }
  }
}

/** How far back the heatmap in a habit's pane reaches: 13 weeks. */
export const HEATMAP_DAYS = 91

const SAVE_EVERY_MS = 10 * 60_000
let lastSaved: { day: string; at: number } | null = null

/**
 * Asks for what the app shows without the computer and nothing else has asked for, which saves it
 * on this device (`lib/offline.ts`): Habits with each habit's own page, this week's Plan,
 * what waits in the Inbox, the Library, Prism, and Health, one after another. Then tomorrow's Home and Habits, so the app opens on the new
 * day the next morning even if the computer is still asleep. At most every ten minutes.
 */
export async function saveForOffline(today: string, tomorrow: string): Promise<void> {
  if (!canSave() || isOffline()) return
  if (lastSaved?.day === today && Date.now() - lastSaved.at < SAVE_EVERY_MS) return
  lastSaved = { day: today, at: Date.now() }
  try {
    await listCaptures()
    await listNotes({ linked: false })
    await listLibraryTitles()
    await listLibraryTopics()
    await getHabitsSpan('month', today)
    await loadPlanPage(weekStart(today))
    await loadPrismPage(today)
    await loadBalancePage(today)
    await loadSeasonPage(today)
    for (const { days } of SLEEP_RANGES) await getHealthView(today, days)
    for (const day of [today, tomorrow]) {
      const { view } = await loadHabitsPage(day, 'week')
      for (const { habit } of view.rows) {
        // Its pane on the Habits page, and its own page.
        await getHabitDetail(habit.slug, day, HEATMAP_DAYS)
        await getHabitDetail(habit.slug, day)
      }
    }
    await getHome(tomorrow)
  } catch {
    // Away, most likely: tried again the next time you come back to the app.
    lastSaved = null
  }
}
