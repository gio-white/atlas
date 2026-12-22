import { Archive, Check, Flame, Minus, Pencil, Plus, Timer, Trophy, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  ApiError,
  getHabitDetail,
  type HabitDetail,
  type HabitRule,
  type HabitRuleInput,
  type HabitSpan,
  type HabitSpanRow,
  setHabitNote,
  updateHabit,
} from '@/lib/api'
import { shortDay } from '@/lib/dates'
import type { FocusEntryState } from '@/lib/focus'
import {
  focusLinkFor,
  heatmapWeeks,
  noteOn,
  sparkPaths,
  sparkPoints,
  steppable,
  stepTimes,
} from '@/lib/habitMatrix'
import {
  DAY_STATUS_LABEL,
  frequencyLabel,
  notifyHabitsChanged,
  shortStreak,
  TIME_OF_DAY_LABEL,
} from '@/lib/habits'
import { paceSentence, percent, targetPeriodWord } from '@/lib/habitsPage'
import { FADE, SPRING_PRESS } from '@/lib/motion'
import { cn } from '@/lib/utils'

import { RollingNumber } from './RollingNumber'

/** How far back the heatmap reaches: 13 weeks. */
const HEATMAP_DAYS = 91
const NOTE_SAVE_MS = 700

const HEAT_TONE: Record<string, string> = {
  done: 'bg-[var(--hm-peach)] shadow-[0_0_6px_-1px_var(--hm-peach)]',
  in_progress: 'bg-[var(--hm-peach)]/45',
  not_done: 'bg-[var(--hm-well-hover)]',
  blank: 'bg-[var(--hm-well-hover)]',
  open: 'bg-[var(--hm-well)] ring-1 ring-[var(--hm-peach)]/60 ring-inset',
  waiting: 'bg-[var(--hm-well)] ring-1 ring-[var(--hm-peach)]/30 ring-inset',
  frozen: 'bg-blue-strong/35',
  upcoming: 'bg-[var(--hm-well)]',
  not_scheduled: 'bg-transparent ring-1 ring-line/60 ring-inset',
}

/**
 * A habit's detail, opened from its row in the Habits matrix (inline under the row, or as a
 * bottom sheet on a phone) or from Home's Habits card: streaks, 13 weeks of days as a heatmap,
 * the target with a quick stepper, a note for the picked day, the last 8 weeks (or 6 months) of
 * Habits kept as a sparkline, and a shortcut into a 25-minute focus block.
 */
