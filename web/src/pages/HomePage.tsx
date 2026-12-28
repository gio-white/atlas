import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { BalanceCard } from '@/components/home/BalanceCard'
import { ChallengeBlock } from '@/components/home/ChallengeBlock'
import { EnergyLine } from '@/components/home/EnergyLine'
import {
  type HabitsToday,
  HabitsTodayBlock,
  habitsToday,
  loadHabitsToday,
} from '@/components/home/HabitsTodayBlock'
import { HomeHero } from '@/components/home/HomeHero'
import { PhoneHome } from '@/components/home/PhoneHome'
import { PinnedQuests } from '@/components/home/PinnedQuests'
import {
  ScreenCard,
  SleepCard,
  screenLimit,
  sleepDaysToLoad,
  sleepGoal,
} from '@/components/home/StatusBlocks'
import { StatusStack } from '@/components/home/StatusStack'
import { WeekCard } from '@/components/home/WeekCard'
import { PageError, PageLoading } from '@/components/PageState'
import { type DialogTask, TimeBlockDialog } from '@/components/quests/time/TimeBlockDialog'
import { useSessionActions } from '@/components/quests/time/useSessionActions'
import { StatusToast } from '@/components/ui/status-toast'
import {
  type ChallengesView,
  type EnergyView,
  earlyHome,
  getChallenges,
  getEnergy,
  getHome,
  getPinnedGoals,
  getPrism,
  getScreenDaily,
  getScreenDashboard,
  getSleepView,
  getTodayQuests,
  getWeekSoFar,
  type HomeAnswer,
  type PinnedGoals,
  type PrismView,
  type ScreenDashboard,
  type SleepView,
  type TodayQuests,
  type WeekSoFar,
} from '@/lib/api'
import { useDaySearch, useShell } from '@/lib/asOf'
import { homeChallenges } from '@/lib/challenges'
import { HABITS_CHANGED_EVENT } from '@/lib/habits'
import { recentWeeks } from '@/lib/homeWeeks'
import { isOffline } from '@/lib/offline'
import { viewKey } from '@/lib/pageViews'
import { useMediaQuery, usePhone, WIDE } from '@/lib/useMediaQuery'
import { useReturn } from '@/lib/useReturn'
import { todayIso } from '@/lib/utils'
import { keepOnDevice, keepView, peekView, useRememberedView } from '@/lib/viewCache'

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
  /** Your balance, for the card beside Quests. */
  prism: PrismView | null
  /** Today's energy and the last seven days'. */
  energy: EnergyView | null
}

/** The days of trend Prism's two cards ask for: Energy draws them. */
const PRISM_DAYS = 7

/** Daily screen time bars from the Week view's first Monday to the As of day, which also hold
 * the Day view's last seven days: one request. */
function loadScreenDays(asOf: string): Promise<ScreenDashboard['daily']> {
  return getScreenDaily(recentWeeks(asOf)[0], asOf)
}

/** How each of Home's sources loads on its own for the As of day. */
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
    prism: (asOf) => getPrism(asOf, PRISM_DAYS),
    energy: (asOf) => getEnergy(asOf, PRISM_DAYS),
  }

const ALL_SOURCES = Object.keys(homeSources) as (keyof HomeData)[]

/** Writing Home down waits for a quiet moment after the last change. */
const KEEP_AFTER_MS = 500

/** What a habit change can move: the Habits block, Habits kept in This week so far, the
 * challenges, which are windows over habits, and your balance, which counts them. */
const HABIT_SOURCES: (keyof HomeData)[] = ['habits', 'week', 'challenges', 'prism']

function homeData(asOf: string, home: HomeAnswer): HomeData {
  return {
    today: home.today,
    sleep: home.sleep,
    screen: home.screen,
    screenDays: home.screen_days,
    habits: habitsToday(asOf, home.habits_day, home.habits_week, home.freezes, home.habits),
    week: home.week,
    challenges: home.challenges,
    quests: home.quests,
    prism: home.prism,
    energy: home.energy,
  }
}

/** Remembers the read `index.html` started, so Home's first drawing already has its cards. Drawing
 * it empty and then again with them takes a phone about twice as long. Nothing to wait for when
 * the device kept today's Home. */
export async function rememberEarlyHome(): Promise<void> {
  const day = todayIso()
  if (peekView(viewKey.home(day)) !== null) return
  const home = await earlyHome(day)
  if (home !== null && peekView(viewKey.home(day)) === null)
    keepView(viewKey.home(day), homeData(day, home))
}

/** Loads `keys`, a source that fails as null. The whole of Home is one request; if that fails, each
 * source is asked for on its own, so one that is broken does not take the others with it. Without
 * the computer only the whole is saved on the device, so any part is taken from there. */
