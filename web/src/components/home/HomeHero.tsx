import {
  AudioLines,
  Check,
  Clock,
  Image as ImageIcon,
  ImagePlus,
  type LucideIcon,
  Timer,
  Trash2,
} from 'lucide-react'
import { type ChangeEvent, useEffect, useId, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { useMinute } from '@/components/focus/ClockMode'
import { SCENES, Scene } from '@/components/focus/scenes'
import { enterFullscreen } from '@/components/focus/useFocusShell'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  clockFace,
  FOCUS_MODES,
  FOCUS_PATH,
  type FocusEntryState,
  type FocusModeId,
  readStoredFocusMode,
} from '@/lib/focus'
import { clearOwnImage, loadOwnImage, prepareImage, saveOwnImage } from '@/lib/focusImageStore'
import {
  type HeroBackground,
  lineOfTheDay,
  persistHeroBackground,
  readHeroBackground,
  shownBackground,
} from '@/lib/homeHero'
import { cn, todayIso } from '@/lib/utils'

const MODE_ICONS: Record<FocusModeId, LucideIcon> = {
  clock: Clock,
  timer: Timer,
  music: AudioLines,
  image: ImageIcon,
}

/** Your own Home photo as an object URL, loaded from this browser; null until there is one. */
function useOwnPhoto() {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    let made: string | null = null
    void loadOwnImage('home').then((blob) => {
      if (cancelled || blob === null) return
      made = URL.createObjectURL(blob)
      setUrl(made)
    })
    return () => {
      cancelled = true
      if (made !== null) URL.revokeObjectURL(made)
    }
  }, [])
  function replace(blob: Blob | null) {
    setUrl((before) => {
      if (before !== null) URL.revokeObjectURL(before)
      return blob === null ? null : URL.createObjectURL(blob)
    })
  }
  return { url, replace }
}

function BackgroundPicture({ shown, ownUrl }: { shown: HeroBackground; ownUrl: string | null }) {
  if (shown === 'plain') return null
  if (shown === 'own' && ownUrl !== null)
    return <img src={ownUrl} alt="" className="size-full object-cover" />
  if (shown === 'own') return null
  return <Scene id={shown} />
}

/**
 * Home's hero: the time, large, with today's date and a short line under it, over a background
 * you choose (a built-in scene, your own photo, or Plain). On the right, one pill per focus tool
 * opens the focus space in that tool; the one you used last is outlined in the accent.
 */
export function HomeHero({ displayName, greeting }: { displayName: string; greeting: string }) {
  const face = clockFace(useMinute())
  const { pathname, search } = useLocation()
  const [choice, setChoice] = useState<HeroBackground>(readHeroBackground)
  const [picking, setPicking] = useState(false)
  const own = useOwnPhoto()
  const lastMode = readStoredFocusMode()
  const shown = shownBackground(choice, own.url !== null)

  function choose(next: HeroBackground) {
    setChoice(next)
    persistHeroBackground(next)
  }

  return (
    <section aria-labelledby="home-greeting" className="relative isolate overflow-hidden">
      <div className="absolute inset-0 -z-20 bg-raised" aria-hidden>
        <BackgroundPicture shown={shown} ownUrl={own.url} />
      </div>
      <div
        className="absolute inset-0 -z-10 bg-gradient-to-b from-canvas/65 via-canvas/55 to-canvas"
        aria-hidden
      />
      <div className="mx-auto grid w-full max-w-[1160px] grid-cols-1 items-center gap-6 px-4 pt-20 pb-14 md:px-6 md:pt-24 md:pb-12 lg:grid-cols-12">
        <div className="hidden lg:col-span-3 lg:block" />
        <div className="flex flex-col items-center gap-2 text-center lg:col-span-6">
          <h1 id="home-greeting" className="text-sm font-medium text-muted">
            Good {greeting}, {displayName}
          </h1>
          <p className="flex items-start font-display leading-none font-medium tracking-tight text-ink tabular-nums">
            <time className="text-[56px] md:text-[72px]">{face.time}</time>
            {face.period !== null && (
              <span className="mt-2 ml-2 text-lg font-normal text-muted">{face.period}</span>
            )}
          </p>
          <p className="text-sm text-muted">{face.date}</p>
          <span className="my-1 h-px w-10 bg-line" aria-hidden />
          <p className="max-w-md font-display text-lg font-semibold text-balance text-ink">
            {lineOfTheDay(todayIso())}
          </p>
        </div>
        <nav
          aria-label="Focus tools"
          className="flex flex-wrap justify-center gap-2 lg:col-span-3 lg:flex-col lg:items-end"
        >
          {FOCUS_MODES.map((mode) => {
            const Icon = MODE_ICONS[mode.id]
            const last = mode.id === (lastMode ?? 'clock')
            return (
              <Link
                key={mode.id}
                to={{ pathname: FOCUS_PATH, search: `?mode=${mode.id}` }}
                state={{ from: `${pathname}${search}` } satisfies FocusEntryState}
                onClick={enterFullscreen}
                className={cn(
                  'inline-flex min-h-10 w-[7.5rem] items-center justify-center gap-2 rounded-full border bg-surface/80 px-4 text-xs font-bold tracking-wide backdrop-blur-md motion-safe:transition-colors motion-safe:duration-100 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none lg:w-36',
                  last
                    ? 'border-accent-strong text-ink'
                    : 'border-line text-muted hover:border-muted hover:text-ink',
                )}
              >
                <Icon className={cn('size-4', last && 'text-accent')} aria-hidden />
                {mode.label}
              </Link>
            )
          })}
        </nav>
      </div>
      <button
        type="button"
        onClick={() => setPicking(true)}
        className="absolute right-3 bottom-3 inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-surface/70 px-3 text-xs font-medium text-muted backdrop-blur-md hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none md:right-6"
      >
        <ImageIcon className="size-3.5" aria-hidden />
        Background
      </button>
      <BackgroundDialog
        open={picking}
        onOpenChange={setPicking}
        shown={shown}
        ownUrl={own.url}
        onChoose={choose}
        onOwn={own.replace}
      />
    </section>
  )
}

