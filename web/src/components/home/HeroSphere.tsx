import { AudioLines, ChevronDown, Mic, Pause, Play } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'

import { LESS_MOTION_QUERY } from '@/components/home/FieldOfView'
import type { SphereFrame } from '@/components/home/PointSphere'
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
import {
  audioInputs,
  DOCK_SCALE,
  dockProgress,
  inputAudio,
  SpectrumFollower,
  SphereListener,
  type SphereMode,
  type SphereSource,
  shareAudio,
  sphereMotion,
  sphereTones,
  useSphereSettings,
  writeSphereSettings,
} from '@/lib/homeSphere'
import { SPECTRUM_BANDS } from '@/lib/spectrum'
import { cn } from '@/lib/utils'
import { useVoicePhase, type VoicePhase, voiceSpectrum } from '@/lib/voiceSignal'

/** The three.js drawing loads after the page, in its own chunk. */
const PointSphere = lazy(() => import('@/components/home/PointSphere'))

/** No sound: every band at rest. */
const quiet = new Float32Array(SPECTRUM_BANDS)
/** Wide screens: the sphere floats behind the cards as you scroll. Narrower: it scrolls away. */
const FLOAT_QUERY = '(min-width: 64rem)'
/** Docked, the sphere keeps this far from the right edge, clear of the focus tools. */
const DOCK_RIGHT = 120

const PHASE_TEXT: Record<VoicePhase, string> = {
  idle: 'Press Speak to talk',
  listening: 'Listening… tap to send',
  thinking: 'Working on it…',
  good: 'Done. It’s in the Inbox',
  warn: 'Kept in the Inbox',
  bad: 'That didn’t work',
}

