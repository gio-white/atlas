import { Minus, Pause, Play, Plus, RotateCcw, SkipForward } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { ClockDigits } from '@/components/clock/ClockDigits'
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

const KINDS: { id: TimerKind; label: string }[] = [
  { id: 'pomodoro', label: 'Pomodoro' },
  { id: 'countdown', label: 'Countdown' },
]

const pill =
  'min-h-9 rounded-full px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'
const roundButton =
  'inline-flex items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-40'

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
    <div className="flex flex-col items-center gap-1">
      <span className="text-xs text-muted">{label}</span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={cn(roundButton, 'size-8 text-muted hover:bg-raised hover:text-ink')}
          aria-label={`Less ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(clampSetting(setting, value - down))}
        >
          <Minus className="size-4" aria-hidden />
        </button>
        <span className="min-w-12 text-center text-sm font-medium text-ink tabular-nums">
          {value} {unit}
        </span>
        <button
          type="button"
          className={cn(roundButton, 'size-8 text-muted hover:bg-raised hover:text-ink')}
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
 * Opened from a habit's Start 25m focus (`?for=<habit>&minutes=25`), it starts a Pomodoro focus
 * block of that length at once and names the habit under the phase. That length is not saved.
 */
export function TimerMode({ active, controlsVisible }: FocusModeProps) {
  const [params] = useSearchParams()
  const [preset] = useState(() => {
    const minutes = Number(params.get('minutes'))
    return Number.isFinite(minutes) && minutes > 0
      ? { minutes: clampSetting('focusMinutes', minutes), habit: params.get('for') }
      : null
  })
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
    setTimer(resetTimer(settings))
  }

  function skip() {
    setTimer((current) => finishBlock(current, settings, Date.now(), true))
  }

  const progress = timer.durationMs > 0 ? 1 - left / timer.durationMs : 0
  const ended = timer.phase === 'countdown' && left === 0
  const secondary = cn(
    'motion-safe:transition-opacity motion-safe:duration-500',
    controlsVisible || !running ? 'opacity-100' : 'pointer-events-none opacity-0',
  )

  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-6 text-center md:gap-8">
      <div className={cn('inline-flex gap-1 rounded-full bg-raised p-1', secondary)}>
        {KINDS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={settings.kind === option.id}
            className={cn(
              pill,
              settings.kind === option.id
                ? 'bg-surface text-ink shadow-sm'
                : 'text-muted hover:text-ink',
            )}
            onClick={() => changeSettings({ kind: option.id })}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="flex flex-col items-center gap-3">
        <p className="text-sm font-medium tracking-wide text-muted uppercase" aria-live="polite">
          {ended ? 'Time’s up' : phaseLabel(timer, settings)}
          {preset?.habit ? ` · ${preset.habit}` : ''}
        </p>
        <p role="timer" aria-label="Time left" className="text-ink">
          <ClockDigits
            value={formatTimerFace(left, timer.durationMs)}
            className="text-[clamp(3.25rem,17vw,11rem)]"
          />
        </p>
        <div className="h-1 w-[min(20rem,70vw)] overflow-hidden rounded-full bg-raised" aria-hidden>
          <div
            className={cn(
              'h-full rounded-full',
              timer.phase === 'short' || timer.phase === 'long' ? 'bg-good' : 'bg-accent',
            )}
            style={{ width: `${Math.min(100, Math.max(0, progress * 100))}%` }}
          />
        </div>
      </div>

      <div className="flex items-center gap-4">
        <button
          type="button"
          className={cn(
            roundButton,
            'size-12 text-muted hover:bg-raised hover:text-ink',
            secondary,
          )}
          aria-label="Reset"
          disabled={fresh}
          onClick={reset}
        >
          <RotateCcw className="size-5" aria-hidden />
        </button>
        <button
          type="button"
          className={cn(roundButton, 'size-16 bg-accent text-on-accent hover:bg-accent/90')}
          aria-label={running ? 'Pause' : timer.leftMs < timer.durationMs ? 'Resume' : 'Start'}
          disabled={ended}
          onClick={toggle}
        >
          {running ? (
            <Pause className="size-7" aria-hidden />
          ) : (
            <Play className="size-7 translate-x-0.5" aria-hidden />
          )}
        </button>
        {settings.kind === 'pomodoro' ? (
          <button
            type="button"
            className={cn(
              roundButton,
              'size-12 text-muted hover:bg-raised hover:text-ink',
              secondary,
            )}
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
      <div className="flex h-[10.5rem] w-full items-start justify-center sm:h-[7.5rem]">
        {fresh && settings.kind === 'countdown' && (
          <div className="flex flex-col items-center gap-3">
            <div className="flex flex-wrap justify-center gap-2">
              {COUNTDOWN_PRESETS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  aria-pressed={settings.countdownMinutes === minutes}
                  className={cn(
                    pill,
                    'border border-line',
                    settings.countdownMinutes === minutes
                      ? 'border-accent text-accent'
                      : 'text-muted hover:text-ink',
                  )}
                  onClick={() => changeSettings({ countdownMinutes: minutes })}
                >
                  {minutes} min
                </button>
              ))}
            </div>
            <Stepper
              label="Minutes"
              unit="min"
              setting="countdownMinutes"
              value={settings.countdownMinutes}
              onChange={(value) => changeSettings({ countdownMinutes: value })}
            />
          </div>
        )}
        {fresh && settings.kind === 'pomodoro' && (
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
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
      </div>
    </div>
  )
}