/** Settings for the hero's background: the scenes, Plain, and your own photo. */
function BackgroundDialog({
  open,
  onOpenChange,
  shown,
  ownUrl,
  onChoose,
  onOwn,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  shown: HeroBackground
  ownUrl: string | null
  onChoose: (next: HeroBackground) => void
  onOwn: (blob: Blob | null) => void
}) {
  const inputId = useId()
  const [error, setError] = useState<string | null>(null)

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(null)
    try {
      const image = await prepareImage(file)
      await saveOwnImage(image, 'home')
      onOwn(image)
      onChoose('own')
    } catch {
      setError('Couldn’t use that image. Try a JPEG or PNG.')
    }
  }

  async function removeOwn() {
    await clearOwnImage('home').catch(() => undefined)
    onOwn(null)
    if (shown === 'own') onChoose('dusk')
  }

  const options: { id: HeroBackground; label: string }[] = [
    ...SCENES,
    ...(ownUrl === null ? [] : [{ id: 'own' as const, label: 'Yours' }]),
    { id: 'plain', label: 'Plain' },
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Home background</DialogTitle>
          <DialogDescription>
            Pick a scene or use your own photo. It stays in this browser.
          </DialogDescription>
        </DialogHeader>
        <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <legend className="sr-only">Background</legend>
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={shown === option.id}
              onClick={() => onChoose(option.id)}
              className={cn(
                'group flex flex-col gap-1.5 rounded-xl p-1 text-left text-sm focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                shown === option.id ? 'text-ink' : 'text-muted hover:text-ink',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'relative block aspect-[16/10] overflow-hidden rounded-lg border-2 bg-raised',
                  shown === option.id ? 'border-accent-strong' : 'border-line',
                )}
              >
                <BackgroundPicture shown={option.id} ownUrl={ownUrl} />
                {shown === option.id && (
                  <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-accent-strong text-white">
                    <Check className="size-3.5" strokeWidth={3} aria-hidden />
                  </span>
                )}
              </span>
              <span className="px-0.5 font-medium">{option.label}</span>
            </button>
          ))}
        </fieldset>
        {error !== null && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={inputId}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink hover:bg-raised"
          >
            <ImagePlus className="size-4" aria-hidden />
            {ownUrl === null ? 'Use your own photo' : 'Replace your photo'}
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
              onClick={() => void removeOwn()}
              className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted hover:bg-raised hover:text-ink"
            >
              <Trash2 className="size-4" aria-hidden />
              Remove your photo
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
