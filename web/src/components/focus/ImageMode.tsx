import { Clock, ImagePlus, Trash2 } from 'lucide-react'
import { type ChangeEvent, useEffect, useId, useState } from 'react'

import { useMinute } from '@/components/focus/ClockMode'
import { SCENES, Scene, type SceneId } from '@/components/focus/scenes'
import { clockFace, type FocusModeProps, readFocusPref, writeFocusPref } from '@/lib/focus'
import { clearOwnImage, loadOwnImage, prepareImage, saveOwnImage } from '@/lib/focusImageStore'
import { cn } from '@/lib/utils'

type Choice = SceneId | 'own'

function storedChoice(): Choice {
  const value = readFocusPref('image')
  if (value === 'own' || SCENES.some((scene) => scene.id === value)) return value as Choice
  return 'dusk'
}

const chip =
  'inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'

function TimeOverlay() {
  const face = clockFace(useMinute())
  return (
    <p className="font-extralight leading-none tracking-tight text-white tabular-nums text-[clamp(4rem,16vw,11rem)] [text-shadow:0_2px_24px_rgb(0_0_0/0.35)]">
      {face.time}
      {face.period !== null && <span className="ml-2 text-[0.25em]">{face.period}</span>}
    </p>
  )
}

/**
 * Focus → Image: one calm picture over the whole screen. Three built-in scenes, or your own
 * photo, kept in this browser only. The time can sit on top. The picker fades with the controls.
 */
export function ImageMode({ active, controlsVisible }: FocusModeProps) {
  const inputId = useId()
  const [choice, setChoice] = useState<Choice>(storedChoice)
  const [ownUrl, setOwnUrl] = useState<string | null>(null)
  const [showTime, setShowTime] = useState(() => readFocusPref('image-time') === 'on')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    let url: string | null = null
    void loadOwnImage().then((blob) => {
      if (cancelled || blob === null) return
      url = URL.createObjectURL(blob)
      setOwnUrl(url)
    })
    return () => {
      cancelled = true
      if (url !== null) URL.revokeObjectURL(url)
    }
  }, [])

  function choose(next: Choice) {
    setChoice(next)
    writeFocusPref('image', next)
  }

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(null)
    try {
      const image = await prepareImage(file)
      await saveOwnImage(image)
      setOwnUrl((before) => {
        if (before !== null) URL.revokeObjectURL(before)
        return URL.createObjectURL(image)
      })
      choose('own')
    } catch {
      setError('Couldn’t use that image. Try a JPEG or PNG.')
    }
  }

  async function removeOwn() {
    await clearOwnImage().catch(() => undefined)
    setOwnUrl((before) => {
      if (before !== null) URL.revokeObjectURL(before)
      return null
    })
    choose('dusk')
  }

  function toggleTime() {
    setShowTime((on) => {
      writeFocusPref('image-time', on ? 'off' : 'on')
      return !on
    })
  }

  const showing: Choice = choice === 'own' && ownUrl === null ? 'dusk' : choice

  return (
    <>
      <div className="absolute inset-0 -z-10 bg-black">
        {showing === 'own' && ownUrl !== null ? (
          <img src={ownUrl} alt="" className="size-full object-cover" />
        ) : (
          <Scene id={showing as SceneId} />
        )}
      </div>
      <div className="flex flex-1 items-center justify-center">{showTime && <TimeOverlay />}</div>
      <div
        className={cn(
          'flex flex-col items-center gap-2 motion-safe:transition-opacity motion-safe:duration-500',
          controlsVisible && active ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      >
        {error !== null && (
          <p role="alert" className="rounded-full bg-surface/90 px-3 py-1 text-sm text-bad">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-1 rounded-3xl border border-line bg-surface/80 p-1 backdrop-blur-md">
          {SCENES.map((scene) => (
            <button
              key={scene.id}
              type="button"
              aria-pressed={showing === scene.id}
              className={cn(
                chip,
                showing === scene.id ? 'bg-accent text-on-accent' : 'text-muted hover:text-ink',
              )}
              onClick={() => choose(scene.id)}
            >
              {scene.label}
            </button>
          ))}
          {ownUrl !== null && (
            <button
              type="button"
              aria-pressed={showing === 'own'}
              className={cn(
                chip,
                showing === 'own' ? 'bg-accent text-on-accent' : 'text-muted hover:text-ink',
              )}
              onClick={() => choose('own')}
            >
              Yours
            </button>
          )}
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          <label htmlFor={inputId} className={cn(chip, 'text-muted hover:text-ink')}>
            <ImagePlus className="size-4" aria-hidden />
            {ownUrl === null ? 'Use your own' : 'Replace'}
          </label>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(event) => void onPick(event)}
          />
          {ownUrl !== null && (
            <button
              type="button"
              className={cn(chip, 'text-muted hover:text-ink')}
              aria-label="Remove your image"
              onClick={() => void removeOwn()}
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          )}
          <button
            type="button"
            aria-pressed={showTime}
            className={cn(chip, showTime ? 'text-accent' : 'text-muted hover:text-ink')}
            onClick={toggleTime}
          >
            <Clock className="size-4" aria-hidden />
            Show the time
          </button>
        </div>
      </div>
    </>
  )
}