function useMedia(query: string): boolean {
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

/** A theme token's colour now; read again when the theme changes. */
function useTokenReader(): (name: string) => string {
  const cache = useRef(new Map<string, string>())
  useEffect(() => {
    const observer = new MutationObserver(() => cache.current.clear())
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return useCallback((name: string) => {
    let value = cache.current.get(name)
    if (value === undefined) {
      value = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'
      cache.current.set(name, value)
    }
    return value
  }, [])
}

function storedSound(): AmbientSound {
  const value = readFocusPref('sound')
  return AMBIENT_SOUNDS.find((sound) => sound.id === value)?.id ?? 'rain'
}

/**
 * Home's point sphere, on the right of the hero. In Music it breathes and turns, and pulses
 * with the sound you pick (Atlas's own sounds, an input on this computer, or a tab or screen).
 * In Voice it waits more calmly in cyan: tap it to talk, and it ripples with your voice, swirls
 * violet while Atlas works on it, then turns green, amber or red with the answer. On a wide
 * screen it stays behind the cards as you scroll, a little smaller and further right.
 */
export function HeroSphere() {
  const settings = useSphereSettings()
  const phase = useVoicePhase()
  const floating = useMedia(FLOAT_QUERY)
  const still = useMedia(LESS_MOTION_QUERY)
  const hidden = useDocumentHidden()
  const token = useTokenReader()
  const slot = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const listener = useRef<SphereListener | null>(null)
  const docked = useRef(false)
  const voiceRaw = useRef(new Float32Array(SPECTRUM_BANDS))
  const voiceFollower = useRef(new SpectrumFollower())
  const voiceLast = useRef(0)
  const [inView, setInView] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [sound, setSound] = useState(storedSound)
  const [sourceName, setSourceName] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // One way to talk: the header's Speak. While it listens or answers, the sphere takes its
  // voice look; the rest of the time it follows music.
  const mode: SphereMode = phase === 'idle' ? 'music' : 'voice'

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

  // Narrow screens: draw only while the sphere is on screen.
  useEffect(() => {
    const element = slot.current
    if (floating || element === null || typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting))
    observer.observe(element)
    return () => observer.disconnect()
  }, [floating])

  // Wide screens: the layer is fixed over the slot's place and glides to its dock as you scroll.
  useEffect(() => {
    const element = layer.current
    const place = slot.current
    if (!floating || element === null || place === null) return
    let frame = 0
    let base = { left: 0, top: 0, size: 0 }
    const measure = () => {
      const rect = place.getBoundingClientRect()
      base = { left: rect.left + window.scrollX, top: rect.top + window.scrollY, size: rect.width }
      element.style.left = `${base.left}px`
      element.style.top = `${base.top}px`
      element.style.width = `${base.size}px`
      element.style.height = `${base.size}px`
    }
    const apply = () => {
      frame = 0
      const p = dockProgress(window.scrollY, still)
      docked.current = p > 0.9
      const endX = window.innerWidth - DOCK_RIGHT - (base.size * DOCK_SCALE) / 2
      const endY = window.innerHeight / 2
      const x = p * (endX - (base.left + base.size / 2))
      const y = p * (endY - (base.top + base.size / 2)) - (1 - p) * window.scrollY
      const scale = 1 - p * (1 - DOCK_SCALE)
      element.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`
      element.style.opacity = String(1 - p * 0.15)
    }
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(apply)
    }
    const onResize = () => {
      measure()
      apply()
    }
    measure()
    apply()
    // The hero can settle after fonts or cards load: follow the page's size too.
    const sized = new ResizeObserver(onResize)
    sized.observe(document.body)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)
    return () => {
      sized.disconnect()
      window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      element.style.cssText = ''
    }
  }, [floating, still])

  const read = useCallback(
    (now: number): SphereFrame => {
      const [core, edge] = sphereTones(mode, phase)
      const motion = sphereMotion(mode, phase)
      let spectrum: ArrayLike<number> = quiet
      if (mode === 'music') spectrum = listener.current?.read(now) ?? quiet
      else if (voiceSpectrum(voiceRaw.current)) {
        const elapsed = voiceLast.current === 0 ? 16 : Math.min(100, now - voiceLast.current)
        voiceLast.current = now
        spectrum = voiceFollower.current.follow(voiceRaw.current, elapsed)
      } else {
        voiceLast.current = 0
        voiceFollower.current.reset()
      }
      let reacting = motion.swirl > 0
      for (let i = 0; i < spectrum.length && !reacting; i++) reacting = spectrum[i] > 0.02
      return {
        spectrum,
        tones: [token(core), token(edge)],
        ...motion,
        slow: docked.current && !reacting,
      }
    },
    [mode, phase, token],
  )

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
  const soundLabel = AMBIENT_SOUNDS.find((option) => option.id === sound)?.label ?? 'Rain'
  const nowLabel =
    settings.source === 'atlas' ? soundLabel : (sourceName ?? sourceLabel(settings.source))

  return (
    <div className="flex flex-col items-center">
      <div
        ref={slot}
        className="relative aspect-square w-[120px] md:w-[200px] lg:w-full lg:max-w-[340px]"
      >
        <div
          ref={layer}
          className={cn(
            floating
              ? 'pointer-events-none fixed -z-5 origin-center will-change-transform'
              : 'absolute inset-0',
          )}
        >
          <Suspense fallback={null}>
            <PointSphere read={read} paused={paused} gentle={still} className="size-full" />
          </Suspense>
        </div>

        {/* The player hugs the sphere's lower edge. While Speak is on it says what Atlas is
            doing instead. It keeps one width, so nothing around it moves. */}
        <div className="squircle-shell absolute top-[88%] left-1/2 flex -translate-x-1/2 items-center gap-1 bg-raised/70 shadow-sm backdrop-blur-md [--pad:0.25rem] [--tile:2rem]">
          {mode === 'music' ? (
            <>
              <button
                type="button"
                onClick={toggle}
                aria-label={playing ? 'Stop' : `Play ${nowLabel}`}
                className="squircle inline-flex size-8 shrink-0 items-center justify-center bg-accent text-on-accent hover:brightness-110 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                {playing ? (
                  <Pause className="size-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="size-3.5 fill-current" aria-hidden />
                )}
              </button>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Sound: ${nowLabel}`}
                    className="squircle inline-flex h-8 w-8 min-w-0 items-center justify-center gap-1 text-sm text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none md:w-32 md:justify-between md:px-2"
                  >
                    <AudioLines className="size-3.5 shrink-0 md:hidden" aria-hidden />
                    <span className="hidden truncate md:inline">{nowLabel}</span>
                    <ChevronDown className="hidden size-3.5 shrink-0 md:block" aria-hidden />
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
            </>
          ) : (
            <p
              className="flex h-8 w-[4.5rem] items-center gap-1.5 truncate px-2 text-sm text-voice md:w-40"
              aria-live="polite"
            >
              <Mic className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{PHASE_TEXT[phase]}</span>
            </p>
          )}
        </div>
      </div>
      <p role="status" className="mt-3 h-5 text-xs text-bad">
        {problem}
      </p>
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

/** Pick which input the sphere follows: a microphone, or a loopback of what the computer plays. */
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
