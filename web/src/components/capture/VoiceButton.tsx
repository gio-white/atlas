import { CircleAlert, CircleCheck, LoaderCircle, Mic, Square, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { type Capture, createVoiceCapture, getCapture, warmCapture } from '@/lib/api'
import { isRunning, runningLabel, voiceOutcome, watchDelay } from '@/lib/capture'
import { FADE, SPRING_SOFT } from '@/lib/motion'
import { notifyInboxChanged } from '@/lib/quests'
import { cn } from '@/lib/utils'
import {
  elapsedLabel,
  MAX_RECORDING_MS,
  problemFromError,
  toSpeechWav,
  VOICE_PROBLEMS,
  VoiceRecording,
  voiceBlocker,
} from '@/lib/voice'
import {
  setVoiceLevelSource,
  setVoicePhase,
  setVoiceSpectrumSource,
  VOICE_TOGGLE_EVENT,
  type VoicePhase,
} from '@/lib/voiceSignal'

const INBOX_PATH = '/quests/inbox'
/** How long the panel follows a capture before leaving the rest to the Inbox. */
const WATCH_LIMIT_MS = 3 * 60 * 1000
const SHOWN_MS = 6000

export type Panel =
  | { phase: 'idle' }
  | { phase: 'starting' }
  | { phase: 'recording'; started: number }
  | { phase: 'sending' }
  | { phase: 'working'; capture: Capture }
  | { phase: 'done'; text: string; tone: 'good' | 'warn' | 'bad' }

/** The panel's phase as others follow it (`voiceSignal`): Home's sphere listens to this. */
export function signalFor(panel: Panel): VoicePhase {
  if (panel.phase === 'starting' || panel.phase === 'recording') return 'listening'
  if (panel.phase === 'sending' || panel.phase === 'working') return 'thinking'
  if (panel.phase === 'done') return panel.tone
  return 'idle'
}

/**
 * The header's mic, on every page: tap to start, tap again to send (Esc cancels). The recording
 * becomes 16 kHz WAV in the browser and goes to the Inbox, where the local speech server turns
 * it into text and Atlas splits it into items. A panel floats under the header while it listens
 * and until the items are ready, so nothing on the page moves. With `inOrb` the orb is the button
 * (a phone), and this only listens and shows the panel.
 */
export function VoiceButton({ inOrb = false }: { inOrb?: boolean }) {
  const { pathname } = useLocation()
  const reduced = useReducedMotion() === true
  const [panel, setPanel] = useState<Panel>({ phase: 'idle' })
  const [now, setNow] = useState(() => Date.now())
  const [level, setLevel] = useState(0)
  const recording = useRef<VoiceRecording | null>(null)
  const watchStarted = useRef(0)

  const finish = useCallback((text: string, tone: 'good' | 'warn' | 'bad') => {
    setPanel({ phase: 'done', text, tone })
  }, [])

  const send = useCallback(async () => {
    const current = recording.current
    if (current === null) return
    recording.current = null
    setPanel({ phase: 'sending' })
    try {
      const { wav, seconds } = await toSpeechWav(await current.stop())
      if (seconds < 0.5) {
        finish('That was too short to hear anything.', 'warn')
        return
      }
      const capture = await createVoiceCapture(wav, seconds)
      notifyInboxChanged()
      watchStarted.current = Date.now()
      setPanel({ phase: 'working', capture })
    } catch {
      finish("Couldn't send the recording. Try again.", 'bad')
    }
  }, [finish])

  const cancel = useCallback(() => {
    recording.current?.cancel()
    recording.current = null
    setPanel({ phase: 'idle' })
  }, [])

  async function start() {
    const blocker = voiceBlocker({
      isSecureContext: window.isSecureContext,
      hasMediaDevices: navigator.mediaDevices?.getUserMedia !== undefined,
      hasRecorder: typeof MediaRecorder !== 'undefined',
    })
    if (blocker !== null) {
      finish(VOICE_PROBLEMS[blocker], 'bad')
      return
    }
    setPanel({ phase: 'starting' })
    // The models load while you speak; if that fails, the capture itself says so.
    void warmCapture().catch(() => undefined)
    try {
      recording.current = await VoiceRecording.start()
      setNow(Date.now())
      setPanel({ phase: 'recording', started: Date.now() })
    } catch (caught) {
      finish(VOICE_PROBLEMS[problemFromError(caught)], 'bad')
    }
  }

  function onMic() {
    if (panel.phase === 'recording') void send()
    else if (panel.phase === 'idle' || panel.phase === 'done') void start()
  }

  // While listening: the clock, the level meter, the five-minute stop, and Esc / Enter.
  useEffect(() => {
    if (panel.phase !== 'recording') return
    let frame = 0
    const tick = () => {
      setNow(Date.now())
      setLevel(recording.current?.level() ?? 0)
      if (Date.now() - panel.started >= MAX_RECORDING_MS) void send()
      else frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel()
      if (event.key === 'Enter') {
        event.preventDefault()
        void send()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('keydown', onKey)
    }
  }, [panel, send, cancel])

  // After sending: follow the capture until it is split, kept for later, or failed.
  useEffect(() => {
    if (panel.phase !== 'working') return
    const timer = window.setTimeout(
      async () => {
        try {
          const next = await getCapture(panel.capture.id)
          if (isRunning(next) && Date.now() - watchStarted.current < WATCH_LIMIT_MS) {
            setPanel({ phase: 'working', capture: next })
            return
          }
          notifyInboxChanged()
          if (isRunning(next)) finish('Still working on it. It will be in the Inbox.', 'warn')
          else {
            const outcome = voiceOutcome(next)
            finish(outcome.text, outcome.tone)
          }
        } catch {
          finish('Sent. It will be in the Inbox.', 'warn')
        }
      },
      watchDelay(Date.now() - watchStarted.current),
    )
    return () => window.clearTimeout(timer)
  }, [panel, finish])

  useEffect(() => {
    if (panel.phase !== 'done') return
    const timer = window.setTimeout(() => setPanel({ phase: 'idle' }), SHOWN_MS)
    return () => window.clearTimeout(timer)
  }, [panel])

  useEffect(() => () => recording.current?.cancel(), [])

  // Let the rest of the page follow along, and start or send from elsewhere (Home's sphere).
  useEffect(() => {
    setVoicePhase(signalFor(panel))
  }, [panel])
  useEffect(() => {
    setVoiceLevelSource(() => recording.current?.level() ?? 0)
    setVoiceSpectrumSource((into) => recording.current?.spectrum(into))
    return () => {
      setVoiceLevelSource(null)
      setVoiceSpectrumSource(null)
      setVoicePhase('idle')
    }
  }, [])
  const onMicRef = useRef(onMic)
  onMicRef.current = onMic
  useEffect(() => {
    const toggle = () => onMicRef.current()
    window.addEventListener(VOICE_TOGGLE_EVENT, toggle)
    return () => window.removeEventListener(VOICE_TOGGLE_EVENT, toggle)
  }, [])

  const listening = panel.phase === 'recording'
  const busy = panel.phase === 'starting' || panel.phase === 'sending'

  return (
    <>
      {!inOrb && (
        <button
          type="button"
          onClick={onMic}
          disabled={busy}
          aria-pressed={listening}
          aria-label={listening ? 'Stop and send' : 'Speak to Atlas'}
          title={listening ? 'Stop and send (Enter)' : 'Speak to Atlas'}
          className={cn(
            'voice-pill press inline-flex h-9 min-w-9 items-center justify-center gap-2 rounded-full px-2.5 text-sm font-semibold hover:brightness-110 focus-visible:outline-none disabled:opacity-70 md:min-w-24 md:px-3.5',
            listening && 'voice-pill-listening',
          )}
        >
          {busy ? (
            <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden />
          ) : listening ? (
            <Square className="size-3.5 fill-current" aria-hidden />
          ) : (
            <Mic className="size-4" aria-hidden />
          )}
          <span className="sr-only md:not-sr-only">{listening ? 'Send' : 'Speak'}</span>
        </button>
      )}

      <div
        aria-live="polite"
        className={cn(
          'pointer-events-none fixed inset-x-0 top-[4.75rem] z-40 flex justify-center px-4',
          // Home's header has nothing in its middle, so there the bar covers nothing at all.
          pathname === '/' && 'md:top-2.5',
        )}
      >
        <AnimatePresence>
          {panel.phase !== 'idle' && panel.phase !== 'starting' && (
            <motion.div
              key="bar"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.97 }}
              transition={reduced ? FADE : SPRING_SOFT}
              className="voice-bar pointer-events-auto flex min-h-12 max-w-lg items-center gap-3 rounded-full py-1.5 pr-1.5 pl-4 text-sm text-ink"
            >
              {panel.phase === 'recording' && (
                <>
                  <Waveform level={level} />
                  <span className="font-medium">Listening</span>
                  <span className="w-9 text-muted tabular-nums">
                    {elapsedLabel(now - panel.started)}
                  </span>
                  <Button size="sm" variant="ghost" onClick={cancel} aria-label="Cancel recording">
                    Cancel
                  </Button>
                  <button
                    type="button"
                    onClick={() => void send()}
                    className="voice-pill press inline-flex h-9 items-center rounded-full px-4 font-semibold hover:brightness-110 focus-visible:outline-none"
                  >
                    Send
                  </button>
                </>
              )}
              {(panel.phase === 'sending' || panel.phase === 'working') && (
                <>
                  <LoaderCircle
                    className="voice-ink size-4 shrink-0 motion-safe:animate-spin"
                    aria-hidden
                  />
                  <span className="shrink-0 pr-3">
                    {panel.phase === 'sending' ? 'Sending…' : runningLabel(panel.capture)}
                  </span>
                  {panel.phase === 'working' && panel.capture.transcript_raw !== '' && (
                    <span className="min-w-0 truncate pr-3 text-muted">
                      {panel.capture.transcript_raw}
                    </span>
                  )}
                </>
              )}
              {panel.phase === 'done' && (
                <>
                  <Outcome tone={panel.tone} />
                  <span>{panel.text}</span>
                  {pathname !== INBOX_PATH && panel.tone !== 'bad' && (
                    <Link
                      to={INBOX_PATH}
                      onClick={() => setPanel({ phase: 'idle' })}
                      className="shrink-0 font-medium text-accent hover:underline"
                    >
                      Review in Inbox
                    </Link>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Dismiss"
                    onClick={() => setPanel({ phase: 'idle' })}
                  >
                    <X className="size-4" aria-hidden />
                  </Button>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  )
}

/** How it went: the icon carries the colour, the words stay in ink. */
function Outcome({ tone }: { tone: 'good' | 'warn' | 'bad' }) {
  if (tone === 'good') return <CircleCheck className="size-4 shrink-0 text-done" aria-hidden />
  return (
    <CircleAlert
      className={cn('size-4 shrink-0', tone === 'warn' ? 'text-warn' : 'text-bad')}
      aria-hidden
    />
  )
}

/** The orb player's five bars, in the listening colour: they rise with your voice, so you can
 * see the mic is hearing you. */
function Waveform({ level }: { level: number }) {
  return (
    <span className="flex h-4 shrink-0 items-center gap-[3px]" aria-hidden>
      {[0.55, 0.8, 1, 0.8, 0.55].map((reach, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed bars, never reordered
          key={i}
          className="voice-ink h-full w-[2px] rounded-full bg-current transition-transform duration-75"
          style={{ transform: `scaleY(${0.3 + 0.7 * Math.min(1, level * reach)})` }}
        />
      ))}
    </span>
  )
}
