import { Minus, Pause, Play, Plus, RotateCcw, SkipForward } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ClockDigits } from '@/components/clock/ClockDigits'
import { Glass } from '@/components/glass/Glass'
import { Segmented } from '@/components/glass/Segmented'
import { completeTimeBlock } from '@/lib/api'
import type { FocusModeProps } from '@/lib/focus'
import { readFocusPref, writeFocusPref } from '@/lib/focus'
import { audio, playChime } from '@/lib/focusAudio'
import {
  COUNTDOWN_PRESETS,
  clampSetting,
  finishBlock,
  formatTimeLeft,
  formatTimerFace,
  isRunning,
  LIMITS,
  parseTimerSettings,
  pauseTimer,
  phaseLabel,
  resetTimer,
  startTimer,
  type TimerKind,
  type TimerSettings,
  type TimerState,
  timeLeft,
} from '@/lib/focusTimer'
import { cn } from '@/lib/utils'

/** The longest a session's timer runs, in minutes. */
const LONGEST_SESSION = 12 * 60

const KINDS: { id: TimerKind; label: string }[] = [
  { id: 'pomodoro', label: 'Pomodoro' },
  { id: 'countdown', label: 'Countdown' },
]

const PRESETS = COUNTDOWN_PRESETS.map((minutes) => ({
  id: String(minutes),
  label: `${minutes} min`,
  short: String(minutes),
}))

const stepButton =
  'press inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--quiet-fill)] text-muted hover:bg-[var(--quiet-fill-hover)] hover:text-ink focus-visible:outline-none disabled:opacity-40'
const sideButton =
  'glass press relative inline-flex size-12 items-center justify-center rounded-full text-[var(--glass-ink-dim)] hover:text-ink focus-visible:outline-none disabled:text-[var(--glass-ink-dim)]/40'

/**
 * How far along you are: while focusing, one piece per round up to the long break (as a habit's
 * ring has one per day), the current one filling; in a break or a countdown, one line.
 */
function Progress({
  timer,
  rounds,
  progress,
}: {
  timer: TimerState
  rounds: number
  progress: number
}) {
  const current = timer.focusDone % rounds
  const pieces =
    timer.phase === 'focus'
      ? Array.from({ length: rounds }, (_, round) =>
          round < current ? 1 : round === current ? progress : 0,
        )
      : [progress]
  return (
    <div className="flex h-1.5 w-[min(22rem,75vw)] gap-1.5" aria-hidden>
      {pieces.map((filled, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed pieces, never reordered
        <div key={index} className="focus-track flex-1">
          <div
            className="focus-fill"
            data-break={timer.phase === 'short' || timer.phase === 'long' || undefined}
            style={{ width: `${Math.min(100, Math.max(0, filled * 100))}%` }}
          />
        </div>
      ))}
    </div>
  )
}