export async function loadHome(asOf: string, keys: (keyof HomeData)[]): Promise<Partial<HomeData>> {
  if (keys === ALL_SOURCES) {
    const home = await getHome(asOf).catch(() => null)
    if (home !== null) return homeData(asOf, home)
  } else if (isOffline()) {
    const home = await getHome(asOf).catch(() => null)
    if (home !== null) {
      const all = homeData(asOf, home)
      return Object.fromEntries(keys.map((key) => [key, all[key]]))
    }
  }
  const values = await Promise.all(keys.map((key) => homeSources[key](asOf).catch(() => null)))
  return Object.fromEntries(keys.map((key, index) => [key, values[index]]))
}

/**
 * Home: the single daily entry point. A hero with a quote over a background you choose, then on a
 * wide screen three rows: the month, your day as a dial, Sleep, Screen time and Energy; This week
 * (which also asks about sessions without an answer) beside your Habits; your quests beside your
 * balance, after a running challenge. Narrower, your day comes first and Sleep and Screen time are
 * larger cards under it. A phone has an arrangement of its own (`PhoneHome`).
 * Each card is a doorway into its section. The header floats over the hero (see `Layout`).
 */
export function HomePage() {
  const { asOf, setAsOf, openCalendar } = useShell()
  const [params] = useSearchParams()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const on = params.get('on')
  const search = useDaySearch()
  const [data, setData] = useRememberedView<Partial<HomeData>>(viewKey.home(asOf))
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
      const all = await loadHome(asOf, keys)
      const newest = keys.filter(
        (key, index) =>
          turns.current[key] === mine[index] &&
          // With the computer away and nothing saved, a card keeps what it shows.
          !(all[key] === null && isOffline()),
      )
      return Object.fromEntries(newest.map((key) => [key, all[key]])) as Partial<HomeData>
    },
    [asOf],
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
  const weekShown = data !== null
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

  const wide = useMediaQuery(WIDE)
  const phone = usePhone()
  const sleep = {
    sleep: data?.sleep ?? null,
    goal: sleepGoal(data?.habits ?? null),
    asOf,
    search,
  }
  const screen = {
    days: data?.screenDays ?? null,
    limit: screenLimit(data?.screen ?? null, data?.habits ?? null),
    asOf,
    search,
  }
  const { actions, status, error, dialogs } = useSessionActions(refresh)

  const schedule = (task: DialogTask | null) => setScheduling({ task })
  const windows = (
    <>
      {dialogs}
      <TimeBlockDialog
        open={scheduling !== null}
        onOpenChange={(open) => !open && setScheduling(null)}
        task={scheduling?.task}
        onSaved={refresh}
      />
    </>
  )

  if (phone)
    return (
      <>
        <PhoneHome
          data={data}
          error={error}
          asOf={asOf}
          search={search}
          actions={actions}
          onPlan={() => schedule(null)}
          onHabitsChanged={refreshHabits}
          onQuestsChanged={refreshQuests}
        />
        <StatusToast message={status} />
        {windows}
      </>
    )

  return (
    <div className="relative isolate flex flex-col">
      <HomeHero
        sessions={data?.today?.blocks ?? null}
        night={data?.sleep?.night ?? null}
        asOf={asOf}
        onAsOfChange={setAsOf}
        onOpenCalendar={openCalendar}
        status={
          wide ? (
            <StatusStack
              loading={data === null}
              screen={data?.screen ?? null}
              energy={data?.energy ?? null}
              {...sleep}
              {...screen}
            />
          ) : null
        }
      />
      <div
        className="mx-auto flex w-full flex-col gap-5 px-4 py-5 md:px-6"
        aria-busy={data === null}
      >
        <StatusToast message={status} />
        {error !== null && <PageError message={error} />}

        {data !== null && !wide && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <SleepCard {...sleep} />
            <ScreenCard today={data.screen ?? null} {...screen} />
            <EnergyLine
              className="md:col-span-2"
              energy={data.energy ?? null}
              asOf={asOf}
              search={search}
            />
          </div>
        )}
        {/* The week beside your habits, both as tall as the taller one; four columns of habits get
            more of the row. */}
        {data !== null && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.42fr)_minmax(0,1fr)] xl:has-[.habits-wide]:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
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
        {data?.challenges != null && (
          <ChallengeBlock challenges={homeChallenges(data.challenges)} search={search} />
        )}
        {data !== null && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.42fr)_minmax(0,1fr)]">
            <PinnedQuests
              quests={data.quests ?? null}
              asOf={asOf}
              search={search}
              onChanged={refreshQuests}
            />
            <BalanceCard prism={data.prism ?? null} search={search} />
          </div>
        )}
        {data === null && <PageLoading />}
      </div>

      {windows}
    </div>
  )
}
