/**
 * Focus → Timer: a plain countdown, or Pomodoro (focus blocks with short breaks and a long
 * break every few rounds). Pure functions over a small state; the clock is passed in, so the
 * time left is always "ends at − now" and stays right when the tab sleeps.
 */

export type TimerKind = 'countdown' | 'pomodoro'
export type TimerPhase = 'countdown' | 'focus' | 'short' | 'long'

export type TimerSettings = {
  kind: TimerKind
  countdownMinutes: number
  focusMinutes: number
  shortMinutes: number
  longMinutes: number
  /** A long break follows every this many focus blocks. */
  roundsPerLong: number
}

export const DEFAULT_TIMER_SETTINGS: TimerSettings = {
  kind: 'pomodoro',
  countdownMinutes: 10,
  focusMinutes: 25,
  shortMinutes: 5,
  longMinutes: 15,
  roundsPerLong: 4,
}

export const COUNTDOWN_PRESETS = [5, 10, 15, 25, 45, 60] as const

export type TimerState = {
  phase: TimerPhase
  /** Length of the current block. */
  durationMs: number
  /** When the running block ends (epoch ms); null while ready or paused. */
  endsAt: number | null
  /** Time left while ready or paused. */
  leftMs: number
  /** Focus blocks finished since the timer was reset. */
  focusDone: number
}

const MINUTE = 60_000

export const LIMITS = {
  countdownMinutes: [1, 180],
  focusMinutes: [5, 120],
  shortMinutes: [1, 30],
  longMinutes: [5, 60],
  roundsPerLong: [2, 8],
} as const satisfies Record<Exclude<keyof TimerSettings, 'kind'>, readonly [number, number]>

export function clampSetting(key: keyof typeof LIMITS, value: number): number {
  const [min, max] = LIMITS[key]
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.round(value)))
}

/** Settings read back from storage: anything missing or out of range falls back or is clamped. */
export function parseTimerSettings(raw: string | null): TimerSettings {
  let value: Partial<TimerSettings> = {}
  try {
    value = raw ? (JSON.parse(raw) as Partial<TimerSettings>) : {}
  } catch {
    value = {}
  }
  const settings = { ...DEFAULT_TIMER_SETTINGS }
  if (value.kind === 'countdown' || value.kind === 'pomodoro') settings.kind = value.kind
  for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    if (typeof value[key] === 'number') settings[key] = clampSetting(key, value[key])
  }
  return settings
}

export function phaseMinutes(phase: TimerPhase, settings: TimerSettings): number {
  switch (phase) {
    case 'countdown':
      return settings.countdownMinutes
    case 'focus':
      return settings.focusMinutes
    case 'short':
      return settings.shortMinutes
    case 'long':
      return settings.longMinutes
  }
}

function ready(phase: TimerPhase, settings: TimerSettings, focusDone: number): TimerState {
  const durationMs = phaseMinutes(phase, settings) * MINUTE
  return { phase, durationMs, endsAt: null, leftMs: durationMs, focusDone }
}

/** A fresh timer for these settings: the countdown, or the first focus block. */
export function resetTimer(settings: TimerSettings): TimerState {
  return ready(settings.kind === 'countdown' ? 'countdown' : 'focus', settings, 0)
}

export function isRunning(state: TimerState): boolean {
  return state.endsAt !== null
}

export function timeLeft(state: TimerState, now: number): number {
  return state.endsAt === null ? state.leftMs : Math.max(0, state.endsAt - now)
}

export function startTimer(state: TimerState, now: number): TimerState {
  if (state.endsAt !== null || state.leftMs <= 0) return state
  return { ...state, endsAt: now + state.leftMs }
}

export function pauseTimer(state: TimerState, now: number): TimerState {
  if (state.endsAt === null) return state
  return { ...state, endsAt: null, leftMs: timeLeft(state, now) }
}

/** The block after this one: a break after focus (long every N rounds), focus after a break. */
export function nextPhase(
  phase: TimerPhase,
  focusDone: number,
  roundsPerLong: number,
): { phase: TimerPhase; focusDone: number } {
  if (phase === 'focus') {
    const done = focusDone + 1
    return { phase: done % roundsPerLong === 0 ? 'long' : 'short', focusDone: done }
  }
  if (phase === 'countdown') return { phase: 'countdown', focusDone }
  return { phase: 'focus', focusDone }
}

/**
 * Moves on when a block ends (or is skipped). A countdown stops at zero; Pomodoro readies the
 * next block, which waits for Start. Returns the same state while time is left.
 */
export function finishBlock(
  state: TimerState,
  settings: TimerSettings,
  now: number,
  skip = false,
): TimerState {
  if (!skip && timeLeft(state, now) > 0) return state
  if (state.phase === 'countdown') return { ...state, endsAt: null, leftMs: 0 }
  const next = nextPhase(state.phase, state.focusDone, settings.roundsPerLong)
  return ready(next.phase, settings, next.focusDone)
}

/** "25:00", "4:05", or "1:00:00" for an hour or more. Rounds up, so it reads 0:00 only at zero. */
export function formatTimeLeft(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
  return `${minutes}:${seconds}`
}

/**
 * The timer’s big face: always "mm:ss" ("04:59"), or "h:mm:ss" for a block of an hour or more,
 * so the number of cards stays the same for the whole block and the face never shifts.
 */
export function formatTimerFace(ms: number, durationMs: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000)
  const seconds = String(total % 60).padStart(2, '0')
  if (durationMs >= 3_600_000) {
    const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
    return `${Math.floor(total / 3600)}:${minutes}:${seconds}`
  }
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${seconds}`
}

export function phaseLabel(state: TimerState, settings: TimerSettings): string {
  switch (state.phase) {
    case 'countdown':
      return 'Timer'
    case 'focus':
      return `Focus · round ${(state.focusDone % settings.roundsPerLong) + 1} of ${settings.roundsPerLong}`
    case 'short':
      return 'Short break'
    case 'long':
      return 'Long break'
  }
}
