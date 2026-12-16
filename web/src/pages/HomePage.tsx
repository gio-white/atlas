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
import { NoteBlock } from '@/components/home/NoteBlock'
import { ToConfirmBlock } from '@/components/home/QuestBlocks'
import { QuestsCard, ScreenCard, SleepCard, sleepDaysToLoad } from '@/components/home/StatusBlocks'
import { WeekCard } from '@/components/home/WeekCard'
import { PageError, PageLoading } from '@/components/PageState'
import { type DialogTask, TimeBlockDialog } from '@/components/quests/time/TimeBlockDialog'
import { useSessionActions } from '@/components/quests/time/useSessionActions'
import { StatusToast } from '@/components/ui/status-toast'
import {
  type ChallengesView,
  getChallenges,
  getJournal,
  getMainQuests,
  getScreenDaily,
  getScreenDashboard,
  getSleepView,
  getTodayQuests,
  getWeekSoFar,
  type JournalDay,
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
  journal: JournalDay | null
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
    journal: getJournal,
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
 * Home: the single daily entry point. A hero with the time, a line for the day, and the focus
 * tools over a background you choose; then where you stand today (Sleep, Screen time, Habits),
 * your quests and this week's sessions, and a note for the day. Each card is a doorway into its
 * section. The header floats over the hero (see `Layout`).
 */
export function HomePage() {
  const { asOf, displayName } = useShell()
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
  const refreshJournal = useCallback(() => reload(['journal']), [reload])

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
      <HomeHero displayName={displayName} greeting={greeting} />
      {data === null ? (
        <PageLoading />
      ) : (
        <div className="mx-auto flex w-full max-w-[1352px] flex-col gap-5 px-4 py-5 md:gap-6 md:py-6 md:pr-6 md:pl-24 lg:px-24">
          <StatusToast message={status} />
          {error !== null && <PageError message={error} />}

          {/* On a phone, one column in reading order; from md, two. From lg, a field of view
              in three columns: Sleep over Screen time on the left, This week in the centre,
              Habits on the right. At the top of Home the side columns turn inward and flatten
              as you scroll (`FieldOfView`). Sleep and Screen time keep their own height and set
              the row's; This week fills it, and Habits takes exactly that height (`h-0
              min-h-full` never lets it push the row) and scrolls inside. Then Quests and the
              note. */}
          <FieldOfView className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="fov-left contents lg:flex lg:flex-col lg:gap-6 lg:self-start">
              <SleepCard sleep={data.sleep} asOf={asOf} search={search} />
              <ScreenCard today={data.screen} days={data.screenDays} asOf={asOf} search={search} />
            </div>
            <WeekCard
              today={data.today}
              week={data.week}
              asOf={asOf}
              search={search}
              actions={actions}
              onPlan={() => schedule(null)}
              className="fov-centre md:col-span-2 lg:col-span-1"
            />
            <HabitsTodayBlock
              habits={data.habits}
              search={search}
              onChanged={refreshHabits}
              className="fov-right md:col-span-2 lg:col-span-1 lg:h-0 lg:min-h-full"
            />
          </FieldOfView>

          {/* Sessions waiting for an answer come right after the field, so the field sits
              straight under the hero. */}
          <ToConfirmBlock today={data.today} search={search} actions={actions} />
          {data.challenges !== null && (
            <ChallengeBlock challenges={homeChallenges(data.challenges)} search={search} />
          )}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6 lg:grid-cols-3">
            <QuestsCard quests={data.quests} search={search} className="md:col-span-2" />
            <NoteBlock
              journal={data.journal}
              asOf={asOf}
              search={search}
              onSaved={refreshJournal}
              className="md:col-span-2 lg:col-span-1"
            />
          </div>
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
