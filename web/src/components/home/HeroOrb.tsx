import { ChevronDown, Mic, Pause, Play } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { LESS_MOTION_QUERY } from '@/components/home/FieldOfView'
import { GlassOrb, type OrbFrame } from '@/components/home/GlassOrb'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { readFocusPref, writeFocusPref } from '@/lib/focus'
import { AMBIENT_SOUNDS, type AmbientSound } from '@/lib/focusAudio'
import { loudness, ORB_RIBBONS, orbState, orbTones } from '@/lib/glassOrb'
import {
  audioInputs,
  inputAudio,
  SphereListener,
  type SphereSource,
  shareAudio,
  useSphereSettings,
  writeSphereSettings,
} from '@/lib/homeSphere'
import { cn } from '@/lib/utils'
import {
  toggleVoice,
  useVoicePhase,
  type VoicePhase,
  voiceLevel,
  voiceSpectrum,
} from '@/lib/voiceSignal'

const PHASE_TEXT: Record<VoicePhase, string> = {
  idle: 'Press Speak to talk',
  listening: 'Listening… tap to send',
  thinking: 'Working on it…',
  good: 'Done. It’s in the Inbox',
  warn: 'Kept in the Inbox',
  bad: 'That didn’t work',
}

/** The player's waveform: this many bars, each answering to one part of the sound. */
const BARS = [0, 1, 2, 1, 0] as const
const BAR_REST = 0.35

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
  )
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(query)
    const onChange = () => setMatches(list.matches)
    onChange()
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [query])
  return matches
}

function useDocumentHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.visibilityState === 'hidden')
  useEffect(() => {
    const onChange = () => setHidden(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return hidden
}

function storedSound(): AmbientSound {
  const value = readFocusPref('sound')
  return AMBIENT_SOUNDS.find((sound) => sound.id === value)?.id ?? 'white'
}

/**
 * Home's orb panel: a liquid glass orb (`GlassOrb`) with a small player under it. Resting, the
 * orb breathes slowly in muted slate-peach. Play a sound (Atlas's own, an input on this
 * computer, or a tab or screen) and it swells with the volume in warm amber-peach. While the
 * header's Speak listens it turns cyan-blue and quickens with your voice, then violet while
 * Atlas works and green, amber or red with the answer. Press the orb to start or send Speak.
 */
export function HeroOrb({ className }: { className?: string }) {
  const settings = useSphereSettings()
  const phase = useVoicePhase()
  const still = useMedia(LESS_MOTION_QUERY)
  const hidden = useDocumentHidden()
  const box = useRef<HTMLDivElement>(null)
  const bars = useRef<(HTMLSpanElement | null)[]>([])
  const listener = useRef<SphereListener | null>(null)
  const bands = useRef(new Float32Array(ORB_RIBBONS))
  const [inView, setInView] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [sound, setSound] = useState(storedSound)
  const [sourceName, setSourceName] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const state = orbState(playing, phase)

  listener.current ??= new SphereListener()
  useEffect(() => {
    const current = listener.current
    if (current === null) return
    current.onEnded = () => {
      setPlaying(false)
      setSourceName(null)
    }
    return () => current.stop()
  }, [])

  // Draw only while the orb is on screen.
  useEffect(() => {
    const element = box.current
    if (element === null || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const read = useCallback((): OrbFrame => {
    const into = bands.current
    let level = 0
    if (state === 'voice') {
      if (!voiceSpectrum(into)) into.fill(0)
      level = voiceLevel()
    } else {
      listener.current?.bands(into)
      level = loudness(listener.current?.level() ?? 0)
    }
    return { state, phase, tones: orbTones(state, phase), level, bands: into }
  }, [state, phase])

  // The waveform bars follow the same level and bands as the orb, written straight to the DOM.
  const onLevel = useCallback((level: number, parts: ArrayLike<number>) => {
    BARS.forEach((part, i) => {
      const bar = bars.current[i]
      if (!bar) return
      const height = BAR_REST + (1 - BAR_REST) * Math.min(1, level * 0.6 + (parts[part] ?? 0) * 0.9)
      bar.style.transform = `scaleY(${height.toFixed(3)})`
    })
  }, [])

  function playAtlas(next: AmbientSound) {
    const volume = Number(readFocusPref('volume')) || 0.5
    listener.current?.playAtlas(next, volume)
    setSound(next)
    writeFocusPref('sound', next)
    writeSphereSettings({ source: 'atlas' })
    setSourceName(null)
    setProblem(null)
    setPlaying(true)
  }

  async function follow(source: SphereSource, deviceId: string | null = settings.deviceId) {
    setProblem(null)
    try {
      const stream = source === 'share' ? await shareAudio() : await inputAudio(deviceId)
      listener.current?.listen(stream)
      const track = stream.getAudioTracks()[0]
      setSourceName(track?.label || (source === 'share' ? 'Shared audio' : 'Input'))
      writeSphereSettings(source === 'input' ? { source, deviceId } : { source })
      setPlaying(true)
    } catch (caught) {
      setPlaying(false)
      setProblem(
        caught instanceof Error && caught.message === 'no-audio'
          ? 'Nothing to hear: turn on “Share audio” when you pick.'
          : 'Couldn’t get that sound. Check the browser’s permission.',
      )
    }
  }

  function toggle() {
    if (playing) {
      listener.current?.stop()
      setPlaying(false)
      setSourceName(null)
      return
    }
    if (settings.source === 'atlas') playAtlas(sound)
    else void follow(settings.source)
  }

  const paused = hidden || !inView
  const soundLabel = AMBIENT_SOUNDS.find((option) => option.id === sound)?.label ?? 'White noise'
  const nowLabel =
    settings.source === 'atlas' ? soundLabel : (sourceName ?? sourceLabel(settings.source))
  const voice = phase !== 'idle'

  return (
    <div ref={box} className={cn('flex flex-col items-center justify-center gap-3', className)}>
      {/* The orb itself: press it to talk (or send what you said). */}
      <button
        type="button"
        onClick={toggleVoice}
        aria-label={phase === 'listening' ? 'Send what you said' : 'Talk to Atlas'}
        className="hero-orb relative aspect-square w-[min(100%,11.5rem)] shrink-0 rounded-full max-md:w-24 focus-visible:outline-none"
      >
        <GlassOrb
          read={read}
          paused={paused}
          still={still}
          onLevel={onLevel}
          className="absolute -inset-[12%] size-[124%] touch-none"
        />
      </button>

      {/* The player: play or pause, the sound, and a small live waveform. While Speak is on it
          says what Atlas is doing instead. It keeps one width, so nothing around it moves. */}
      <div className="flex min-w-0 flex-col items-center gap-3 max-md:flex-1 max-md:items-stretch">
        <div className="hero-pill flex h-11 w-[13.5rem] max-w-full items-center gap-1 rounded-full p-1.5">
          {voice ? (
            <p
              className="flex min-w-0 flex-1 items-center gap-2 px-2 text-sm text-voice"
              aria-live="polite"
            >
              <Mic className="size-4 shrink-0" aria-hidden />
              <span className="truncate">{PHASE_TEXT[phase]}</span>
            </p>
          ) : (
            <>
              <button
                type="button"
                onClick={toggle}
                aria-label={playing ? 'Pause' : `Play ${nowLabel}`}
                className="hero-play inline-flex size-8 shrink-0 items-center justify-center rounded-full text-white focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                {playing ? (
                  <Pause className="size-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="ml-0.5 size-3.5 fill-current" aria-hidden />
                )}
              </button>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Sound: ${nowLabel}`}
                    className="inline-flex h-8 min-w-0 flex-1 items-center gap-1 rounded-full px-2 text-sm text-ink/85 hover:bg-ink/10 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                  >
                    <span className="truncate">{nowLabel}</span>
                    <ChevronDown className="size-3.5 shrink-0 text-muted" aria-hidden />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {AMBIENT_SOUNDS.map((option) => (
                    <DropdownMenuItem key={option.id} onSelect={() => playAtlas(option.id)}>
                      {option.label}
                    </DropdownMenuItem>
                  ))}
                  <div className="my-1 h-px bg-line" />
                  <DropdownMenuItem onSelect={() => setPicking(true)}>An input…</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void follow('share')}>
                    A tab or screen…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <span aria-hidden className="mr-2 flex h-4 shrink-0 items-center gap-[3px]">
                {BARS.map((part, i) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: fixed bars, never reordered
                    key={i}
                    ref={(el) => {
                      bars.current[i] = el
                    }}
                    data-part={part}
                    className="hero-bar h-full w-[2px] rounded-full"
                    style={{ transform: `scaleY(${BAR_REST})` }}
                  />
                ))}
              </span>
            </>
          )}
        </div>
        <p role="status" className="-mt-1 min-h-4 text-xs text-bad">
          {problem}
        </p>
      </div>
      <InputDialog
        open={picking}
        onOpenChange={setPicking}
        onPick={(id) => {
          setPicking(false)
          void follow('input', id)
        }}
      />
    </div>
  )
}

function sourceLabel(source: SphereSource): string {
  return source === 'share' ? 'A tab or screen' : 'An input'
}

/** Pick which input the orb follows: a microphone, or a loopback of what the computer plays. */
function InputDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (deviceId: string) => void
}) {
  const [inputs, setInputs] = useState<{ id: string; label: string }[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setError(false)
    // Names only show once an input is allowed, so ask once, then let go of it.
    void inputAudio(null)
      .then(async (stream) => {
        for (const track of stream.getTracks()) track.stop()
        const found = await audioInputs()
        if (!cancelled) setInputs(found)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
    return () => {
      cancelled = true
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Follow an input</DialogTitle>
          <DialogDescription>
            To follow what your computer plays, pick a loopback: Stereo Mix on Windows, “Monitor of
            …” on Linux, or a virtual cable such as BlackHole on a Mac. Sound is only measured here,
            never recorded.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-bad">
            Atlas can’t use audio inputs. Allow it in the browser’s site settings.
          </p>
        ) : inputs === null ? (
          <p className="text-sm text-muted">Looking for inputs…</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {inputs.map((input) => (
              <li key={input.id}>
                <button
                  type="button"
                  onClick={() => onPick(input.id)}
                  className="flex min-h-10 w-full items-center rounded-lg px-3 text-left text-sm text-ink hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  {input.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
