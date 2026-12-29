import { CalendarPlus, ChevronLeft, ChevronRight, SlidersHorizontal, X } from 'lucide-react'
import { type ComponentProps, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Glass } from '@/components/glass/Glass'
import { Segmented } from '@/components/glass/Segmented'
import { PageError, PageHeader } from '@/components/PageState'
import { PhoneSheet } from '@/components/phone/PhoneCard'
import { TaskDrawerProvider, useOpenTask } from '@/components/quests/TaskDrawer'
import { CalendarPicker, CalendarsDialog } from '@/components/quests/time/CalendarPicker'
import { BackToToday, PlanBar, PlanTasks, PlanWeek } from '@/components/quests/time/PhonePlan'
import {
  type Answer,
  type CalendarLook,
  DayLine,
  HOUR_PX,
  PlanGrid,
} from '@/components/quests/time/PlanGrid'
import { type FreeTime, PlanShelf } from '@/components/quests/time/PlanShelf'
import { TimeBlockDialog } from '@/components/quests/time/TimeBlockDialog'
import {
  type DragStart,
  type DropTarget,
  usePlanPointer,
} from '@/components/quests/time/usePlanPointer'
import { useHeaderAdd } from '@/components/shell/useHeaderAdd'
import { Button } from '@/components/ui/button'
import { Leaving } from '@/components/ui/leaving'
import {
  ApiError,
  type CalendarEvent,
  type CalendarSource,
  type Calendars,
  completeTimeBlock,
  connectGoogle,
  createTimeBlock,
  deleteTimeBlock,
  disconnectGoogle,
  getCalendarEvents,
  getCalendars,
  listTimeBlocks,
  missTimeBlock,
  type Plan,
  type QuestTask,
  reopenTimeBlock,
  rescheduleTimeBlock,
  type ScheduledBlock,
  setCalendarVisible,
  setSendingSessions,
  syncCalendars,
  type TimeBlock,
  updateQuestTask,
  updateTimeBlock,
} from '@/lib/api'
import { useShell } from '@/lib/asOf'
import { shortDay } from '@/lib/dates'
import { readStored, writeStored } from '@/lib/devicePreference'
import { formatMinutes } from '@/lib/format'
import { nextFree, type PlanHours, readHours, saveHours, searchRange } from '@/lib/freeTime'
import { loadPlanPage, viewKey } from '@/lib/pageViews'
import { moveWindow, placeWindow, sessionMinutes, timeOf } from '@/lib/planDrag'
import { INBOX_CHANGED_EVENT } from '@/lib/quests'
import {
  addDays,
  clockMinutes,
  formatBlockDay,
  formatTime,
  utcToLocal,
  weekDays,
  weekLabel,
  weekRangeUtc,
  weekStart,
} from '@/lib/timeBlocks'
import { usePhone } from '@/lib/useMediaQuery'
import { useNewest } from '@/lib/useNewest'
import { useNow } from '@/lib/useNow'
import { useReturn } from '@/lib/useReturn'
import { todayIso } from '@/lib/utils'
import { useRememberedView } from '@/lib/viewCache'

type DialogState =
  | { kind: 'new'; date: string; start: string; end?: string }
  | { kind: 'new-any' }
  | { kind: 'edit'; item: ScheduledBlock }
  | { kind: 'task'; task: QuestTask }

type NoticeAction = { label: string; run: () => Promise<unknown> }
type Notice = { text: string; actions?: NoticeAction[]; tone?: 'warn' }
type PlanSpan = 'day' | 'week'

const SESSIONS_KEY = 'atlas.plan.showSessions'
const SPAN_KEY = 'atlas.plan.span'
const NOTICE_MS = 8000
const SENDING_POLL_MS = 3000
/** The id of a session drawn before the API has answered. */
const PENDING_ID = -1

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

/**
 * Planning: the tasks waiting for a time beside the calendar they go into. The days follow the
 * shell's `?on=` date, so they live in the URL: its week, or that day alone (the default on a
 * phone, which has its own arrangement: the day first, the tasks in a bar under it). Changes are
 * drawn at once and then read back from the API, which stays the source.
 */
