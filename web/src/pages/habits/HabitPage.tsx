import { Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { DayMenu } from '@/components/habits/DayMenu'
import { FreezeSheet } from '@/components/habits/FreezeSheet'
import { HabitSheet } from '@/components/habits/HabitSheet'
import { HabitDetailPane } from '@/components/habits/matrix/HabitDetailPane'
import { StatusIcon } from '@/components/habits/StatusIcon'
import { useDayActions } from '@/components/habits/useDayActions'
import { PageError, PageLoading, PageUnavailable } from '@/components/PageState'
import { useHeaderTitle } from '@/components/shell/useHeaderTitle'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  ApiError,
  archiveHabit,
  deleteFreeze,
  deleteHabit,
  getHabitDetail,
  getHabitsSpan,
  type HabitDetail,
  type HabitFreeze,
  type HabitSpanRow,
  type HabitsSpanView,
  restoreHabit,
} from '@/lib/api'
import { useAsOf } from '@/lib/asOf'
import { shortDay } from '@/lib/dates'
import {
  dateRangeLabel,
  dayLine,
  notifyHabitsChanged,
  ownDayFreeze,
  progressShare,
  rowActions,
  ruleSummary,
  splitFreezes,
} from '@/lib/habits'
import { type HabitsLoaded, viewKey } from '@/lib/pageViews'
import { useNewest } from '@/lib/useNewest'
import { useReturn } from '@/lib/useReturn'
import { peekView, useRememberedView } from '@/lib/viewCache'

function message(caught: unknown, fallback: string): string {
  return caught instanceof ApiError ? caught.message : fallback
}

function weekRow(week: HabitsSpanView | undefined, slug: string): HabitSpanRow | null {
  return week?.rows.find((item) => item.habit.slug === slug) ?? null
}

/** An archived habit's row: it is in no week, so it has its streaks and nothing due. */
function archivedRow(detail: HabitDetail): HabitSpanRow {
  const nothing = { done: 0, target: 0, share: null }
  return {
    habit: detail.habit,
    days: [],
    progress: null,
    streak: detail.current_streak,
    target: null,
    best_streak: detail.best_streak,
    kept: nothing,
    kept_previous: nothing,
    kept_last_4_weeks: detail.kept_last_4_weeks,
    trend: [],
  }
}

/**
 * One habit's own page: its rule in one line, the same detail its row opens on Habits
 * (`HabitDetailPane`), the last 14 days (each opens the row menu), and its freezes, with
 * Archive or Restore and Delete. As of the shell's `?on=` date.
 */