export function HabitDetailPane({
  row,
  span,
  asOf,
  onClose,
  onEdit,
  onArchive,
  onChanged,
  className,
}: {
  row: HabitSpanRow
  span: HabitSpan
  asOf: string
  /** Closes the pane; left out on the habit's own page. */
  onClose?: () => void
  onEdit?: () => void
  onArchive?: () => void
  /** After a change the pane made (target, note): reload what shows the habit. */
  onChanged?: () => Promise<void> | void
  className?: string
}) {
  const { habit, streak, best_streak: best, trend } = row
  const [detail, setDetail] = useState<HabitDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState(asOf)
  const titleId = useId()
  const location = useLocation()
  const from = `${location.pathname}${location.search}`

  useEffect(() => {
    let cancelled = false
    setError(null)
    getHabitDetail(habit.slug, asOf, HEATMAP_DAYS)
      .then((next) => !cancelled && setDetail(next))
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(caught instanceof ApiError ? caught.message : 'Couldn’t load this habit.')
      })
    return () => {
      cancelled = true
    }
  }, [habit.slug, asOf])

  useEffect(() => setPicked(asOf), [asOf])

  return (
    <section
      aria-labelledby={titleId}
      className={cn('flex min-w-0 flex-col gap-4 p-4 sm:p-5', className)}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3
          id={titleId}
          // On the habit's own page the header already names it.
          className={cn(
            'min-w-0 truncate text-xl font-semibold text-ink',
            onClose === undefined && 'sr-only',
          )}
        >
          {habit.name}
        </h3>
        <span className="rounded-full bg-[var(--hm-well-hover)] px-2.5 py-0.5 text-2xs font-medium text-muted">
          {habit.time_of_day === 'anytime' ? 'Anytime' : TIME_OF_DAY_LABEL[habit.time_of_day]} ·{' '}
          {frequencyLabel(habit.rule)}
        </span>
        <span className="hm-streak inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-semibold">
          <Flame className="size-3" aria-hidden />
          <RollingNumber value={shortStreak(streak)} />
          <span className="font-medium opacity-80">now</span>
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--hm-well-hover)] px-2 py-0.5 text-2xs font-semibold text-muted">
          <Trophy className="size-3" aria-hidden />
          <span className="tabular-nums">{shortStreak({ ...streak, count: best })}</span> best
        </span>
        <div className="ml-auto flex items-center gap-1">
          {onEdit && (
            <PaneButton label="Edit" onClick={onEdit}>
              <Pencil className="size-3.5" aria-hidden />
            </PaneButton>
          )}
          {onArchive && (
            <PaneButton label="Archive" onClick={onArchive}>
              <Archive className="size-3.5" aria-hidden />
            </PaneButton>
          )}
          {onClose && (
            <PaneButton label="Close" onClick={onClose}>
              <X className="size-3.5" aria-hidden />
            </PaneButton>
          )}
        </div>
      </header>

      {error !== null && <p className="text-sm text-bad">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Heatmap detail={detail} picked={picked} onPick={setPicked} />
          <NoteField
            slug={habit.slug}
            day={picked}
            initial={detail === null ? null : noteOn(detail, picked)}
            onSaved={(text) =>
              setDetail((current) =>
                current === null
                  ? current
                  : {
                      ...current,
                      notes: [
                        ...current.notes.filter((note) => note.day !== picked),
                        ...(text === ''
                          ? []
                          : [{ day: picked, text, updated_at: new Date().toISOString() }]),
                      ],
                    },
              )
            }
          />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {/* An archived habit has no target to meet and no recent weeks to draw. */}
          {habit.archived_at === null && (
            <>
              <TargetBar row={row} span={span} detail={detail} onChanged={onChanged} />
              <Sparkline trend={trend} span={span} />
            </>
          )}
          <Link
            to={focusLinkFor(habit.name)}
            state={{ from } satisfies FocusEntryState}
            hidden={habit.archived_at !== null}
            className="hm-cta inline-flex h-10 items-center justify-center gap-2 self-start rounded-full px-4 text-sm font-semibold motion-safe:transition-transform hover:scale-[1.02] active:scale-95 focus-visible:ring-2 focus-visible:ring-[var(--hm-peach)] focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <Timer className="size-4" aria-hidden />
            Start 25m focus
          </Link>
        </div>
      </div>
    </section>
  )
}

function PaneButton({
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
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--hm-well)] px-3 text-xs font-medium text-muted ring-1 ring-line/70 ring-inset motion-safe:transition-colors hover:bg-[var(--hm-well-hover)] hover:text-ink focus-visible:ring-2 focus-visible:ring-[var(--hm-peach)] focus-visible:outline-none"
    >
      {children}
      {label}
    </button>
  )
}

/** 13 weeks of days, Monday at the top of each column. Hover (or focus) a tile for its date,
 * status, and note; pick one to write its note. */
function Heatmap({
  detail,
  picked,
  onPick,
}: {
  detail: HabitDetail | null
  picked: string
  onPick: (day: string) => void
}) {
  const weeks = useMemo(
    () => (detail === null ? [] : heatmapWeeks(detail.recent, detail.notes)),
    [detail],
  )
  const [hover, setHover] = useState<{ day: string; text: string } | null>(null)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-2xs font-semibold tracking-wider text-muted uppercase">
          Last 13 weeks
        </h4>
        <p className="min-h-4 truncate text-right text-2xs text-muted" aria-live="polite">
          {hover?.text ?? 'Pick a day to write its note'}
        </p>
      </div>
      <div
        className="flex min-h-[7.75rem] gap-[3px] overflow-x-auto pb-1"
        onPointerLeave={() => setHover(null)}
      >
        {detail === null ? (
          <span className="h-[119px] w-[218px] animate-pulse rounded-[6px] bg-[var(--hm-well)]" />
        ) : (
          weeks.map((week) => (
            <div key={week[0].day} className="flex flex-col gap-[3px]">
              {week.map((cell) => {
                if (cell.status === null)
                  return <span key={cell.day} aria-hidden className="size-[14px]" />
                const text = `${shortDay(cell.day)} · ${DAY_STATUS_LABEL[cell.status]}${
                  cell.note ? ` · “${cell.note}”` : ''
                }`
                return (
                  <button
                    key={cell.day}
                    type="button"
                    title={text}
                    aria-label={text}
                    aria-pressed={cell.day === picked}
                    onPointerEnter={() => setHover({ day: cell.day, text })}
                    onFocus={() => setHover({ day: cell.day, text })}
                    onClick={() => onPick(cell.day)}
                    className={cn(
                      'relative size-[14px] rounded-[4px] motion-safe:transition-transform hover:scale-125 focus-visible:ring-2 focus-visible:ring-[var(--hm-peach)] focus-visible:outline-none',
                      HEAT_TONE[cell.status],
                      cell.day === picked &&
                        'ring-2 ring-ink/70 ring-offset-1 ring-offset-transparent',
                    )}
                  >
                    {cell.note && (
                      <span className="absolute top-0.5 right-0.5 size-1 rounded-full bg-ink/70" />
                    )}
                  </button>
                )
              })}
            </div>
          ))
        )}
      </div>
    </div>
  )
}

