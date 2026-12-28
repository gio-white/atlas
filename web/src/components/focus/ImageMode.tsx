import { Check, Clock, ImagePlus, Trash2 } from 'lucide-react'
import { type ChangeEvent, useEffect, useId, useState } from 'react'

import { ClockDigits } from '@/components/clock/ClockDigits'
import { useMinute } from '@/components/focus/ClockMode'
import { SCENES, Scene, type SceneId } from '@/components/focus/scenes'
import { Glass } from '@/components/glass/Glass'
import { clockFace, type FocusModeProps, readFocusPref, writeFocusPref } from '@/lib/focus'
import { clearOwnImage, loadOwnImage, prepareImage, saveOwnImage } from '@/lib/focusImageStore'
import { cn } from '@/lib/utils'

type Choice = SceneId | 'own'

function storedChoice(): Choice {
  const value = readFocusPref('image')
  if (value === 'own' || SCENES.some((scene) => scene.id === value)) return value as Choice
  return 'dusk'
}

const action =
  'press inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-2xl px-3 text-sm font-medium whitespace-nowrap focus-visible:outline-none focus-within:outline-none'

function TimeOverlay() {
  const face = clockFace(useMinute())
  return (
    <div className="focus-rise flex flex-col items-center gap-5 md:gap-7">
      <ClockDigits
        as="time"
        tone="image"
        value={face.time}
        className="text-[clamp(3rem,min(20vw,34vh),12rem)]"
      />
      <p className="font-display text-xl font-medium text-white/90 [text-shadow:0_1px_12px_rgb(0_0_0/0.5)]">
        {face.date}
      </p>
    </div>
  )
}

/**
 * Focus → Image: one calm picture over the whole screen. Three built-in scenes, or your own
 * photo, kept in this browser only. The time can sit on top. The picker, a glass tray with a small
 * view of each picture, fades with the controls.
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

  const pictures: { id: Choice; label: string }[] = [
    ...SCENES,
    ...(ownUrl === null ? [] : [{ id: 'own' as const, label: 'Yours' }]),
  ]
  const picture = (id: Choice) =>
    id === 'own' ? (
      <img src={ownUrl ?? ''} alt="" className="size-full object-cover" />
    ) : (
      <Scene id={id} />
    )

  return (
    <>
      <div className="absolute inset-0 -z-10 bg-black">
        <div key={showing} className="focus-scene size-full">
          {picture(showing)}
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center">{showTime && <TimeOverlay />}</div>
      <div
        className={cn(
          'flex max-w-full flex-col items-center gap-2 motion-safe:transition-opacity motion-safe:duration-500',
          controlsVisible && active ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      >
        {error !== null && (
          <p role="alert" className="rounded-full bg-surface/90 px-3 py-1 text-sm text-bad">
            {error}
          </p>
        )}
        {/* Concentric corners: 16px tiles in 8px of padding, so the tray's corners are 24px. */}
        <Glass
          variant="panel"
          radius={24}
          className="relative flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-3xl p-2"
        >
          <fieldset className="flex gap-2">
            <legend className="sr-only">Picture</legend>
            {pictures.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={showing === id}
                onClick={() => choose(id)}
                className={cn(
                  'press relative h-14 w-[4.75rem] overflow-hidden rounded-2xl focus-visible:outline-none',
                  showing === id
                    ? 'ring-2 ring-accent ring-inset'
                    : 'opacity-75 transition-opacity hover:opacity-100 focus-visible:opacity-100',
                )}
              >
                <span aria-hidden className="absolute inset-0 -z-10">
                  {picture(id)}
                </span>
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-2.5 pt-3 pb-1.5 text-left text-2xs font-medium text-white">
                  {label}
                </span>
                {showing === id && (
                  <Check
                    className="absolute top-1.5 right-1.5 size-4 rounded-full bg-accent p-0.5 text-on-accent"
                    strokeWidth={4}
                    aria-hidden
                  />
                )}
              </button>
            ))}
          </fieldset>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-pressed={showTime}
              className={cn(
                action,
                showTime
                  ? 'glass-pill text-[var(--pill-ink)]'
                  : 'text-muted hover:bg-[var(--quiet-fill)] hover:text-ink',
              )}
              onClick={toggleTime}
            >
              <Clock className="size-4" aria-hidden />
              Show the time
            </button>
            <label
              htmlFor={inputId}
              className={cn(action, 'text-muted hover:bg-[var(--quiet-fill)] hover:text-ink')}
            >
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
                className={cn(action, 'text-muted hover:bg-[var(--quiet-fill)] hover:text-ink')}
                aria-label="Remove your image"
                title="Remove your image"
                onClick={() => void removeOwn()}
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            )}
          </div>
        </Glass>
      </div>
    </>
  )
}