export function HabitPage() {
  const { slug = '' } = useParams()
  const asOf = useAsOf()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [detail, setDetail] = useRememberedView<HabitDetail>(viewKey.habit(slug, asOf))
  const [row, setRow] = useState<HabitSpanRow | null>(() =>
    weekRow(peekView<HabitsLoaded>(viewKey.habits('week', asOf))?.view, slug),
  )
  const [error, setError] = useState<string | null>(null)
  const [pageError, setPageError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editing, setEditing] = useState(false)
  const [freezing, setFreezing] = useState(false)

  const on = params.get('on')
  const search = on === null ? '' : new URLSearchParams({ on }).toString()

  // The detail panel draws the habit's row of the week, which only active habits have. Both are
  // read together, so the page opens whole; without its week it still opens.
  const begin = useNewest()
  const refresh = useCallback(async () => {
    const newest = begin()
    const [next, week] = await Promise.all([
      getHabitDetail(slug, asOf),
      getHabitsSpan('week', asOf).catch(() => null),
    ])
    if (!newest()) return
    if (week !== null) setRow(weekRow(week, slug))
    setDetail(next)
    setError(null)
  }, [slug, asOf, begin, setDetail])

  useEffect(() => {
    let cancelled = false
    refresh().catch((caught: unknown) => {
      if (!cancelled) {
        setError(
          caught instanceof ApiError && caught.status === 404
            ? 'There is no habit at this address.'
            : message(caught, 'Couldn’t load this habit.'),
        )
      }
    })
    return () => {
      cancelled = true
    }
  }, [refresh])
  useReturn(() => void refresh().catch(() => undefined))

  const actions = useDayActions(refresh)

  // The header names the habit: "Habits › Call family".
  useHeaderTitle(detail?.habit.name)

  if (error !== null) return <PageUnavailable title="Habit" message={error} />
  if (detail === null) return <PageLoading />

  const { habit } = detail
  const archived = habit.archived_at !== null
  const shown = archived ? archivedRow(detail) : row
  const freezes = splitFreezes(detail.freezes, detail.as_of)

  async function save(write: () => Promise<unknown>, fallback: string) {
    setSaving(true)
    setPageError(null)
    try {
      await write()
      await refresh()
    } catch (caught: unknown) {
      setPageError(message(caught, fallback))
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    setSaving(true)
    setPageError(null)
    try {
      await deleteHabit(habit.slug)
      navigate({ pathname: '/habits', search })
    } catch (caught: unknown) {
      setPageError(message(caught, 'Couldn’t delete this habit.'))
      setSaving(false)
      setConfirmDelete(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="sr-only">{habit.name}</h2>
            {archived && <Badge>Archived</Badge>}
          </div>
          <p className="text-sm text-muted">{ruleSummary(habit)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!archived && (
            <>
              <Button variant="secondary" disabled={saving} onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button variant="secondary" disabled={saving} onClick={() => setFreezing(true)}>
                Freeze…
              </Button>
            </>
          )}
          {archived ? (
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => save(() => restoreHabit(habit.slug), 'Couldn’t restore this habit.')}
            >
              Restore
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => save(() => archiveHabit(habit.slug), 'Couldn’t archive this habit.')}
            >
              Archive
            </Button>
          )}
          <Button
            variant="ghost"
            className="text-bad hover:text-bad"
            disabled={saving}
            onClick={() => setConfirmDelete(true)}
          >
            Delete
          </Button>
        </div>
      </header>

      {archived && (
        <p className="-mt-3 text-sm text-muted">
          Archived habits are hidden everywhere except the Archived list at the bottom of Habits.
          Restore it to track it again; the days it was archived are frozen.
        </p>
      )}

      {pageError !== null && <PageError message={pageError} />}
      {actions.error !== null && <PageError message={actions.error} />}

      <Card className="p-0">
        {shown === null ? (
          <div className="h-72" />
        ) : (
          <HabitDetailPane row={shown} span="week" asOf={detail.as_of} onChanged={refresh} />
        )}
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card role="region" aria-labelledby="habit-recent" className="flex flex-col gap-2">
          <h2 id="habit-recent" className="text-base font-semibold text-ink">
            Recent days
          </h2>
          <ul className="-mx-2 flex flex-col">
            {detail.recent.map((result) => {
              const row = { habit, result }
              const line = dayLine(row)
              const content = (
                <>
                  <span className="flex size-8 shrink-0 items-center justify-center">
                    <StatusIcon status={result.status} share={progressShare(row)} />
                  </span>
                  <span className="w-24 shrink-0 text-sm text-ink tabular-nums">
                    {shortDay(result.day)}
                  </span>
                  <span className="min-w-0 truncate text-sm text-muted">{line}</span>
                </>
              )
              const menu =
                !archived && result.status !== 'not_scheduled' && result.status !== 'upcoming'
              return (
                <li key={result.day}>
                  {menu ? (
                    <DayMenu
                      actions={rowActions(
                        result,
                        ownDayFreeze(detail.freezes, habit.slug, result.day) !== undefined,
                      ).filter((action) => action !== 'open')}
                      onAction={(action) =>
                        actions.act(habit.slug, result.day, action, detail.freezes)
                      }
                      disabled={actions.isBusy(habit.slug, result.day)}
                    >
                      <button
                        type="button"
                        aria-label={`${shortDay(result.day)}: ${line}`}
                        className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                      >
                        {content}
                      </button>
                    </DayMenu>
                  ) : (
                    <div className="flex min-h-11 items-center gap-3 px-2">{content}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </Card>

        <Card role="region" aria-labelledby="habit-freezes" className="flex flex-col gap-2">
          <h2 id="habit-freezes" className="text-base font-semibold text-ink">
            Freezes
          </h2>
          {detail.freezes.length === 0 ? (
            <p className="text-sm text-muted">
              No freezes. Freeze a day from its row menu to keep the streak through it.
            </p>
          ) : (
            <>
              <FreezeList
                title="Upcoming"
                freezes={freezes.upcoming}
                disabled={saving}
                onRemove={(id) => save(() => deleteFreeze(id), 'Couldn’t remove the freeze.')}
              />
              <FreezeList
                title="Past"
                freezes={freezes.past}
                disabled={saving}
                onRemove={(id) => save(() => deleteFreeze(id), 'Couldn’t remove the freeze.')}
              />
            </>
          )}
        </Card>
      </div>

      <HabitSheet
        open={editing}
        onOpenChange={setEditing}
        habit={habit}
        onSaved={() => {
          notifyHabitsChanged()
          void refresh().catch(() => undefined)
        }}
      />
      <FreezeSheet
        open={freezing}
        onOpenChange={setFreezing}
        habit={habit}
        day={detail.as_of}
        onSaved={() => {
          void refresh().catch(() => undefined)
        }}
      />

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {habit.name}?</DialogTitle>
            <DialogDescription>
              Its history goes with it: every day’s result, its rule changes, and its freezes. To
              keep the history, archive it instead.
            </DialogDescription>
          </DialogHeader>
          <DialogActions>
            <Button variant="ghost" disabled={saving} onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={saving} onClick={() => void remove()}>
              <Trash2 className="size-4" aria-hidden />
              Delete
            </Button>
          </DialogActions>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function FreezeList({
  title,
  freezes,
  disabled,
  onRemove,
}: {
  title: string
  freezes: HabitFreeze[]
  disabled: boolean
  onRemove: (id: number) => void
}) {
  if (freezes.length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <ul className="flex flex-col">
        {freezes.map((freeze) => {
          const range = dateRangeLabel(freeze.start_on, freeze.end_on)
          return (
            <li key={freeze.id} className="flex min-h-11 items-center justify-between gap-3">
              <span className="flex min-w-0 flex-col">
                <span className="text-sm text-ink">
                  {range}
                  {freeze.reason !== null && freeze.reason !== '' && (
                    <span className="text-muted"> · {freeze.reason}</span>
                  )}
                </span>
                {freeze.habit === null && <span className="text-xs text-muted">All habits</span>}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={`Remove the freeze ${range}`}
                disabled={disabled}
                onClick={() => onRemove(freeze.id)}
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