export function PlanPage() {
  const { asOf } = useShell()
  const [params, setParams] = useSearchParams()
  const now = useNow()
  const today = todayIso(now)
  const monday = weekStart(asOf)
  const phone = usePhone()
  const [chosenSpan, setChosenSpan] = useState(() => readStored(SPAN_KEY) as PlanSpan | null)
  const span: PlanSpan = chosenSpan ?? (phone ? 'day' : 'week')
  const days = useMemo(() => (span === 'day' ? [asOf] : weekDays(monday)), [span, asOf, monday])
  const showsToday = span === 'day' ? asOf === today : monday === weekStart(today)

  const [plan, setPlan] = useRememberedView<Plan>(viewKey.plan(monday))
  const [ahead, setAhead] = useState<TimeBlock[]>([])
  const [error, setError] = useState<string | null>(null)
  const [showCancelled, setShowCancelled] = useState(false)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [armed, setArmed] = useState<QuestTask | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [showSessions, setShowSessions] = useState(() => readStored(SESSIONS_KEY) !== 'false')
  const [hours, setHours] = useState<PlanHours>(readHours)
  const [calendars, setCalendars] = useState<Calendars | null>(null)
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [eventsAhead, setEventsAhead] = useState<CalendarEvent[]>([])
  const [calendarError, setCalendarError] = useState<string | null>(null)
  // The phone's windows: the tasks that wait, and what the page shows.
  const [sheet, setSheet] = useState<'tasks' | 'options' | null>(null)
  const [manageOpen, setManageOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const range = useMemo(() => weekRangeUtc(monday), [monday])
  const search = useMemo(() => searchRange(today), [today])

  const beginPlan = useNewest()
  const load = useCallback(async () => {
    const newest = beginPlan()
    listTimeBlocks(search.start, search.end)
      .then((rows) => newest() && setAhead(rows))
      .catch(() => {
        // Free times then go by the week shown alone.
      })
    try {
      const fresh = await loadPlanPage(monday)
      if (!newest()) return
      setPlan(fresh)
      setError(null)
    } catch (err) {
      if (newest()) setError(errorText(err, 'Couldn’t load your plan.'))
    }
  }, [monday, search, setPlan, beginPlan])

  useEffect(() => {
    void load()
  }, [load])

  const beginEvents = useNewest()
  const loadEvents = useCallback(async () => {
    const newest = beginEvents()
    try {
      const [week, soon] = await Promise.all([
        getCalendarEvents(range.start, range.end),
        getCalendarEvents(search.start, search.end),
      ])
      if (!newest()) return
      setEvents(week.events)
      setEventsAhead(soon.events)
      setCalendarError(week.errors[0]?.message ?? null)
    } catch (err) {
      if (newest()) setCalendarError(errorText(err, 'Couldn’t read Google Calendar.'))
    }
  }, [range, search, beginEvents])

  useEffect(() => {
    getCalendars()
      .then(setCalendars)
      .catch(() => setCalendars(null))
  }, [])

  const account = calendars?.account ?? null
  useEffect(() => {
    if (account !== null) void loadEvents()
    else {
      setEvents([])
      setEventsAhead([])
    }
  }, [account, loadEvents])

  // While the dialog is open, follow how far sending sessions has got.
  useEffect(() => {
    if (!manageOpen || account === null) return
    const read = () =>
      getCalendars()
        .then(({ sessions }) =>
          setCalendars((current) => (current === null ? current : { ...current, sessions })),
        )
        .catch(() => {
          // The last known state stays.
        })
    void read()
    const timer = window.setInterval(read, SENDING_POLL_MS)
    return () => window.clearInterval(timer)
  }, [manageOpen, account])

  // Something may have changed elsewhere: another tab or device, a voice capture, a new task.
  const refresh = useCallback(() => {
    void load()
    if (account !== null) void loadEvents()
  }, [load, loadEvents, account])
  useReturn(refresh)
  useEffect(() => {
    window.addEventListener(INBOX_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(INBOX_CHANGED_EVENT, refresh)
  }, [refresh])

  // Coming back from Google's sign-in page.
  useEffect(() => {
    const outcome = params.get('calendar')
    if (outcome === null) return
    setNotice(
      outcome === 'connected'
        ? { text: 'Google Calendar connected.' }
        : {
            text: `Google Calendar didn’t connect: ${params.get('reason') ?? 'unknown error'}`,
            tone: 'warn',
          },
    )
    const next = new URLSearchParams(params)
    next.delete('calendar')
    next.delete('reason')
    setParams(next, { replace: true })
  }, [params, setParams])

  useEffect(() => {
    if (notice === null) return
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (armed === null) return
    const cancel = (event: KeyboardEvent) => event.key === 'Escape' && setArmed(null)
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [armed])

  // A phone has no "Plan a session" button of its own: the header's Add has it.
  useHeaderAdd(
    phone
      ? [{ label: 'Session', icon: CalendarPlus, onSelect: () => setDialog({ kind: 'new-any' }) }]
      : [],
  )

  function goTo(date: string | null) {
    const next = new URLSearchParams(params)
    if (date === null || date === today) next.delete('on')
    else next.set('on', date)
    setParams(next)
  }

  /** Show where a session went when it is outside the days shown. */
  function reveal(date: string) {
    if (!days.includes(date)) goTo(date)
  }

  function findTask(taskId: number): QuestTask | undefined {
    if (plan === null) return undefined
    return (
      plan.unscheduled.find((task) => task.id === taskId) ??
      plan.not_scheduled.find((task) => task.id === taskId) ??
      plan.to_reschedule.find((item) => item.task.id === taskId)?.task
    )
  }

  /** Draw a change before the API answers; `load` replaces it with the real thing. */
  function draft(change: (current: Plan) => Plan) {
    setPlan((current) => (current === null ? current : change(current)))
  }

  async function save(action: () => Promise<Notice | null>, failed: string) {
    try {
      setNotice(await action())
    } catch (err) {
      setNotice({ text: errorText(err, failed), tone: 'warn' })
    }
    await load()
  }

  /** The note after placing a session: where it went, and what is worth knowing about it. */
  function placedNotice(
    verb: string,
    task: QuestTask,
    block: Pick<TimeBlock, 'id' | 'start_at' | 'end_at'>,
    undo: () => Promise<unknown>,
  ): Notice {
    const when = `${formatBlockDay(block.start_at)} ${formatTime(block.start_at)}`
    const actions: NoticeAction[] = [{ label: 'Undo', run: undo }]
    if (new Date(block.end_at) <= new Date()) {
      actions.unshift({ label: 'It happened', run: () => completeTimeBlock(block.id) })
      return { text: `${verb} “${task.title}” in the past · ${when}`, actions }
    }
    const late = task.due_on !== null && utcToLocal(block.start_at).date > task.due_on
    return {
      text: `${verb} “${task.title}” · ${when}${late ? `, after its due date (${shortDay(task.due_on ?? '')})` : ''}`,
      actions,
    }
  }

  async function place(task: QuestTask, at: FreeTime) {
    setArmed(null)
    const slot = placeWindow(at.date, at.minutes, sessionMinutes(task))
    const body = { start_at: slot.start_at, end_at: slot.end_at }
    const past = plan?.to_reschedule.find((item) => item.task.id === task.id)
    const old = past?.reason === 'unconfirmed' ? past.block : null
    draft((current) => ({
      ...current,
      blocks: [...current.blocks, { task, block: pendingBlock(task.id, body) }],
      unscheduled: current.unscheduled.filter((other) => other.id !== task.id),
      not_scheduled: current.not_scheduled.filter((other) => other.id !== task.id),
      to_reschedule: current.to_reschedule.filter((item) => item.task.id !== task.id),
    }))
    reveal(at.date)
    await save(async () => {
      // A session never confirmed is recorded as didn't happen when its task gets a new time.
      if (old !== null) {
        const block = await rescheduleTimeBlock(old.id, body)
        return placedNotice('Planned', task, block, async () => {
          await deleteTimeBlock(block.id)
          await reopenTimeBlock(old.id)
        })
      }
      const block = await createTimeBlock({ task_id: task.id, ...body })
      return placedNotice('Planned', task, block, () => deleteTimeBlock(block.id))
    }, 'Couldn’t plan that session.')
  }

  async function change(item: ScheduledBlock, body: { start_at: string; end_at: string }) {
    const { block, task } = item
    const before = { start_at: block.start_at, end_at: block.end_at }
    if (body.start_at === before.start_at && body.end_at === before.end_at) return
    draft((current) => ({
      ...current,
      blocks: current.blocks.map((entry) =>
        entry.block.id === block.id
          ? { ...entry, block: { ...entry.block, ...body, unconfirmed: false, overlaps: false } }
          : entry,
      ),
    }))
    await save(async () => {
      // Moving a session that is over to a time ahead plans it again; what was missed stays
      // on record. Anything else is a plain move.
      if (block.unconfirmed && new Date(body.start_at) > new Date()) {
        const fresh = await rescheduleTimeBlock(block.id, body)
        return placedNotice('Planned again:', task, fresh, async () => {
          await deleteTimeBlock(fresh.id)
          await reopenTimeBlock(block.id)
        })
      }
      await updateTimeBlock(block.id, body)
      const undo = () => updateTimeBlock(block.id, before)
      if (body.start_at === before.start_at)
        return {
          text: `“${task.title}” now ends at ${formatTime(body.end_at)}`,
          actions: [{ label: 'Undo', run: undo }],
        }
      return placedNotice('Moved', task, { id: block.id, ...body }, undo)
    }, 'Couldn’t move that session.')
  }

  async function answer(item: ScheduledBlock, how: Answer) {
    const { block, task } = item
    draft((current) => ({
      ...current,
      blocks: current.blocks.map((entry) =>
        entry.block.id === block.id
          ? {
              ...entry,
              block: {
                ...entry.block,
                unconfirmed: false,
                status: how === 'done' ? 'completed' : 'missed',
              },
            }
          : entry,
      ),
      unconfirmed: current.unconfirmed.filter((entry) => entry.block.id !== block.id),
      to_reschedule: current.to_reschedule.filter((entry) => entry.block?.id !== block.id),
    }))
    await save(async () => {
      if (how === 'missed') {
        await missTimeBlock(block.id)
        return {
          text: `“${task.title}” didn’t happen. It waits for a new time.`,
          actions: [{ label: 'Undo', run: () => reopenTimeBlock(block.id) }],
        }
      }
      await completeTimeBlock(block.id)
      const undo = async () => {
        await reopenTimeBlock(block.id)
        // Marking a session done starts its task; undoing puts that back too.
        if (task.status === 'todo') await updateQuestTask(task.id, { status: 'todo' })
      }
      const actions: NoticeAction[] = [{ label: 'Undo', run: undo }]
      if (task.status !== 'completed')
        actions.unshift({
          label: 'Task finished too',
          run: () => updateQuestTask(task.id, { status: 'completed' }),
        })
      return { text: `Session done: “${task.title}”.`, actions }
    }, 'Couldn’t save that.')
  }

  function dropped(drag: DragStart, target: DropTarget) {
    if (drag.mode === 'create') {
      setDialog({
        kind: 'new',
        date: target.date,
        start: timeOf(target.start),
        end: timeOf(target.start + target.minutes),
      })
      return
    }
    const { item } = drag
    if (item === null) return
    if (item.kind === 'task') {
      const task = findTask(item.taskId)
      if (task !== undefined) void place(task, { date: target.date, minutes: target.start })
      return
    }
    const entry = plan?.blocks.find((other) => other.block.id === item.blockId)
    if (entry === undefined) return
    if (drag.mode === 'resize') {
      const end = placeWindow(target.date, target.start, target.minutes).end_at
      void change(entry, { start_at: entry.block.start_at, end_at: end })
    } else void change(entry, moveWindow(entry.block, target.date, target.start))
  }

  const { drag, begin } = usePlanPointer({ hourPx: HOUR_PX, onDrop: dropped, onPickDay: goTo })

  function nudge(item: ScheduledBlock, dayStep: number, minuteStep: number) {
    const local = utcToLocal(item.block.start_at)
    const minutes = Math.max(0, clockMinutes(item.block.start_at) + minuteStep)
    const date = addDays(local.date, dayStep)
    void change(item, moveWindow(item.block, date, minutes))
    reveal(date)
  }

  function slot(date: string, start: string) {
    if (armed === null) {
      setDialog({ kind: 'new', date, start })
      return
    }
    const [hour, mins] = start.split(':').map(Number)
    void place(armed, { date, minutes: hour * 60 + mins })
  }

  async function act(action: NoticeAction) {
    setNotice(null)
    try {
      await action.run()
    } catch (err) {
      setNotice({ text: errorText(err, 'Couldn’t do that.'), tone: 'warn' })
    }
    await load()
  }

  async function toggleCalendar(calendar: CalendarSource) {
    const show = (visible: boolean) =>
      setCalendars((current) =>
        current === null
          ? current
          : {
              ...current,
              calendars: current.calendars.map((row) =>
                row.id === calendar.id ? { ...row, visible } : row,
              ),
            },
      )
    show(!calendar.visible)
    try {
      await setCalendarVisible(calendar.id, !calendar.visible)
    } catch (err) {
      show(calendar.visible)
      setCalendarError(errorText(err, 'Couldn’t save that.'))
    }
  }

  /** Google's consent page, which comes back here. */
  async function signIn(sendSessions: boolean) {
    const { url } = await connectGoogle(window.location.pathname, sendSessions)
    window.location.assign(url)
  }

  async function withBusy(action: () => Promise<void>) {
    setBusy(true)
    setCalendarError(null)
    try {
      await action()
    } catch (err) {
      setCalendarError(errorText(err, 'Google Calendar didn’t answer.'))
    } finally {
      setBusy(false)
    }
  }

  const looks = useMemo(() => {
    const map = new Map<number, CalendarLook>()
    for (const calendar of calendars?.calendars ?? [])
      map.set(calendar.id, { name: calendar.name, color: calendar.color })
    return map
  }, [calendars])
  const shownCalendars = useMemo(
    () => new Set((calendars?.calendars ?? []).filter((row) => row.visible).map((row) => row.id)),
    [calendars],
  )
  const shownEvents = useMemo(
    () => events.filter((event) => shownCalendars.has(event.calendar_id)),
    [events, shownCalendars],
  )
  const blocks = plan?.blocks ?? []
  const heldBlock = drag?.item?.kind === 'block' ? drag.item.blockId : null

  // What takes up time in the days shown, and in the next two weeks.
  const busyShown = [
    ...blocks
      .map((item) => item.block)
      .filter((block) => holdsTime(block) && block.id !== heldBlock),
    ...shownEvents.filter((event) => !event.all_day),
  ]
  const busyAhead = useMemo(
    () => [
      ...ahead.filter(holdsTime),
      ...eventsAhead.filter((event) => !event.all_day && shownCalendars.has(event.calendar_id)),
    ],
    [ahead, eventsAhead, shownCalendars],
  )
  const freeFor = useMemo(() => {
    const found = new Map<number, FreeTime | null>()
    return (minutes: number) => {
      if (!found.has(minutes)) found.set(minutes, nextFree(minutes, busyAhead, hours, now))
      return found.get(minutes) ?? null
    }
  }, [busyAhead, hours, now])

  const fit = armed !== null ? sessionMinutes(armed) : drag?.mode === 'move' ? drag.minutes : null
  const shownTotals = (plan?.days ?? []).filter((day) => days.includes(day.date))
  // Sending that turned itself off is said on the page; one that is only waiting is not.
  const sending = calendars?.sessions
  const stopped = sending !== undefined && !sending.enabled ? sending.error : null
  const planned = shownTotals.reduce((sum, day) => sum + day.planned_minutes, 0)
  const done = shownTotals.reduce((sum, day) => sum + day.done_minutes, 0)

  const grid = (shown: Plan) => (
    <PlanGrid
      days={days}
      blocks={showSessions ? blocks : []}
      events={shownEvents}
      calendars={looks}
      due={shown.due}
      totals={shown.days}
      now={now}
      today={today}
      hours={hours}
      showCancelled={showCancelled}
      drag={drag}
      fit={fit}
      busy={busyShown}
      onSlot={slot}
      onBlock={(item) => setDialog({ kind: 'edit', item })}
      onBegin={begin}
      onAnswer={(item, how) => void answer(item, how)}
      onNudge={nudge}
      onDue={(task) => setDialog({ kind: 'task', task })}
      tool={
        phone ? (
          <button
            type="button"
            aria-label="View and calendars"
            aria-haspopup="dialog"
            onClick={() => setSheet('options')}
            className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
          >
            <SlidersHorizontal className="size-4" aria-hidden />
          </button>
        ) : undefined
      }
    />
  )
  const problems = (
    <>
      {error !== null && <PageError message={error} />}
      {calendarError !== null && !manageOpen && (
        <p role="status" className="rounded-xl bg-warn/10 px-3 py-2 text-sm text-ink">
          {calendarError}
        </p>
      )}

      {stopped !== null && !manageOpen && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl bg-warn/10 px-3 py-2 text-sm text-ink"
        >
          <span className="min-w-0 flex-1">{stopped}</span>
          <CloseButton
            label="Dismiss"
            onClick={() => void withBusy(async () => setCalendars(await setSendingSessions(false)))}
          />
        </div>
      )}
    </>
  )
  const picker = (
    <CalendarPicker
      calendars={calendars}
      showSessions={showSessions}
      onToggleSessions={() => {
        writeStored(SESSIONS_KEY, String(!showSessions))
        setShowSessions(!showSessions)
      }}
      onToggle={(calendar) => void toggleCalendar(calendar)}
      onManage={() => {
        setSheet(null)
        setManageOpen(true)
      }}
    />
  )
  const spans = (
    <Segmented
      label="Days shown"
      size="md"
      value={span}
      onChange={(next) => {
        setChosenSpan(next)
        writeStored(SPAN_KEY, next)
      }}
      options={[
        { id: 'day', label: 'Day' },
        { id: 'week', label: 'Week' },
      ]}
    />
  )
  const loading = error === null && (
    <div
      className="glass glass-panel h-[60svh] animate-pulse rounded-card max-md:h-auto max-md:flex-1 lg:h-auto lg:flex-1"
      role="status"
    >
      <span className="sr-only">Loading</span>
    </div>
  )
  const held = drag !== null && drag.mode === 'move' && drag.target === null && (
    <div
      aria-hidden
      className="plan-preview pointer-events-none fixed top-0 left-0 z-[60] max-w-56 rounded-xl px-3 py-2 text-xs font-medium text-ink"
      style={
        {
          '--tone': drag.colour,
          transform: `translate(${drag.x + 10}px, ${drag.y + 10}px)`,
        } as React.CSSProperties
      }
    >
      <span className="line-clamp-2">{drag.label}</span>
      <span className="text-muted tabular-nums">{formatMinutes(drag.minutes)}</span>
    </div>
  )
  const note = notice !== null && (
    <Floating>
      <span className={notice.tone === 'warn' ? 'min-w-0 text-warn' : 'min-w-0'}>
        {notice.text}
      </span>
      {notice.actions?.map((action) => (
        <Button
          key={action.label}
          size="sm"
          variant="ghost"
          className="shrink-0 whitespace-nowrap"
          onClick={() => void act(action)}
        >
          {action.label}
        </Button>
      ))}
      <CloseButton label="Dismiss" onClick={() => setNotice(null)} />
    </Floating>
  )
  const windows = (
    <>
      <SessionDialog
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        block={dialog?.kind === 'edit' ? dialog.item.block : null}
        task={
          dialog?.kind === 'edit' ? dialog.item.task : dialog?.kind === 'task' ? dialog.task : null
        }
        initial={dialog?.kind === 'new' ? dialog : null}
        onSaved={async () => {
          setArmed(null)
          await load()
        }}
      />

      <CalendarsDialog
        open={manageOpen}
        onOpenChange={setManageOpen}
        calendars={calendars}
        busy={busy}
        error={manageOpen ? calendarError : null}
        hours={hours}
        onHours={(next) => {
          setHours(next)
          saveHours(next)
        }}
        showCancelled={showCancelled}
        onShowCancelled={setShowCancelled}
        onConnect={(sendSessions) => void withBusy(() => signIn(sendSessions))}
        onSend={(enabled) =>
          void withBusy(async () => {
            if (enabled && !calendars?.sessions.allowed) await signIn(true)
            else setCalendars(await setSendingSessions(enabled))
          })
        }
        onSync={() =>
          void withBusy(async () => {
            setCalendars(await syncCalendars())
            await loadEvents()
          })
        }
        onDisconnect={() =>
          void withBusy(async () => {
            await disconnectGoogle()
            setCalendars(await getCalendars())
          })
        }
        onToggle={(calendar) => void toggleCalendar(calendar)}
      />
    </>
  )

  if (phone)
    return (
      <TaskDrawerProvider onChanged={() => void load()}>
        <div className="phone-plan">
          <PageHeader title="Plan" />
          <PlanWeek monday={monday} plan={plan} today={today} shown={asOf} onShow={goTo} />
          {problems}
          {plan === null ? loading : grid(plan)}
          <PlanBar
            plan={plan}
            armed={armed}
            onOpen={() => setSheet('tasks')}
            onChoose={(task) => setDialog({ kind: 'task', task })}
            onCancel={() => setArmed(null)}
          />
          {held}
          {armed === null && note}
          <Leaving>
            {sheet === 'tasks' && plan !== null && (
              <PlanTasks
                plan={plan}
                today={today}
                freeFor={freeFor}
                onArm={setArmed}
                onPlace={(task, at) => void place(task, at)}
                onAnswer={(item, how) => void answer(item, how)}
                onClose={() => setSheet(null)}
              />
            )}
          </Leaving>
          <Leaving>
            {sheet === 'options' && (
              <PhoneSheet title="View and calendars" onClose={() => setSheet(null)}>
                {spans}
                {picker}
                <BackToToday
                  disabled={showsToday}
                  onClick={() => {
                    goTo(null)
                    setSheet(null)
                  }}
                />
              </PhoneSheet>
            )}
          </Leaving>
          {windows}
        </div>
      </TaskDrawerProvider>
    )

  return (
    <TaskDrawerProvider onChanged={() => void load()}>
      <div className="flex flex-col gap-3 lg:h-[calc(100svh-7.75rem)] lg:min-h-[34rem]">
        <PageHeader title="Plan" />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Glass
            as="nav"
            radius={999}
            aria-label={span === 'day' ? 'Day' : 'Week'}
            className="flex items-center gap-0.5 rounded-full p-1"
          >
            <StepButton
              label={span === 'day' ? 'Previous day' : 'Previous week'}
              onClick={() => goTo(addDays(asOf, span === 'day' ? -1 : -7))}
            >
              <ChevronLeft className="size-4" aria-hidden />
            </StepButton>
            <span
              className={`${span === 'day' ? 'min-w-20' : 'min-w-32'} text-center text-sm font-medium text-ink tabular-nums`}
            >
              {span === 'day' ? shortDay(asOf) : weekLabel(monday)}
            </span>
            <StepButton
              label={span === 'day' ? 'Next day' : 'Next week'}
              onClick={() => goTo(addDays(asOf, span === 'day' ? 1 : 7))}
            >
              <ChevronRight className="size-4" aria-hidden />
            </StepButton>
            <button
              type="button"
              disabled={showsToday}
              onClick={() => goTo(null)}
              className="min-h-8 rounded-full px-2.5 text-sm font-medium text-ink transition-colors hover:bg-[var(--glass-fill-hover)] disabled:text-muted disabled:opacity-60 disabled:hover:bg-transparent"
            >
              Today
            </button>
          </Glass>
          {spans}
          <p className="text-xs text-muted tabular-nums max-sm:hidden" data-testid="plan-total">
            {planned > 0 && (
              <>
                <span className="text-ink">{formatMinutes(planned)}</span> planned
                {done > 0 && (
                  <>
                    {' · '}
                    <span className="text-ink">{formatMinutes(done)}</span> done
                  </>
                )}
              </>
            )}
          </p>
          <div className="ml-auto flex min-w-0 items-center gap-2 max-md:ml-0 max-md:w-full max-md:justify-between">
            {picker}
            <Button className="shrink-0" onClick={() => setDialog({ kind: 'new-any' })}>
              <CalendarPlus className="size-4" aria-hidden />
              <span className="max-sm:sr-only">Plan a session</span>
            </Button>
          </div>
        </div>

        {problems}

        {plan === null ? (
          loading
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 lg:grid lg:grid-cols-[17.5rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
            <PlanShelf
              nextUp={plan.not_scheduled}
              unscheduled={plan.unscheduled}
              toReschedule={plan.to_reschedule}
              unconfirmed={plan.unconfirmed}
              armed={armed?.id ?? null}
              today={today}
              onArm={setArmed}
              onBegin={begin}
              freeFor={freeFor}
              onPlace={(task, at) => void place(task, at)}
              onAnswer={(item, how) => void answer(item, how)}
            />
            <div className="flex min-h-0 min-w-0 flex-col gap-3 max-lg:h-[70svh]">
              {span === 'day' && (
                <DayStrip monday={monday} chosen={asOf} today={today} plan={plan} onPick={goTo} />
              )}
              {grid(plan)}
            </div>
          </div>
        )}

        {held}

        {armed !== null ? (
          <Floating>
            <span className="min-w-0">
              Tap a time for <b className="font-medium">{armed.title}</b>
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="shrink-0 whitespace-nowrap"
              onClick={() => setDialog({ kind: 'task', task: armed })}
            >
              Choose a time…
            </Button>
            <CloseButton label="Cancel" onClick={() => setArmed(null)} />
          </Floating>
        ) : (
          note
        )}

        {windows}
      </div>
    </TaskDrawerProvider>
  )
}

function holdsTime(block: Pick<TimeBlock, 'status'>): boolean {
  return block.status === 'scheduled' || block.status === 'completed'
}

function pendingBlock(taskId: number, body: { start_at: string; end_at: string }): TimeBlock {
  return {
    id: PENDING_ID,
    task_id: taskId,
    ...body,
    status: 'scheduled',
    provider: 'internal',
    external_event_id: null,
    created_at: body.start_at,
    updated_at: body.start_at,
    minutes: 0,
    unconfirmed: false,
    overlaps: false,
  }
}

/** The time-block dialog with "Open task", which needs the page's task drawer around it. */
function SessionDialog(props: ComponentProps<typeof TimeBlockDialog>) {
  return <TimeBlockDialog {...props} onOpenTask={useOpenTask()} />
}

/** The week above a single day: each day's date and its sessions as a line. Pick a day, or rest a
 * dragged task on one to open it. */
function DayStrip({
  monday,
  chosen,
  today,
  plan,
  onPick,
}: {
  monday: string
  chosen: string
  today: string
  plan: Plan
  onPick: (date: string) => void
}) {
  return (
    <Glass
      as="nav"
      variant="panel"
      radius={24}
      aria-label="Days of the week"
      className="grid shrink-0 grid-cols-7 gap-1 rounded-3xl p-1.5"
    >
      {weekDays(monday).map((date) => (
        <button
          key={date}
          type="button"
          data-pick-day={date}
          aria-pressed={date === chosen}
          aria-label={shortDay(date)}
          onClick={() => onPick(date)}
          className={`relative flex flex-col gap-1.5 rounded-[18px] px-1.5 pt-1.5 pb-2 text-center transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none ${
            date === chosen
              ? 'glass-pill text-[var(--pill-ink)]'
              : 'text-ink hover:bg-[var(--glass-fill-hover)]'
          }`}
        >
          <span className="text-2xs text-muted">{shortDay(date).slice(0, 3)}</span>
          <span
            className={`font-display text-base leading-none font-semibold tabular-nums ${date === today ? 'text-accent' : ''}`}
          >
            {Number(date.slice(-2))}
          </span>
          <DayLine
            date={date}
            blocks={plan.blocks}
            total={plan.days.find((day) => day.date === date)}
          />
        </button>
      ))}
    </Glass>
  )
}

function StepButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="inline-flex size-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-[var(--glass-fill-hover)] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
    >
      {children}
    </button>
  )
}

/** A note over the page: it never pushes the calendar. */
function Floating({ children }: { children: React.ReactNode }) {
  return (
    <Glass
      variant="panel"
      radius={24}
      role="status"
      className="plan-note fixed bottom-24 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-3xl py-2 pr-2 pl-4 text-sm text-ink"
    >
      {children}
    </Glass>
  )
}

function CloseButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full inline-flex size-8 shrink-0 items-center justify-center text-muted hover:text-ink"
      aria-label={label}
    >
      <X className="size-4" aria-hidden />
    </button>
  )
}
