import {
  AudioWaveform,
  CloudRain,
  type LucideIcon,
  Pause,
  Play,
  Volume1,
  Volume2,
  Waves,
  Wind,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { FocusModeProps } from '@/lib/focus'
import { readFocusPref, writeFocusPref } from '@/lib/focus'
import { AMBIENT_SOUNDS, AmbientPlayer, type AmbientSound } from '@/lib/focusAudio'
import { cn } from '@/lib/utils'

const ICONS: Record<AmbientSound, LucideIcon> = {
  rain: CloudRain,
  waves: Waves,
  brown: Wind,
  white: AudioWaveform,
}

function storedSound(): AmbientSound {
  const value = readFocusPref('sound')
  return AMBIENT_SOUNDS.find((sound) => sound.id === value)?.id ?? 'rain'
}

function storedVolume(): number {
  const value = Number(readFocusPref('volume'))
  return Number.isFinite(value) && value > 0 && value <= 1 ? value : 0.5
}

/**
 * Focus → Music: a few ambient sounds made in the browser (rain, waves, deep noise, white
 * noise), one at a time, with a volume. It keeps playing under the other tools and stops when
 * you leave Focus.
 */
export function MusicMode(_: FocusModeProps) {
  const player = useRef<AmbientPlayer | null>(null)
  const [sound, setSound] = useState(storedSound)
  const [volume, setVolume] = useState(storedVolume)
  const [playing, setPlaying] = useState(false)

  useEffect(() => () => player.current?.stop(), [])

  function play(next: AmbientSound) {
    player.current ??= new AmbientPlayer()
    player.current.play(next, volume)
    setSound(next)
    writeFocusPref('sound', next)
    setPlaying(true)
  }

  function pause() {
    player.current?.stop()
    setPlaying(false)
  }

  function changeVolume(next: number) {
    setVolume(next)
    writeFocusPref('volume', String(next))
    player.current?.setVolume(next)
  }

  const current = AMBIENT_SOUNDS.find((option) => option.id === sound)

  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-8 text-center">
      <div className="flex flex-col items-center gap-3">
        <p className="text-sm font-medium tracking-wide text-muted uppercase" aria-live="polite">
          {playing ? 'Playing' : 'Paused'}
        </p>
        <p className="font-display text-[36px] font-light tracking-tight text-ink md:text-[60px]">
          {current?.label}
        </p>
      </div>

      <button
        type="button"
        className="inline-flex size-20 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:outline-none"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => (playing ? pause() : play(sound))}
      >
        {playing ? (
          <Pause className="size-8" aria-hidden />
        ) : (
          <Play className="size-8 translate-x-0.5" aria-hidden />
        )}
      </button>

      <fieldset className="grid w-full grid-cols-2 gap-3 sm:grid-cols-4">
        <legend className="sr-only">Sound</legend>
        {AMBIENT_SOUNDS.map((option) => {
          const Icon = ICONS[option.id]
          const selected = option.id === sound
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={selected}
              className={cn(
                'flex flex-col items-center gap-2 rounded-2xl border px-3 py-4 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                selected
                  ? 'border-accent bg-surface text-ink'
                  : 'border-line text-muted hover:bg-surface hover:text-ink',
              )}
              onClick={() => play(option.id)}
            >
              <Icon className={cn('size-6', selected && 'text-accent')} aria-hidden />
              {option.label}
            </button>
          )
        })}
      </fieldset>

      <label className="flex w-full max-w-xs items-center gap-3 text-muted">
        <Volume1 className="size-5 shrink-0" aria-hidden />
        <span className="sr-only">Volume</span>
        <input
          type="range"
          min={0.05}
          max={1}
          step={0.05}
          value={volume}
          onChange={(event) => changeVolume(Number(event.target.value))}
          className="h-1 w-full accent-[var(--accent)]"
        />
        <Volume2 className="size-5 shrink-0" aria-hidden />
      </label>
    </div>
  )
}