/** The picked day's note: saved a moment after you stop typing, and on leaving the field. */
function NoteField({
  slug,
  day,
  initial,
  onSaved,
}: {
  slug: string
  day: string
  initial: string | null
  onSaved: (text: string) => void
}) {
  const reduce = useReducedMotion()
  const [text, setText] = useState(initial ?? '')
  const [saved, setSaved] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const last = useRef(initial ?? '')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const id = useId()

  useEffect(() => {
    setText(initial ?? '')
    last.current = initial ?? ''
  }, [initial])

  async function save(value: string) {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    if (value.trim() === last.current.trim()) return
    try {
      await setHabitNote(slug, day, value)
      last.current = value
      setError(null)
      setSaved((count) => count + 1)
      onSaved(value.trim())
    } catch (caught: unknown) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t save the note.')
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="flex items-center justify-between gap-2">
        <span className="text-2xs font-semibold tracking-wider text-muted uppercase">
          Note · {shortDay(day)}
        </span>
        <AnimatePresence>
          {saved > 0 && (
            <motion.span
              key={saved}
              className="inline-flex items-center gap-1 text-2xs font-medium text-accent"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={reduce ? FADE : SPRING_PRESS}
            >
              <Check className="size-3" aria-hidden /> Saved
            </motion.span>
          )}
        </AnimatePresence>
      </label>
      <textarea
        id={id}
        rows={2}
        maxLength={500}
        value={text}
        disabled={initial === null}
        placeholder="A short reflection on this day"
        onChange={(event) => {
          const value = event.target.value
          setText(value)
          setSaved(0)
          if (timer.current !== null) clearTimeout(timer.current)
          timer.current = setTimeout(() => void save(value), NOTE_SAVE_MS)
        }}
        onBlur={() => void save(text)}
        className="hm-node min-h-[3.25rem] resize-none rounded-[18px] px-4 py-2.5 text-sm text-ink placeholder:text-muted/70 focus-visible:ring-2 focus-visible:ring-[var(--hm-peach)]/70 focus-visible:outline-none disabled:opacity-60"
      />
      {error !== null && <p className="text-xs text-bad">{error}</p>}
    </div>
  )
}

/** The rule as the API takes it back, with a new count. */
function ruleWithTimes(rule: HabitRule, times: number): HabitRuleInput {
  return {
    frequency: rule.frequency,
    check: rule.check,
    weekdays: rule.weekdays,
    times,
    source: rule.source,
    source_ref: rule.source_ref,
    threshold: rule.threshold,
    value: rule.value,
  }
}

/** The target as segments, one per Done day it asks for; a tick marks where a steady pace
 * would be by now. A "× a week" or "× a month" habit gets a − / + stepper (from today on). */
