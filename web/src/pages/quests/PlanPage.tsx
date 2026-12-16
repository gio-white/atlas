import { CalendarPlus, ChevronLeft, ChevronRight, Layers, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { PageError, PageHeader } from '@/components/PageState'
import { CalendarPicker, CalendarsDialog } from '@/components/quests/time/CalendarPicker'
import { type CalendarLook, type DragPreview, PlanGrid } from '@/components/quests/time/PlanGrid'
import { PlanTray } from '@/components/quests/time/PlanTray'
import { TimeBlockDialog } from '@/components/quests/time/TimeBlockDialog'
import { Button } from '@/components/ui/button'
import {
  ApiError,
  type CalendarEvent,
  type CalendarSource,
  type Calendars,
  connectGoogle,
  createTimeBlock,
  deleteTimeBlock,
  disconnectGoogle,
  getCalendarEvents,
  getCalendars,
  missTimeBlock,
  type Plan,
  type QuestTask,
  type RescheduleItem,
  type ScheduledBlock,
  setCalendarVisible,
  syncCalendars,
  updateTimeBlock,
} from '@/lib/api'
import { useShell } from '@/lib/asOf'
import { loadPlanPage, viewKey } from '@/lib/pageViews'
import {
  type DragItem,
  moveWindow,
  placeWindow,
  sessionMinutes,
  tomorrowMorning,
} from '@/lib/planDrag'
import {
  addDays,
  formatBlockDay,
  formatTime,
  weekLabel,
  weekRangeUtc,
  weekStart,
} from '@/lib/timeBlocks'
import { todayIso } from '@/lib/utils'
import { useRememberedView } from '@/lib/viewCache'

type DialogState =
  | { kind: 'new'; date: string; start: string }
  | { kind: 'new-any' }
  | { kind: 'edit'; item: ScheduledBlock }
  | { kind: 'task'; task: QuestTask }

type Notice = { text: string; undo?: () => Promise<unknown>; tone?: 'warn' }

const SESSIONS_KEY = 'atlas.plan.showSessions'

function readShowSessions(): boolean {
  try {
    return window.localStorage.getItem(SESSIONS_KEY) !== 'false'
  } catch {
    return true
  }
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

/**
 * Week view of sessions, with Google Calendar beside them. The week follows the shell's `?on=`
 * date, so it lives in the URL. Tasks wait in the tray above the grid until they are dragged
 * (or tapped, then placed) onto a day.
 */
export function PlanPage() {
  const { asOf } = useShell()
  const [params, setParams] = useSearchParams()
  const monday = weekStart(asOf)
  const today = todayIso()
  const thisWeek = monday === weekStart(today)
  const [plan, setPlan] = useRememberedView<Plan>(viewKey.plan(monday))
  const [error, setError] = useState<string | null>(null)
  const [showCancelled, setShowCancelled] = useState(false)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [armed, setArmed] = useState<QuestTask | null>(null)
  const [preview, setPreview] = useState<DragPreview | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [showSessions, setShowSessions] = useState(readShowSessions)
  const [calendars, setCalendars] = useState<Calendars | null>(null)
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const [manageOpen, setManageOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const range = useMemo(() => weekRangeUtc(monday), [monday])

  const load = useCallback(async () => {
    try {
      setPlan(await loadPlanPage(monday))
      setError(null)
    } catch (err) {
      setError(errorText(err, 'Couldn’t load your plan.'))
    }
  }, [monday, setPlan])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    getCalendars()
      .then(setCalendars)
      .catch(() => setCalendars(null))
  }, [])

  const account = calendars?.account ?? null
  useEffect(() => {
    if (account === null) {
      setEvents([])
      return
    }
    let live = true
    getCalendarEvents(range.start, range.end)
      .then((answer) => {
        if (!live) return
        setEvents(answer.events)
        setCalendarError(answer.errors[0]?.message ?? null)
      })
      .catch((err) => live && setCalendarError(errorText(err, 'Couldn’t read Google Calendar.')))
    return () => {
      live = false
    }
  }, [account, range])

  // Coming back from Google's sign-in page.
  useEffect(() => {
    const outcome = params.get('calendar')
    if (outcome === null) return
    if (outcome === 'connected') setNotice({ text: 'Google Calendar connected.' })
    else
      setNotice({
        text: `Google Calendar didn’t connect: ${params.get('reason') ?? 'unknown error'}`,
        tone: 'warn',
      })
    const next = new URLSearchParams(params)
    next.delete('calendar')
    next.delete('reason')
    setParams(next, { replace: true })
  }, [params, setParams])

  useEffect(() => {
    if (notice === null) return
    const timer = window.setTimeout(() => setNotice(null), 8000)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (armed === null) return
    const cancel = (event: KeyboardEvent) => event.key === 'Escape' && setArmed(null)
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [armed])

  function goTo(date: string | null) {
    const next = new URLSearchParams(params)
    if (date === null || weekStart(date) === weekStart(today)) next.delete('on')
    else next.set('on', date)
    setParams(next)
  }

  function findTask(taskId: number): QuestTask | undefined {
    if (plan === null) return undefined
    return (
      plan.unscheduled.find((task) => task.id === taskId) ??
      plan.not_scheduled.find((task) => task.id === taskId) ??
      plan.to_reschedule.find((item) => item.task.id === taskId)?.task
    )
  }

  async function place(task: QuestTask, date: string, minutes: number) {
    setArmed(null)
    setPreview(null)
    const pending = plan?.to_reschedule.find((item) => item.task.id === task.id)
    try {
      // A session that was never confirmed did not happen: say so before planning the new one,
      // so the record stays honest.
      if (pending?.reason === 'unconfirmed' && pending.block !== null)
        await missTimeBlock(pending.block.id)
      const slotWindow = placeWindow(date, minutes, sessionMinutes(task))
      const block = await createTimeBlock({
        task_id: task.id,
        start_at: slotWindow.start_at,
        end_at: slotWindow.end_at,
      })
      setNotice({
        text: `Planned “${task.title}” · ${formatBlockDay(block.start_at)} ${formatTime(block.start_at)}`,
        undo: () => deleteTimeBlock(block.id),
      })
    } catch (err) {
      setNotice({ text: errorText(err, 'Couldn’t plan that session.'), tone: 'warn' })
    }
    await load()
  }

  async function move(item: ScheduledBlock, date: string, minutes: number) {
    setPreview(null)
    const before = { start_at: item.block.start_at, end_at: item.block.end_at }
    const after = moveWindow(item.block, date, minutes)
    if (after.start_at === before.start_at) return
    try {
      await updateTimeBlock(item.block.id, after)
      setNotice({
        text: `Moved “${item.task.title}” to ${formatBlockDay(after.start_at)} ${formatTime(after.start_at)}`,
        undo: () => updateTimeBlock(item.block.id, before),
      })
    } catch (err) {
      setNotice({ text: errorText(err, 'Couldn’t move that session.'), tone: 'warn' })
    }
    await load()
  }

  function drop(date: string, minutes: number, item: DragItem) {
    if (item.kind === 'task') {
      const task = findTask(item.taskId)
      if (task !== undefined) void place(task, date, minutes)
      return
    }
    const block = plan?.blocks.find((entry) => entry.block.id === item.blockId)
    if (block !== undefined) void move(block, date, minutes)
  }

  function slot(date: string, start: string) {
    if (armed === null) {
      setDialog({ kind: 'new', date, start })
      return
    }
    const [hours, mins] = start.split(':').map(Number)
    void place(armed, date, hours * 60 + mins)
  }

  function tomorrow(item: RescheduleItem) {
    const at = tomorrowMorning(today)
    void place(item.task, at.date, at.minutes)
  }

  async function undo(current: Notice) {
    setNotice(null)
    try {
      await current.undo?.()
    } catch (err) {
      setNotice({ text: errorText(err, 'Couldn’t undo that.'), tone: 'warn' })
    }
    await load()
  }

  function toggleSessions() {
    setShowSessions((value) => {
      try {
        window.localStorage.setItem(SESSIONS_KEY, String(!value))
      } catch {
        // Private mode: the choice lasts until reload.
      }
      return !value
    })
  }

  async function toggleCalendar(calendar: CalendarSource) {
    const visible = !calendar.visible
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
    try {
      await setCalendarVisible(calendar.id, visible)
    } catch (err) {
      setCalendarError(errorText(err, 'Couldn’t save that.'))
    }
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
  const shownEvents = useMemo(() => {
    const visible = new Set(
      (calendars?.calendars ?? []).filter((row) => row.visible).map((row) => row.id),
    )
    return events.filter((event) => visible.has(event.calendar_id))
  }, [calendars, events])
  const blocks = plan?.blocks ?? []
  const cancelledCount = blocks.filter((item) => item.block.status === 'cancelled').length

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader
          tab
          title="Plan"
          kicker={weekLabel(monday)}
          description="When you plan to work on your tasks, beside your calendar."
        />
        <Button onClick={() => setDialog({ kind: 'new-any' })}>
          <CalendarPlus className="size-4" aria-hidden />
          Plan a session
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Glass
          as="nav"
          radius={999}
          aria-label="Week"
          className="flex items-center gap-1 rounded-full p-1"
        >
          <WeekButton label="Previous week" onClick={() => goTo(addDays(monday, -7))}>
            <ChevronLeft className="size-4" aria-hidden />
          </WeekButton>
          <button
            type="button"
            disabled={thisWeek}
            onClick={() => goTo(null)}
            className="min-h-8 rounded-full px-3 text-sm font-medium text-ink transition-colors hover:bg-[var(--glass-fill-hover)] disabled:text-muted disabled:hover:bg-transparent"
          >
            This week
          </button>
          <WeekButton label="Next week" onClick={() => goTo(addDays(monday, 7))}>
            <ChevronRight className="size-4" aria-hidden />
          </WeekButton>
        </Glass>
        <CalendarPicker
          calendars={calendars}
          showSessions={showSessions}
          onToggleSessions={toggleSessions}
          onToggle={(calendar) => void toggleCalendar(calendar)}
          onManage={() => setManageOpen(true)}
        />
      </div>

      {error !== null && <PageError message={error} />}
      {calendarError !== null && !manageOpen && (
        <p role="status" className="rounded-xl bg-warn/10 px-3 py-2 text-sm text-ink">
          {calendarError}
        </p>
      )}

      {plan !== null && (
        <PlanTray
          key={plan.to_reschedule.length > 0 ? 'with-reschedule' : 'plain'}
          nextUp={plan.not_scheduled}
          unscheduled={plan.unscheduled}
          toReschedule={plan.to_reschedule}
          armed={armed?.id ?? null}
          onArm={setArmed}
          onDragTask={(task) => setPreview({ label: task.title, minutes: sessionMinutes(task) })}
          onDragEnd={() => setPreview(null)}
          onTomorrow={tomorrow}
        />
      )}

      {armed !== null && (
        <Glass
          variant="panel"
          radius={16}
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 text-sm"
        >
          <span className="min-w-0 flex-1 text-ink">
            Tap a time to plan <b>{armed.title}</b>
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setDialog({ kind: 'task', task: armed })}
          >
            Choose a time…
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setArmed(null)}>
            <X className="size-4" aria-hidden />
            Cancel
          </Button>
        </Glass>
      )}

      {plan === null && error === null ? (
        <div className="glass glass-panel h-[60svh] animate-pulse rounded-2xl" role="status">
          <span className="sr-only">Loading</span>
        </div>
      ) : (
        <PlanGrid
          key={monday}
          monday={monday}
          blocks={showSessions ? blocks : []}
          events={shownEvents}
          calendars={looks}
          today={today}
          showCancelled={showCancelled}
          preview={preview}
          onSlot={slot}
          onBlock={(item) => setDialog({ kind: 'edit', item })}
          onDrop={drop}
          onDragBlock={(item) =>
            setPreview({
              label: item.task.title,
              minutes:
                (new Date(item.block.end_at).getTime() - new Date(item.block.start_at).getTime()) /
                60000,
            })
          }
          onDragEnd={() => setPreview(null)}
        />
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
        <Legend swatch="border-l-4 border-l-accent border-accent/40 bg-surface" label="Planned" />
        <Legend swatch="border-l-4 border-l-warn border-warn/50 bg-warn/10" label="Unconfirmed" />
        <Legend swatch="border-line bg-raised" label="Done" />
        <Legend swatch="border-dashed border-warn/50" label="Didn’t happen" />
        <span className="inline-flex items-center gap-1.5">
          <Layers className="size-3.5 text-warn" aria-hidden />
          Overlaps
        </span>
        <label className="inline-flex items-center gap-2 text-ink">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={showCancelled}
            onChange={(event) => setShowCancelled(event.target.checked)}
          />
          Show cancelled{cancelledCount > 0 ? ` (${cancelledCount})` : ''}
        </label>
      </div>

      {notice !== null && (
        <Glass
          variant="panel"
          radius={999}
          role="status"
          className="fixed bottom-24 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-full py-2 pr-2 pl-4 text-sm text-ink shadow-lg md:bottom-6"
        >
          <span className={notice.tone === 'warn' ? 'text-warn' : undefined}>{notice.text}</span>
          {notice.undo !== undefined && (
            <Button size="sm" variant="ghost" onClick={() => void undo(notice)}>
              Undo
            </Button>
          )}
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="inline-flex size-8 items-center justify-center rounded-full text-muted hover:text-ink"
            aria-label="Dismiss"
          >
            <X className="size-4" aria-hidden />
          </button>
        </Glass>
      )}

      <TimeBlockDialog
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        block={dialog?.kind === 'edit' ? dialog.item.block : null}
        task={
          dialog?.kind === 'edit' ? dialog.item.task : dialog?.kind === 'task' ? dialog.task : null
        }
        initial={dialog?.kind === 'new' ? { date: dialog.date, start: dialog.start } : null}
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
        onConnect={() =>
          void withBusy(async () => {
            const { url } = await connectGoogle(window.location.pathname)
            window.location.assign(url)
          })
        }
        onSync={() => void withBusy(async () => setCalendars(await syncCalendars()))}
        onDisconnect={() =>
          void withBusy(async () => {
            await disconnectGoogle()
            setCalendars(await getCalendars())
          })
        }
        onToggle={(calendar) => void toggleCalendar(calendar)}
      />
    </div>
  )
}

function WeekButton({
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

function Legend({ swatch, label }: { swatch: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`inline-block h-3 w-4 rounded border ${swatch}`} aria-hidden />
      {label}
    </span>
  )
}
