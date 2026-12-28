import { Check, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import '@/components/home/phoneHome.css'
import { PageError, PageLoading } from '@/components/PageState'
import { PhoneCard } from '@/components/phone/PhoneCard'
import { WeekStrip } from '@/components/phone/WeekStrip'
import { FocusShape } from '@/components/prism/Focus'
import type { SessionActions } from '@/components/quests/time/useSessionActions'
import { enterFocusFullscreen } from '@/components/shell/useFullscreen'
import { Button } from '@/components/ui/button'
import type {
  PinnedGoal,
  PinnedGoals,
  PrismView,
  ScheduledBlock,
  TodayQuests,
  WeekSoFar,
} from '@/lib/api'
import { homeChallenges } from '@/lib/challenges'
import { type FocusEntryState, timerLinkFor } from '@/lib/focus'
import { formatMinutes } from '@/lib/format'
import { quoteOfTheDay } from '@/lib/homeHero'
import { outlook } from '@/lib/pinnedQuests'
import { changeLine, scoreText } from '@/lib/prism'
import { formatBlockDay, formatTime, weekDays, weekStart } from '@/lib/timeBlocks'
import { cn, todayIso } from '@/lib/utils'
import type { HomeData } from '@/pages/HomePage'

import { ChallengeBlock } from './ChallengeBlock'
import { DayDial } from './DayDial'
import { GoalRing, useStepTick } from './GoalLine'
import { HabitsTodayBlock } from './HabitsTodayBlock'
import { HomeBackground } from './HomeBackground'
import { BlockEmpty } from './HomeBlock'
import { DayFigures } from './PhoneFigures'
import { Prioritise } from './PinnedQuests'
import { blockState, sessionsOn, useWeekPlan } from './WeekCard'

/**
 * Home on a phone: its own arrangement, about half as long as the desktop's cards in a column.
 * First what you do today (now and next, a session to answer, your habits), then your week, then
 * how things are going: sleep, screen time and energy, your quests, your balance.
 */
export function PhoneHome({
  data,
  error,
  asOf,
  search,
  actions,
  onPlan,
  onHabitsChanged,
  onQuestsChanged,
}: {
  data: Partial<HomeData> | null
  error: string | null
  asOf: string
  search: string
  actions: SessionActions
  onPlan: () => void
  onHabitsChanged: () => Promise<void>
  onQuestsChanged: () => Promise<void>
}) {
  const { pathname, search: here } = useLocation()
  const quote = quoteOfTheDay(todayIso())
  return (
    <div className="phone-page phone-home" aria-busy={data === null}>
      <HomeBackground />
      <h1 className="sr-only">Home</h1>
      {error !== null && <PageError message={error} />}
      <DayDial
        compact
        day={asOf}
        sessions={data?.today?.blocks ?? null}
        night={data?.sleep?.night ?? null}
        from={`${pathname}${here}`}
        className="rounded-[28px]"
      />
      {data === null ? (
        <PageLoading />
      ) : (
        <>
          {/* The orb's Sessions to answer leads here. */}
          <div id="home-this-week" className="contents">
            <Question waiting={data.today?.unconfirmed ?? []} actions={actions} />
          </div>
          <HabitsTodayBlock
            habits={data.habits ?? null}
            search={search}
            onChanged={onHabitsChanged}
          />
          {data.challenges != null && (
            <ChallengeBlock challenges={homeChallenges(data.challenges)} search={search} />
          )}
          <Week
            today={data.today ?? null}
            week={data.week ?? null}
            asOf={asOf}
            search={search}
            actions={actions}
            onPlan={onPlan}
          />
          <DayFigures data={data} asOf={asOf} search={search} />
          <Quests
            quests={data.quests ?? null}
            asOf={asOf}
            search={search}
            onChanged={onQuestsChanged}
          />
          <Balance prism={data.prism ?? null} search={search} />
        </>
      )}
      <figure className="phone-quote">
        <blockquote className="hero-quote">{quote.text}</blockquote>
        <figcaption className="hero-quote">
          {quote.author}, <cite className="not-italic">{quote.source}</cite>
        </figcaption>
      </figure>
    </div>
  )
}

/** The oldest session that is over and has no answer yet: did it happen? */
function Question({ waiting, actions }: { waiting: ScheduledBlock[]; actions: SessionActions }) {
  const [item] = [...waiting].sort((a, b) => a.block.start_at.localeCompare(b.block.start_at))
  if (item === undefined) return null
  const { block, task } = item
  const more = waiting.length - 1
  const answers = [
    { label: 'Yes', name: 'Yes, it happened', run: actions.onSessionDone },
    { label: 'No', name: 'No, it didn’t happen', run: actions.onMissed },
    { label: 'Plan again', name: 'Plan again', run: actions.onEdit },
  ]
  return (
    <PhoneCard className="phone-ask">
      <div>
        <p>
          {formatBlockDay(block.start_at)} at {formatTime(block.start_at)}. Did it happen?
        </p>
        <h2>{task.title}</h2>
      </div>
      <div>
        {answers.map(({ label, name, run }) => (
          <Button
            key={label}
            type="button"
            variant="secondary"
            className="h-11"
            disabled={actions.busy}
            aria-label={`${name}: ${task.title}`}
            onClick={() => run(item)}
          >
            {label}
          </Button>
        ))}
        {more > 0 && <span>{more} more</span>}
      </div>
    </PhoneCard>
  )
}

/** What a session's row says at its end: how long it is until it is answered. */
const STATE_WORDS = { done: 'Done', missed: 'Didn’t happen', ask: 'To answer' } as const

/** The week by how much each day holds. Press a day to see its sessions. */
function Week({
  today,
  week,
  asOf,
  search,
  actions,
  onPlan,
}: {
  today: TodayQuests | null
  week: WeekSoFar | null
  asOf: string
  search: string
  actions: SessionActions
  onPlan: () => void
}) {
  const monday = weekStart(asOf)
  const plan = useWeekPlan(monday, today)
  const [shown, setShown] = useState(asOf)
  useEffect(() => setShown(asOf), [asOf])
  // The day Home shows comes from its own read of today, so it is there even if the week fails.
  const sessions = sessionsOn(
    today !== null && shown === today.date ? today.blocks : (plan?.blocks ?? []),
    shown,
  )
  return (
    <PhoneCard
      title="This week"
      to={{ pathname: '/quests/plan', search }}
      aside={
        week !== null && week.sessions_total > 0 ? (
          <span className="phone-chip">
            {week.sessions_kept} of {week.sessions_total} kept
          </span>
        ) : undefined
      }
    >
      <WeekStrip
        days={weekDays(monday)}
        totals={plan?.days ?? []}
        today={asOf}
        shown={shown}
        onShow={setShown}
      />
      {sessions.length === 0 ? (
        <button type="button" className="phone-plan-next" onClick={onPlan}>
          Nothing planned. <span>Plan a session</span>
        </button>
      ) : (
        <ul className="phone-sessions [--tap:0px]">
          {sessions.map((item) => {
            const state = blockState(item)
            return (
              <li key={item.block.id}>
                <button type="button" onClick={() => actions.onEdit(item)}>
                  <time>{formatTime(item.block.start_at)}</time>
                  <span>{item.task.title}</span>
                  <small data-state={state}>
                    {state === 'planned' ? formatMinutes(item.block.minutes) : STATE_WORDS[state]}
                  </small>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </PhoneCard>
  )
}

/** Your pinned goals, a row each: how far, its name, and the next step to tick or start. */
function Quests({
  quests,
  asOf,
  search,
  onChanged,
}: {
  quests: PinnedGoals | null
  asOf: string
  search: string
  onChanged: () => Promise<void>
}) {
  const [sorting, setSorting] = useState(false)
  const pinned = quests?.pinned ?? []
  return (
    <PhoneCard
      title="Quests"
      to={{ pathname: '/quests', search }}
      aside={
        pinned.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-pressed={sorting}
            onClick={() => setSorting((on) => !on)}
          >
            {/* Both words keep their room, so the button never changes width. */}
            <span className="grid">
              <span className={cn('col-start-1 row-start-1', sorting && 'invisible')}>
                Prioritise
              </span>
              <span className={cn('col-start-1 row-start-1', !sorting && 'invisible')}>Ready</span>
            </span>
          </Button>
        )
      }
    >
      {quests === null ? (
        <BlockEmpty>Couldn’t load this right now.</BlockEmpty>
      ) : pinned.length === 0 ? (
        <div className="flex items-center justify-between gap-3">
          <BlockEmpty>No goals yet.</BlockEmpty>
          <Button asChild size="sm" variant="secondary">
            <Link to={{ pathname: '/quests', search }}>Add a goal</Link>
          </Button>
        </div>
      ) : sorting ? (
        <Prioritise quests={quests} onChanged={onChanged} />
      ) : (
        <ol aria-label="Pinned goals" className="phone-goals">
          {pinned.map((item) => (
            <Goal
              key={item.goal.id}
              pinned={item}
              asOf={asOf}
              search={search}
              onChanged={onChanged}
            />
          ))}
        </ol>
      )}
    </PhoneCard>
  )
}

function Goal({
  pinned,
  asOf,
  search,
  onChanged,
}: {
  pinned: PinnedGoal
  asOf: string
  search: string
  onChanged: () => Promise<void>
}) {
  const { pathname, search: here } = useLocation()
  const { busy, failed, tick } = useStepTick(onChanged)
  const { goal } = pinned
  const next = goal.next_action
  return (
    <li>
      <GoalRing progress={goal.progress} />
      <div>
        <h3>
          <Link to={{ pathname: '/quests', search, hash: `goal-${goal.id}` }}>{goal.title}</Link>
        </h3>
        {failed ? (
          <p role="alert" className="text-bad">
            Couldn’t mark that done. Try again.
          </p>
        ) : (
          <p>{next === null ? outlook(pinned, asOf).text : next.title}</p>
        )}
      </div>
      {next !== null && (
        <>
          <button
            type="button"
            disabled={busy}
            aria-label={`Done: ${next.title}`}
            className="phone-step"
            onClick={() => void tick(next.id)}
          >
            <Check className="size-4.5" aria-hidden />
          </button>
          <Link
            to={timerLinkFor(next.title)}
            state={{ from: pathname + here } satisfies FocusEntryState}
            onClick={enterFocusFullscreen}
            aria-label={`Start focus: ${next.title}`}
            className="phone-step"
            data-start
          >
            <Play className="size-4.5 fill-current" aria-hidden />
          </Link>
        </>
      )}
    </li>
  )
}

/** Your balance in one row: the figure small and without words, the index and how it moved. */
function Balance({ prism, search }: { prism: PrismView | null; search: string }) {
  if (prism === null) return null
  const lowest = prism.areas.find((area) => area.slug === prism.lowest)
  const change = changeLine(prism.change)
  const notes = [change, lowest && `${lowest.name} is your lowest`].filter(Boolean)
  return (
    <PhoneCard className="phone-balance">
      <Link to={{ pathname: '/prism/balance', search }}>
        <FocusShape
          order={prism.areas.map((area) => area.slug)}
          focus={prism.areas.map((area) => ({
            area: area.slug,
            name: area.name,
            focus: Math.min(5, (area.score ?? 0) / 20),
            share: 0,
            main: false,
          }))}
        />
        <span>
          <small>Balance{prism.season !== null && `, ${prism.season.name}`}</small>
          <strong>{scoreText(prism.index)}</strong>
          <small>{prism.index === null ? 'No scores yet' : notes.join('. ')}</small>
        </span>
      </Link>
    </PhoneCard>
  )
}