function TargetBar({
  row,
  span,
  detail,
  onChanged,
}: {
  row: HabitSpanRow
  span: HabitSpan
  detail: HabitDetail | null
  onChanged?: () => Promise<void> | void
}) {
  const { habit, target } = row
  const reduce = useReducedMotion()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canStep = habit.rule.check === 'manual' && steppable(habit.rule)

  async function step(by: number) {
    const times = stepTimes(habit.rule, by)
    if (times === habit.rule.times) return
    setSaving(true)
    setError(null)
    try {
      await updateHabit(habit.slug, { rule: ruleWithTimes(habit.rule, times), apply: 'from_today' })
      notifyHabitsChanged()
      await onChanged?.()
    } catch (caught: unknown) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t change the target.')
    } finally {
      setSaving(false)
    }
  }

  const segments = target === null ? 0 : Math.min(target.target, 31)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-2xs font-semibold tracking-wider text-muted uppercase">Target</h4>
        {canStep && (
          <fieldset className="flex items-center gap-1">
            <legend className="sr-only">Change the target</legend>
            <StepButton
              label="Lower the target"
              disabled={saving || (habit.rule.times ?? 1) <= 1}
              onClick={() => void step(-1)}
            >
              <Minus className="size-3.5" aria-hidden />
            </StepButton>
            <span className="min-w-14 text-center text-xs font-semibold text-ink tabular-nums">
              {frequencyLabel(habit.rule)}
            </span>
            <StepButton
              label="Raise the target"
              disabled={saving || stepTimes(habit.rule, 1) === habit.rule.times}
              onClick={() => void step(1)}
            >
              <Plus className="size-3.5" aria-hidden />
            </StepButton>
          </fieldset>
        )}
      </div>
      {target === null ? (
        <p className="text-sm text-muted">Nothing due.</p>
      ) : (
        <>
          <p className="flex items-baseline gap-2 text-sm text-ink">
            <span className="font-semibold tabular-nums">
              <RollingNumber value={`${target.done}/${target.target}`} />
            </span>
            <span className="text-muted">{targetPeriodWord(target, span)}</span>
            {detail !== null && (
              <span className="ml-auto text-xs text-muted">
                Last 4 weeks{' '}
                <span className="font-semibold text-ink tabular-nums">
                  {percent(detail.kept_last_4_weeks.share)}
                </span>
              </span>
            )}
          </p>
          <div
            className="hm-track relative flex h-3 gap-[3px] rounded-full p-[3px]"
            title={paceSentence(target, span)}
          >
            {Array.from({ length: segments }, (_, index) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: segments are positions
                key={index}
                className="relative flex-1 overflow-hidden rounded-full bg-[var(--hm-well)]"
              >
                <motion.span
                  className="absolute inset-0 rounded-full bg-[var(--hm-peach)] shadow-[0_0_8px_-1px_var(--hm-peach)]"
                  initial={false}
                  animate={{ scaleX: index < target.done ? 1 : 0 }}
                  style={{ originX: 0 }}
                  transition={
                    reduce
                      ? FADE
                      : { ...SPRING_PRESS, delay: index < target.done ? index * 0.035 : 0 }
                  }
                />
              </span>
            ))}
            {target.pace !== 'kept' && target.pace !== 'missed' && target.expected > 0 && (
              <span
                aria-hidden
                className="absolute -top-0.5 h-4 w-0.5 rounded-full bg-ink/70"
                style={{
                  left: `calc(${(Math.min(target.expected, target.target) / target.target) * 100}% - 1px)`,
                }}
              />
            )}
          </div>
        </>
      )}
      {error !== null && <p className="text-xs text-bad">{error}</p>}
    </div>
  )
}

function StepButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <motion.button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      whileTap={{ scale: 0.88 }}
      transition={SPRING_PRESS}
      className="hm-node grid size-7 place-items-center rounded-[9px] text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-[var(--hm-peach)] focus-visible:outline-none disabled:opacity-40"
    >
      {children}
    </motion.button>
  )
}

/** Habits kept for this habit over the last 8 weeks (6 months in the Month view), as a smooth
 * warm area. */
function Sparkline({ trend, span }: { trend: HabitSpanRow['trend']; span: HabitSpan }) {
  const width = 240
  const height = 56
  const gradient = useId()
  const reduce = useReducedMotion()
  const points = sparkPoints(trend, width, height - 4)
  const { line, area } = sparkPaths(
    points.map(([x, y]) => [x, y + 2]),
    height,
  )
  const latest = trend[trend.length - 1]
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <h4 className="text-2xs font-semibold tracking-wider text-muted uppercase">
          {span === 'month' ? 'Last 6 months' : 'Last 8 weeks'}
        </h4>
        <span className="text-xs text-muted">
          {span === 'month' ? 'This month' : 'This week'}{' '}
          <span className="font-semibold text-ink tabular-nums">
            {percent(latest?.share ?? null)}
          </span>
        </span>
      </div>
      {points.length > 1 ? (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="h-14 w-full overflow-visible"
          role="img"
          aria-label={`Habits kept: ${trend.map((period) => percent(period.share)).join(', ')}`}
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--hm-peach)" stopOpacity="0.45" />
              <stop offset="100%" stopColor="var(--hm-peach)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <motion.path
            d={area}
            fill={`url(#${gradient})`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={reduce ? FADE : { duration: 0.6 }}
          />
          <motion.path
            d={line}
            fill="none"
            stroke="var(--hm-peach)"
            strokeWidth={2}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            initial={reduce ? { opacity: 0 } : { pathLength: 0 }}
            animate={reduce ? { opacity: 1 } : { pathLength: 1 }}
            transition={reduce ? FADE : { duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
      ) : (
        <p className="text-sm text-muted">Not enough history yet.</p>
      )}
    </div>
  )
}
