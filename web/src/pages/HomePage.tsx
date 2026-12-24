import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { ChallengeBlock } from '@/components/home/ChallengeBlock'
import {
  type HabitsToday,
  HabitsTodayBlock,
  loadHabitsToday,
} from '@/components/home/HabitsTodayBlock'
import { HomeHero } from '@/components/home/HomeHero'
import { PinnedQuests } from '@/components/home/PinnedQuests'
import {
  ScreenCard,
  SleepCard,
  screenLimit,
  sleepDaysToLoad,
  sleepGoal,
} from '@/components/home/StatusBlocks'
import { WeekCard } from '@/components/home/WeekCard'
import { PageError, PageLoading } from '@/components/PageState'
import { type DialogTask, TimeBlockDialog } from '@/components/quests/time/TimeBlockDialog'
import { useSessionActions } from '@/components/quests/time/useSessionActions'
import { StatusToast } from '@/components/ui/status-toast'
import {
  type ChallengesView,
  getChallenges,
  getPinnedGoals,
  getScreenDaily,
  getScreenDashboard,
  getSleepView,
  getTodayQuests,
  getWeekSoFar,
  type PinnedGoals,
  type ScreenDashboard,
  type SleepView,
  type TodayQuests,
  type WeekSoFar,
} from '@/lib/api'
import { useShell } from '@/lib/asOf'
import { homeChallenges } from '@/lib/challenges'
import { HABITS_CHANGED_EVENT } from '@/lib/habits'
import { useFocusTools } from '@/lib/homeHero'
import { recentWeeks } from '@/lib/homeWeeks'
import { viewKey } from '@/lib/pageViews'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { useReturn } from '@/lib/useReturn'
import { cn } from '@/lib/utils'
import { keepOnDevice, peekView, useRememberedView } from '@/lib/viewCache'

/** Every source Home reads. A source that fails is null, and only its blocks say so. */
export type HomeData = {
  today: TodayQuests | null
  habits: HabitsToday | null
  week: WeekSoFar | null
  quests: PinnedGoals | null
  sleep: SleepView | null
  screen: ScreenDashboard | null
  /** Daily screen time bars for the last five weeks (Monday to Sunday) up to the As of day. */
  screenDays: ScreenDashboard['daily'] | null
  /** Your challenges, for the event card. */
  challenges: ChallengesView | null
}

/** Daily screen time bars from the Week view's first Monday to the As of day, which also hold
 * the Day view's last seven days: one request. */
function loadScreenDays(asOf: string): Promise<ScreenDashboard['daily']> {
  return getScreenDaily(recentWeeks(asOf)[0], asOf)
}

/** How each of Home's sources loads for the As of day, in the order the page shows them. */
const homeSources: { [K in keyof HomeData]: (asOf: string) => Promise<NonNullable<HomeData[K]>> } =
  {
    today: getTodayQuests,
    sleep: (asOf) => getSleepView(asOf, sleepDaysToLoad(asOf)),
    screen: (asOf) => getScreenDashboard('day', asOf),
    screenDays: loadScreenDays,
    habits: loadHabitsToday,
    week: getWeekSoFar,
    challenges: getChallenges,
    quests: getPinnedGoals,
  }

const ALL_SOURCES = Object.keys(homeSources) as (keyof HomeData)[]

/** Writing Home down waits for a quiet moment after the last change. */
const KEEP_AFTER_MS = 500

/** What each row of cards needs before it shows, beyond the rows above. Today comes first: the
 * hero above them lists its sessions, and grows with them on a phone. */
const ROWS: (keyof HomeData)[][] = [
  ['today', 'sleep', 'screen', 'screenDays', 'habits'],
  ['week'],
  ['challenges'],
  ['quests'],
]

/** How many rows can show: a row waits for the ones above it, so a card that arrives never pushes
 * down one you are already reading. */
export function rowsReady(data: Partial<HomeData> | null): number {
  const waiting = ROWS.findIndex((keys) => keys.some((key) => data?.[key] === undefined))
  return waiting === -1 ? ROWS.length : waiting
}

/** What a habit change can move: the Habits block, Habits kept in This week so far, and the
 * challenges, which are windows over habits. */
const HABIT_SOURCES: (keyof HomeData)[] = ['habits', 'week', 'challenges']

/** Loads `keys`, a source that fails as null, calling `onOne` as each arrives. */
async function loadHome(
  asOf: string,
  keys: (keyof HomeData)[],
  onOne: (key: keyof HomeData, value: HomeData[keyof HomeData]) => void,
): Promise<Partial<HomeData>> {
  const values = await Promise.all(
    keys.map(async (key) => {
      const value = await homeSources[key](asOf).catch(() => null)
      onOne(key, value)
      return value
    }),
  )
  return Object.fromEntries(keys.map((key, index) => [key, values[index]]))
}

/**
 * Home: the single daily entry point. A hero with a quote, your day as a dial, the month and the
 * focus tools over a background you choose; then Sleep and Screen time, This week (which also asks
 * about sessions without an answer) beside your Habits, a running challenge, and your quests. Each card is a doorway into its
 * section. The header floats over the hero (see `Layout`).
 */
