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
import { type CSSProperties, useEffect, useState } from 'react'

import { Glass } from '@/components/glass/Glass'
import { MorphPill } from '@/components/glass/MorphPill'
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

/** The wave's bars: how high each one reaches (0.25 to 1) and when it starts, fixed so it is calm. */
const WAVE = Array.from({ length: 36 }, (_, index) => ({
  id: index,
  peak: 0.3 + 0.7 * Math.abs(Math.sin(index * 0.55) * Math.cos(index * 0.21)),
  lag: (index * 7) % 11,
}))
/** Seconds a bar takes to rise: rain patters, waves roll in slowly. */
const PACE: Record<AmbientSound, number> = { rain: 0.7, waves: 3.6, brown: 1.9, white: 1.1 }

/** A drawn wave that moves at the pace of the sound; it doesn't measure it. */
function Wave({ sound, playing }: { sound: AmbientSound; playing: boolean }) {
  const pace = PACE[sound]
  return (
    <div
      aria-hidden
      data-playing={playing}
      className="focus-wave flex h-20 w-full items-center justify-between md:h-24 low:hidden"
      style={{ '--pace': `${pace}s` } as CSSProperties}
    >
      {WAVE.map((bar) => (
        <span
          key={bar.id}
          className="h-full w-1 rounded-full max-sm:even:hidden"
          style={
            {
              '--peak': bar.peak.toFixed(2),
              '--delay': `${(-bar.lag * pace * 0.31).toFixed(2)}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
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
    <div className="focus-rise flex w-full max-w-xl flex-col items-center gap-5 low:gap-3">
      <Glass
        variant="panel"
        radius={32}
        className="relative flex w-full flex-col gap-7 rounded-card p-6 md:p-8 low:gap-3 low:p-5"
      >
        <Wave sound={sound} playing={playing} />
        <div className="flex items-center gap-5">
          <button
            type="button"
            className="hero-play inline-flex size-[4.5rem] shrink-0 items-center justify-center rounded-full text-white focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:outline-none"
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={() => (playing ? stopSound() : playSound(sound))}
          >
            {playing ? (
              <Pause className="size-7 fill-current" aria-hidden />
            ) : (
              <Play className="size-7 translate-x-0.5 fill-current" aria-hidden />
            )}
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-3xl font-semibold tracking-tight text-ink">
              {soundLabel(sound)}
            </p>
            <p className="text-sm text-muted" aria-live="polite">
              {playing ? 'Playing' : 'Paused'}
            </p>
          </div>
        </div>
        <label className="flex w-full items-center gap-3 text-muted">
          <Volume1 className="size-5 shrink-0" aria-hidden />
          <span className="sr-only">Volume</span>
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.05}
            value={volume}
            onChange={(event) => changeVolume(Number(event.target.value))}
            className="focus-range min-w-0 flex-1"
            style={{ '--fill': `${((volume - 0.05) / 0.95) * 100}%` } as CSSProperties}
          />
          <Volume2 className="size-5 shrink-0" aria-hidden />
        </label>
      </Glass>

      <Glass
        as="fieldset"
        variant="panel"
        radius={32}
        className="relative grid w-full grid-cols-4 gap-1 rounded-card p-2"
      >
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
                'press relative flex min-w-0 flex-col items-center gap-2 rounded-tile px-1 py-4 text-xs low:py-2 font-medium sm:text-sm focus-visible:outline-none',
                selected ? 'text-[var(--pill-ink)]' : 'text-muted hover:text-ink',
              )}
              onClick={() => playSound(option.id)}
            >
              {selected && <MorphPill layoutId="focus-sound" />}
              <Icon className="relative size-6" aria-hidden />
              <span className="relative">{option.label}</span>
            </button>
          )
        })}
      </Glass>
    </div>
  )
}
