import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChallengeBlock } from '@/components/home/ChallengeBlock'
import { FieldOfView } from '@/components/home/FieldOfView'
import {
  type HabitsToday,
  HabitsTodayBlock,
  loadHabitsToday,
} from '@/components/home/HabitsTodayBlock'
import { HomeHero } from '@/components/home/HomeHero'
import { ToConfirmBlock } from '@/components/home/QuestBlocks'
import {
  QuestsCard,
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
  getMainQuests,
  getScreenDaily,
  getScreenDashboard,
  getSleepView,
  getTodayQuests,
  getWeekSoFar,
  type MainQuests,
  type ScreenDashboard,
  type SleepView,
  type TodayQuests,
  type WeekSoFar,
} from '@/lib/api'
import { useShell } from '@/lib/asOf'
import { homeChallenges } from '@/lib/challenges'
import { greetingForHour } from '@/lib/greeting'
import { HABITS_CHANGED_EVENT } from '@/lib/habits'
import { recentWeeks } from '@/lib/homeWeeks'
import { viewKey } from '@/lib/pageViews'
import { useRememberedView } from '@/lib/viewCache'

/** Every source Home reads. A source that fails is null, and only its blocks say so. */
export type HomeData = {
  today: TodayQuests | null
  habits: HabitsToday | null
  week: WeekSoFar | null
  quests: MainQuests | null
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

/** How each of Home's sources loads for the As of day. */
const homeSources: { [K in keyof HomeData]: (asOf: string) => Promise<NonNullable<HomeData[K]>> } =
  {
    today: getTodayQuests,
    habits: loadHabitsToday,
    week: getWeekSoFar,
    quests: () => getMainQuests(),
    sleep: (asOf) => getSleepView(asOf, sleepDaysToLoad(asOf)),
    screen: (asOf) => getScreenDashboard('day', asOf),
    screenDays: loadScreenDays,
    challenges: getChallenges,
  }

const ALL_SOURCES = Object.keys(homeSources) as (keyof HomeData)[]

/** What a habit change can move: the Habits block, Habits kept in This week so far, and the
 * challenges, which are windows over habits. */
const HABIT_SOURCES: (keyof HomeData)[] = ['habits', 'week', 'challenges']

/** Loads `keys` (every source by default); a source that fails is null. */
export async function loadHome(
  asOf: string,
  keys: (keyof HomeData)[] = ALL_SOURCES,
): Promise<Partial<HomeData>> {
  const values = await Promise.all(keys.map((key) => homeSources[key](asOf).catch(() => null)))
  return Object.fromEntries(keys.map((key, index) => [key, values[index]]))
}

/**
 * Home: the single daily entry point. A short hero with the time, the date, a line for the day,
 * and the focus tools over a background you choose; then your day at a glance (Sleep, Screen
 * time, This week, Habits), sessions to confirm, and your quests. Each card is a doorway into its
 * section. The header floats over the hero (see `Layout`).
 */
export function HomePage() {
  const { asOf, displayName, setAsOf } = useShell()
  const [params] = useSearchParams()
  const on = params.get('on')
  const search = on === null ? '' : new URLSearchParams({ on }).toString()
  const [data, setData] = useRememberedView<HomeData>(viewKey.home(asOf))
  const [scheduling, setScheduling] = useState<{ task: DialogTask | null } | null>(null)
  const greeting = greetingForHour(new Date().getHours())

  // A change reloads only the sources it can move, so the rest of Home neither waits for nor
  // repeats reads that cannot have changed.
  const reload = useCallback(
    async (keys: (keyof HomeData)[]) => {
      const next = await loadHome(asOf, keys)
      setData((current) => (current === null ? null : { ...current, ...next }))
    },
    [asOf, setData],
  )
  const refresh = useCallback(() => reload(ALL_SOURCES), [reload])
  const refreshHabits = useCallback(() => reload(HABIT_SOURCES), [reload])
  const refreshQuests = useCallback(() => reload(['quests', 'today']), [reload])

  useEffect(() => {
    let cancelled = false
    void loadHome(asOf).then((next) => {
      if (!cancelled) setData(next as HomeData)
    })
    return () => {
      cancelled = true
    }
  }, [asOf, setData])

  // A habit made from the Habits block's New habit button shows at once.
  useEffect(() => {
    const onChange = () => void refreshHabits()
    window.addEventListener(HABITS_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(HABITS_CHANGED_EVENT, onChange)
  }, [refreshHabits])

  const { actions, status, error, dialogs } = useSessionActions(refresh)

  const schedule = (task: DialogTask | null) => setScheduling({ task })

  return (
    <div className="relative isolate flex flex-col">
      <HomeHero displayName={displayName} greeting={greeting} asOf={asOf} onAsOfChange={setAsOf} />
      {data === null ? (
        <PageLoading />
      ) : (
        <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-5 px-4 py-5 md:gap-6 md:px-6 md:py-6 lg:pr-24 lg:pl-6">
          <StatusToast message={status} />
          {error !== null && <PageError message={error} />}

          {/* Your day at a glance: Sleep, Screen time, This week, and Habits. One column on a
              phone. From md, Sleep and Screen time are wide and stacked one above the other,
              with This week and Habits side by side under them. From xl they form a field of
              view in three columns: Sleep over Screen time on the left, This week in the
              centre and Habits on the right, both as tall as the two stacked cards. The outer
              columns turn gently inward at the top of Home and flatten as you scroll
              (`FieldOfView`). There the rows have fixed heights and every card fills its cell:
              lists scroll inside, so no card grows, shrinks, or pushes another. */}
          <FieldOfView className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.35fr)_minmax(0,1.05fr)] xl:grid-rows-[14rem_14rem]">
            <SleepCard
              sleep={data.sleep}
              goal={sleepGoal(data.habits)}
              asOf={asOf}
              search={search}
              className="fov-left md:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-1 xl:h-full"
            />
            <ScreenCard
              today={data.screen}
              days={data.screenDays}
              limit={screenLimit(data.screen, data.habits)}
              asOf={asOf}
              search={search}
              className="fov-left md:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-2 xl:h-full"
            />
            <WeekCard
              today={data.today}
              week={data.week}
              asOf={asOf}
              search={search}
              actions={actions}
              onPlan={() => schedule(null)}
              habitsWeek={data.habits?.view.week ?? null}
              className="fov-centre xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:h-full"
            />
            <HabitsTodayBlock
              habits={data.habits}
              search={search}
              onChanged={refreshHabits}
              className="fov-right xl:col-start-3 xl:row-span-2 xl:row-start-1 xl:h-full"
            />
          </FieldOfView>

          {/* Sessions waiting for an answer come right after the field, as compact rows. */}
          <ToConfirmBlock today={data.today} search={search} actions={actions} />
          {data.challenges !== null && (
            <ChallengeBlock challenges={homeChallenges(data.challenges)} search={search} />
          )}
          <QuestsCard quests={data.quests} search={search} onChanged={refreshQuests} />
        </div>
      )}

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