export function HomePage() {
  const { asOf, setAsOf, openCalendar } = useShell()
  const [params] = useSearchParams()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const on = params.get('on')
  const search = on === null ? '' : new URLSearchParams({ on }).toString()
  const [data, setData] = useRememberedView<Partial<HomeData>>(viewKey.home(asOf))
  const ready = rowsReady(data)
  // On the first load each source shows as it arrives; later reads replace theirs together.
  const filling = useRef(false)
  filling.current = ready < ROWS.length
  // The next time the app opens today, it starts from here while it reads again. Kept only once
  // everything loaded, and from the day's own answer: `data` can still be the day you came from.
  useEffect(() => {
    if (on !== null || data === null) return
    const timer = setTimeout(() => {
      const home = peekView<Partial<HomeData>>(viewKey.home(asOf))
      if (home !== null && ALL_SOURCES.every((key) => home[key] != null))
        keepOnDevice(viewKey.home(asOf), home)
    }, KEEP_AFTER_MS)
    return () => clearTimeout(timer)
  }, [asOf, on, data])
  const [scheduling, setScheduling] = useState<{ task: DialogTask | null } | null>(null)

  // Each source shows its newest read only: a slow one must not put back what a later change moved.
  const turns = useRef<Partial<Record<keyof HomeData, number>>>({})
  const read = useCallback(
    async (keys: (keyof HomeData)[]) => {
      const mine = keys.map((key) => {
        const turn = (turns.current[key] ?? 0) + 1
        turns.current[key] = turn
        return turn
      })
      const all = await loadHome(asOf, keys, (key, value) => {
        if (filling.current && turns.current[key] === mine[keys.indexOf(key)])
          setData((current) => ({ ...current, [key]: value }))
      })
      const newest = keys.filter((key, index) => turns.current[key] === mine[index])
      return Object.fromEntries(newest.map((key) => [key, all[key]])) as Partial<HomeData>
    },
    [asOf, setData],
  )

  // A change reloads only the sources it can move, so the rest of Home neither waits for nor
  // repeats reads that cannot have changed.
  const reload = useCallback(
    async (keys: (keyof HomeData)[]) => {
      const newest = await read(keys)
      setData((current) => (current === null ? null : { ...current, ...newest }))
    },
    [read, setData],
  )
  const refresh = useCallback(() => reload(ALL_SOURCES), [reload])
  const refreshHabits = useCallback(() => reload(HABIT_SOURCES), [reload])
  const refreshQuests = useCallback(() => reload(['quests', 'today']), [reload])

  useEffect(() => {
    let cancelled = false
    void read(ALL_SOURCES).then((newest) => {
      if (!cancelled) setData((current) => ({ ...current, ...newest }))
    })
    return () => {
      cancelled = true
    }
  }, [read, setData])

  // Back from another tab or device: read again. A source that fails now keeps what it showed.
  useReturn(() => {
    void read(ALL_SOURCES).then((newest) => {
      const answered = Object.entries(newest).filter(([, value]) => value !== null)
      setData((current) =>
        current === null ? null : { ...current, ...Object.fromEntries(answered) },
      )
    })
  })

  // A habit made from the Habits block's New habit button shows at once.
  useEffect(() => {
    const onChange = () => void refreshHabits()
    window.addEventListener(HABITS_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(HABITS_CHANGED_EVENT, onChange)
  }, [refreshHabits])

  // The orb's Sessions to answer comes here from another page: once the week shows, it scrolls to it.
  const { hash } = useLocation()
  const weekShown = ready > 1
  useEffect(() => {
    if (!weekShown || hash === '') return
    // After the page's own entrance, which starts at the top.
    const timer = setTimeout(
      () =>
        document
          .getElementById(hash.slice(1))
          ?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' }),
      350,
    )
    return () => clearTimeout(timer)
  }, [hash, weekShown, reduced])

  // The cards leave room for the focus tools at the right edge, while they show.
  const tools = useFocusTools() === 'shown'
  const { actions, status, error, dialogs } = useSessionActions(refresh)

  const schedule = (task: DialogTask | null) => setScheduling({ task })

  return (
    <div className="relative isolate flex flex-col">
      <HomeHero
        sessions={data?.today?.blocks ?? null}
        night={data?.sleep?.night ?? null}
        asOf={asOf}
        onAsOfChange={setAsOf}
        onOpenCalendar={openCalendar}
      />
      <div
        className={cn(
          'mx-auto flex w-full flex-col gap-5 px-4 py-5 md:gap-6 md:px-6 md:py-6',
          tools && 'lg:pr-24',
        )}
        aria-busy={ready < ROWS.length}
      >
        <StatusToast message={status} />
        {error !== null && <PageError message={error} />}

        {/* Sleep and Screen time in one low row, then the week beside your habits, both as tall
            as the taller one. One column on a phone. */}
        {data !== null && ready > 0 && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
            <SleepCard
              sleep={data.sleep ?? null}
              goal={sleepGoal(data.habits ?? null)}
              asOf={asOf}
              search={search}
            />
            <ScreenCard
              today={data.screen ?? null}
              days={data.screenDays ?? null}
              limit={screenLimit(data.screen ?? null, data.habits ?? null)}
              asOf={asOf}
              search={search}
            />
          </div>
        )}
        {data !== null && ready > 1 && (
          <div className="grid grid-cols-1 gap-5 md:gap-6 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
            <WeekCard
              today={data.today ?? null}
              week={data.week ?? null}
              asOf={asOf}
              search={search}
              actions={actions}
              onPlan={() => schedule(null)}
            />
            <HabitsTodayBlock
              habits={data.habits ?? null}
              search={search}
              onChanged={refreshHabits}
            />
          </div>
        )}
        {ready > 2 && data?.challenges != null && (
          <ChallengeBlock challenges={homeChallenges(data.challenges)} search={search} />
        )}
        {data !== null && ready > 3 && (
          <PinnedQuests
            quests={data.quests ?? null}
            asOf={asOf}
            search={search}
            onChanged={refreshQuests}
          />
        )}
        {ready < ROWS.length && <PageLoading key={ready} />}
      </div>

      {dialogs}
      <TimeBlockDialog
        open={scheduling !== null}
        onOpenChange={(open) => !open && setScheduling(null)}
        task={scheduling?.task}
        onSaved={refresh}
      />
    </div>
  )
}