function Stepper({
  label,
  value,
  unit,
  setting,
  onChange,
}: {
  label: string
  value: number
  unit: string
  setting: keyof typeof LIMITS
  onChange: (value: number) => void
}) {
  const [min, max] = LIMITS[setting]
  // Ones up to 10, fives above it: 9 ↔ 10 ↔ 15.
  const down = value <= 10 ? 1 : 5
  const up = value < 10 ? 1 : 5
  return (
    <div className="flex flex-col items-center gap-1.5">
      <span className="text-xs text-muted">{label}</span>
      <div className="flex items-center">
        <button
          type="button"
          className={stepButton}
          aria-label={`Less ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(clampSetting(setting, value - down))}
        >
          <Minus className="size-4" aria-hidden />
        </button>
        <span className="min-w-[4.25rem] text-center text-sm font-medium whitespace-nowrap text-ink tabular-nums">
          {value} {unit}
        </span>
        <button
          type="button"
          className={stepButton}
          aria-label={`More ${label.toLowerCase()}`}
          disabled={value >= max}
          onClick={() => onChange(clampSetting(setting, value + up))}
        >
          <Plus className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  )
}

/**
 * Focus → Timer: Pomodoro (25 / 5 with a long break every 4 rounds by default) or a plain
 * countdown. A chime plays when each block ends; the next Pomodoro block waits for Start. Space
 * starts and pauses while this mode is on screen.
 *
 * Opened from a habit's Start 25m focus or a task's Start focus (`?for=<name>&minutes=25`), it
 * starts a Pomodoro focus block of that length at once and names it after the phase. That length is
 * not saved. Opened from a session on Home (`&session=<id>`) it does the same for the session's own
 * length, and marks the session done when that time is up.
 */
export function TimerMode({ active, controlsVisible }: FocusModeProps) {
  const [params] = useSearchParams()
  const [preset] = useState(() => {
    const minutes = Number(params.get('minutes'))
    if (!Number.isFinite(minutes) || minutes <= 0) return null
    const session = Number(params.get('session'))
    const forSession = Number.isInteger(session) && session > 0
    return {
      // A session runs for exactly as long as it was planned.
      minutes: forSession
        ? Math.min(LONGEST_SESSION, Math.max(1, Math.round(minutes)))
        : clampSetting('focusMinutes', minutes),
      name: params.get('for'),
      session: forSession ? session : null,
    }
  })
  const [sessionNote, setSessionNote] = useState<string | null>(null)
  const [settings, setSettings] = useState<TimerSettings>(() => {
    const stored = parseTimerSettings(readFocusPref('timer'))
    return preset === null ? stored : { ...stored, kind: 'pomodoro', focusMinutes: preset.minutes }
  })
  const [timer, setTimer] = useState<TimerState>(() =>
    preset === null ? resetTimer(settings) : startTimer(resetTimer(settings), Date.now()),
  )
  const [now, setNow] = useState(() => Date.now())
  const running = isRunning(timer)
  const left = timeLeft(timer, now)
  const fresh = !running && timer.leftMs === timer.durationMs && timer.focusDone === 0
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const timerRef = useRef(timer)
  timerRef.current = timer
  /** The session this timer is for, until its time is up. Skipping ahead leaves it planned. */
  const sessionRef = useRef(preset?.session ?? null)

  // While running: tick, and move on (with the chime) when the block reaches zero.
  useEffect(() => {
    if (!running) return
    const tick = () => {
      const at = Date.now()
      setNow(at)
      const current = timerRef.current
      const next = finishBlock(current, settingsRef.current, at)
      if (next !== current) {
        timerRef.current = next
        setTimer(next)
        playChime()
        if (sessionRef.current !== null) {
          const id = sessionRef.current
          sessionRef.current = null
          completeTimeBlock(id).then(
            () => setSessionNote('Session done'),
            () => setSessionNote('Couldn’t mark the session done. Answer it on Home.'),
          )
        }
      }
    }
    tick()
    const id = setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [running])

  // The time left shows in the tab title while it runs, so it can be seen from another tab.
  useEffect(() => {
    if (!running) return
    const before = document.title
    document.title = `${formatTimeLeft(left)} · Atlas`
    return () => {
      document.title = before
    }
  }, [running, left])

  const toggle = useCallback(() => {
    audio() // Wakes audio inside the tap, so the chime can play later.
    const at = Date.now()
    setNow(at)
    setTimer((current) => (isRunning(current) ? pauseTimer(current, at) : startTimer(current, at)))
  }, [])

  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.target instanceof HTMLButtonElement) return
      event.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, toggle])

  function changeSettings(patch: Partial<TimerSettings>) {
    const next = { ...settings, ...patch }
    setSettings(next)
    writeFocusPref('timer', JSON.stringify(next))
    setTimer(resetTimer(next))
  }

  function reset() {
    sessionRef.current = preset?.session ?? null
    setSessionNote(null)
    setTimer(resetTimer(settings))
  }

  function skip() {
    sessionRef.current = null
    setTimer((current) => finishBlock(current, settings, Date.now(), true))
  }

  const progress = timer.durationMs > 0 ? 1 - left / timer.durationMs : 0
  const ended = timer.phase === 'countdown' && left === 0
  const secondary = cn(
    'motion-safe:transition-opacity motion-safe:duration-500',
    controlsVisible || !running ? 'opacity-100' : 'pointer-events-none opacity-0',
  )

  return (
    <div className="focus-rise flex w-full max-w-2xl flex-col items-center gap-7 text-center md:gap-8 low:gap-3">
      <Segmented
        label="Timer"
        kind="choice"
        size="lg"
        className={secondary}
        options={KINDS}
        value={settings.kind}
        onChange={(kind) => changeSettings({ kind })}
      />

      <div className="flex flex-col items-center gap-5 low:gap-2">
        <p className="font-display text-xl font-medium text-ink/75" aria-live="polite">
          {ended ? 'Time’s up' : phaseLabel(timer, settings)}
          {preset?.name ? ` · ${preset.name}` : ''}
        </p>
        <p role="timer" aria-label="Time left" className="text-ink">
          <ClockDigits
            tone="glass"
            value={formatTimerFace(left, timer.durationMs)}
            className={
              timer.durationMs >= 3_600_000
                ? 'text-[clamp(3rem,min(15vw,26vh),11rem)] low:text-[20vh]'
                : 'text-[clamp(3rem,min(22vw,26vh),11rem)] low:text-[20vh]'
            }
          />
        </p>
        {preset?.session != null && (
          <p role="status" className="-my-2 h-5 text-sm text-muted">
            {sessionNote ??
              (sessionRef.current === null ? '' : 'Marks the session done at the end')}
          </p>
        )}
        <Progress timer={timer} rounds={settings.roundsPerLong} progress={progress} />
      </div>

      <div className="flex items-center gap-5">
        <button
          type="button"
          className={cn(sideButton, secondary)}
          aria-label="Reset"
          disabled={fresh}
          onClick={reset}
        >
          <RotateCcw className="size-5" aria-hidden />
        </button>
        <button
          type="button"
          className="hero-play inline-flex size-[4.5rem] items-center justify-center rounded-full text-white focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:outline-none disabled:opacity-40"
          aria-label={running ? 'Pause' : timer.leftMs < timer.durationMs ? 'Resume' : 'Start'}
          disabled={ended}
          onClick={toggle}
        >
          {running ? (
            <Pause className="size-7 fill-current" aria-hidden />
          ) : (
            <Play className="size-7 translate-x-0.5 fill-current" aria-hidden />
          )}
        </button>
        {settings.kind === 'pomodoro' ? (
          <button
            type="button"
            className={cn(sideButton, secondary)}
            aria-label={timer.phase === 'focus' ? 'Skip to break' : 'Skip to focus'}
            onClick={skip}
          >
            <SkipForward className="size-5" aria-hidden />
          </button>
        ) : (
          <span className="size-12" aria-hidden />
        )}
      </div>

      {/* The settings get a fixed height, also while they are hidden, so the face above stays
          put when you switch Pomodoro / Countdown or press Start. */}
      <div className="flex h-[10.75rem] w-full items-start justify-center sm:h-24">
        {fresh && (
          <Glass
            variant="panel"
            radius={32}
            className="relative w-full rounded-card px-4 py-5 sm:w-auto sm:px-6"
          >
            {settings.kind === 'countdown' ? (
              <div className="flex flex-col items-center justify-center gap-5 sm:h-14 sm:flex-row sm:gap-6">
                <Segmented
                  label="Length"
                  kind="choice"
                  size="md"
                  options={PRESETS}
                  value={String(settings.countdownMinutes)}
                  onChange={(minutes) => changeSettings({ countdownMinutes: Number(minutes) })}
                />
                <Stepper
                  label="Minutes"
                  unit="min"
                  setting="countdownMinutes"
                  value={settings.countdownMinutes}
                  onChange={(value) => changeSettings({ countdownMinutes: value })}
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
                <Stepper
                  label="Focus"
                  unit="min"
                  setting="focusMinutes"
                  value={settings.focusMinutes}
                  onChange={(value) => changeSettings({ focusMinutes: value })}
                />
                <Stepper
                  label="Short break"
                  unit="min"
                  setting="shortMinutes"
                  value={settings.shortMinutes}
                  onChange={(value) => changeSettings({ shortMinutes: value })}
                />
                <Stepper
                  label="Long break"
                  unit="min"
                  setting="longMinutes"
                  value={settings.longMinutes}
                  onChange={(value) => changeSettings({ longMinutes: value })}
                />
                <Stepper
                  label="Long break every"
                  unit="rounds"
                  setting="roundsPerLong"
                  value={settings.roundsPerLong}
                  onChange={(value) => changeSettings({ roundsPerLong: value })}
                />
              </div>
            )}
          </Glass>
        )}
      </div>
    </div>
  )
}
