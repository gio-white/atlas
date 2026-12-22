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
import { useEffect, useState } from 'react'

import type { FocusModeProps } from '@/lib/focus'
import { AMBIENT_SOUNDS, type AmbientSound } from '@/lib/focusAudio'
import {
  playSound,
  setSoundVolume,
  soundLabel,
  stopSound,
  stopUnlessFloating,
  storedVolume,
  useOrbPlayer,
} from '@/lib/orbPlayer'
import { cn } from '@/lib/utils'

const ICONS: Record<AmbientSound, LucideIcon> = {
  rain: CloudRain,
  waves: Waves,
  brown: Wind,
  white: AudioWaveform,
}

/**
 * Focus → Music: a few ambient sounds made in the browser (rain, waves, deep noise, white
 * noise), one at a time, with a volume. It is the orb's player, so it
 * keeps playing under the other tools and, with the orb on every page, after you leave Focus.
 */
export function MusicMode(_: FocusModeProps) {
  const { playing: active, sound, sourceName } = useOrbPlayer()
  // Following an input or a tab is the orb's own business; Music only has Atlas's sounds.
  const playing = active && sourceName === null
  const [volume, setVolume] = useState(storedVolume)

  useEffect(() => stopUnlessFloating, [])

  function changeVolume(next: number) {
    setVolume(next)
    setSoundVolume(next)
  }

  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-8 text-center">
      <div className="flex flex-col items-center gap-3">
        <p className="text-sm font-medium tracking-wide text-muted uppercase" aria-live="polite">
          {playing ? 'Playing' : 'Paused'}
        </p>
        <p className="font-display text-[36px] font-light tracking-tight text-ink md:text-[60px]">
          {soundLabel(sound)}
        </p>
      </div>

      <button
        type="button"
        className="inline-flex size-20 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:outline-none"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => (playing ? stopSound() : playSound(sound))}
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
              onClick={() => playSound(option.id)}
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
