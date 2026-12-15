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

/** The screen dashboard's daily bars for the Week view's weeks (Monday to Sunday), which also
 * hold the Day view's last seven days. Null when any week fails, so the bars never show a gap
 * that isn't there. */
async function loadScreenDays(asOf: string): Promise<ScreenDashboard['daily'] | null> {
  const weeks = await Promise.all(
    recentWeeks(asOf).map((monday) => getScreenDashboard('week', monday)),
  )
  return weeks.flatMap((week) => week.daily.filter((day) => day.date <= asOf))
}

export async function loadHome(asOf: string): Promise<HomeData> {
  const [today, habits, journal, week, quests, sleep, screen, screenDays, challenges] =
    await Promise.all([
      getTodayQuests(asOf).catch(() => null),
      loadHabitsToday(asOf).catch(() => null),
      getJournal(asOf).catch(() => null),
      getWeekSoFar(asOf).catch(() => null),
      getMainQuests().catch(() => null),
      getSleepView(asOf, sleepDaysToLoad(asOf)).catch(() => null),
      getScreenDashboard('day', asOf).catch(() => null),
      loadScreenDays(asOf).catch(() => null),
      getChallenges(asOf).catch(() => null),
    ])
  return { today, habits, journal, week, quests, sleep, screen, screenDays, challenges }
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
  const [data, setData] = useState<HomeData | null>(null)
  const [scheduling, setScheduling] = useState<{ task: DialogTask | null } | null>(null)
  const greeting = greetingForHour(new Date().getHours())

  const refresh = useCallback(async () => {
    setData(await loadHome(asOf))
  }, [asOf])

  useEffect(() => {
    let cancelled = false
    void loadHome(asOf).then((next) => {
      if (!cancelled) setData(next)
    })
    return () => {
      cancelled = true
    }
  }, [asOf])

  // A habit made from the Habits block's New habit button shows at once.
  useEffect(() => {
    const reload = () => void refresh()
    window.addEventListener(HABITS_CHANGED_EVENT, reload)
    return () => window.removeEventListener(HABITS_CHANGED_EVENT, reload)
  }, [refresh])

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
              onChanged={refresh}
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
              onSaved={refresh}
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
