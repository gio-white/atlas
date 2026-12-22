import { Check, ImagePlus, Maximize2, Trash2 } from 'lucide-react'
import { type ChangeEvent, type RefObject, useEffect, useId, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { CalendarDialog } from '@/components/calendar/CalendarDialog'
import { ClockDigits } from '@/components/clock/ClockDigits'
import { useMinute } from '@/components/focus/ClockMode'
import { SCENES, Scene } from '@/components/focus/scenes'
import { Glass } from '@/components/glass/Glass'
import { FocusTools } from '@/components/home/FocusTools'
import { HeroOrb } from '@/components/home/HeroOrb'
import '@/components/home/heroBento.css'
import { MiniMonth } from '@/components/home/MiniMonth'
import { AsOfControl } from '@/components/shell/AsOfControl'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { clockFace, readStoredFocusMode, resolveFocusMode } from '@/lib/focus'
import { clearOwnImage, loadOwnImage, prepareImage, saveOwnImage } from '@/lib/focusImageStore'
import {
  type HeroBackground,
  lineOfTheDay,
  OPEN_HOME_STYLE_EVENT,
  persistHeroBackground,
  readHeroBackground,
  shownBackground,
} from '@/lib/homeHero'
import { useSphereSettings } from '@/lib/homeSphere'
import { cn, todayIso } from '@/lib/utils'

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
 * True once the element has scrolled up past the top of the screen: Home then shows the compact
 * clock and docks the focus tools. Never true where the browser has no IntersectionObserver.
 */
function useScrolledPast(ref: RefObject<HTMLElement | null>): boolean {
  const [past, setPast] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (element === null || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      setPast(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return past
}

/**
 * Home's hero, a glass bento of three panes over a background you choose (a built-in scene, your
 * own photo, or Plain) that fills the whole screen behind Home: the greeting, the time on glass
 * flip tiles, the date (the "As of" picker) and the line of the day; the month, today an amber
 * bead, which opens the large calendar (`CalendarDialog`); and the liquid glass orb with its player
 * (`HeroOrb`). At the right edge, a glass rail opens the focus space in
 * one of its tools (`FocusTools`).
 */
export function HomeHero({
  displayName,
  greeting,
  asOf,
  onAsOfChange,
}: {
  displayName: string
  greeting: string
  /** The day Home shows, and how to show another (`''` for today): the date under the clock. */
  asOf: string
  onAsOfChange: (value: string) => void
}) {
  const face = clockFace(useMinute())
  const today = todayIso()
  const sphere = useSphereSettings()
  const { pathname, search } = useLocation()
  const [choice, setChoice] = useState<HeroBackground>(readHeroBackground)
  const [picking, setPicking] = useState(false)
  // The large calendar: the day it opens on and the pane it grows out of.
  const [calendar, setCalendar] = useState<{ day: string; from: DOMRect | null; open: boolean }>({
    day: asOf,
    from: null,
    open: false,
  })
  const closeCalendar = () => setCalendar((before) => ({ ...before, open: false }))
  const own = useOwnPhoto()
  const lastMode = resolveFocusMode(null, readStoredFocusMode())
  const shown = shownBackground(choice, own.url !== null)
  const from = `${pathname}${search}`
  const clockRef = useRef<HTMLDivElement>(null)
  const compact = useScrolledPast(clockRef)
  const fade = cn(
    'motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:ease-soft',
    compact ? 'opacity-100' : 'pointer-events-none opacity-0',
  )
  const docked = cn('fixed z-30', fade)

  // The header's Style button opens the picker.
  useEffect(() => {
    const open = () => setPicking(true)
    window.addEventListener(OPEN_HOME_STYLE_EVENT, open)
    return () => window.removeEventListener(OPEN_HOME_STYLE_EVENT, open)
  }, [])

  function choose(next: HeroBackground) {
    setChoice(next)
    persistHeroBackground(next)
  }

  return (
    <section aria-labelledby="home-greeting" className="relative">
      {/* The background fills the whole screen and stays put; Home's cards float over it. */}
      <div className="fixed inset-0 -z-20 bg-raised" aria-hidden>
        <BackgroundPicture shown={shown} ownUrl={own.url} />
      </div>
      <div
        className="fixed inset-0 -z-10 bg-gradient-to-b from-canvas/45 via-canvas/50 to-canvas/70"
        aria-hidden
      />
      {/* The hero is a glass bento: the time (wide), the month, and the orb, each in its own
          pane, one row from lg (1.6 : 1 : 1). From md the time spans the row and the month and
          orb sit side by side under it; on phones the month is left out, so Sleep still starts
          on the first screen. With the orb off (Settings → Appearance) the time and month share
          the row. Panes keep fixed heights, so nothing moves as the time or sound changes. */}
      <div className="w-full px-4 pt-16 pb-2 md:px-6 md:pt-20 lg:pr-24 lg:pl-6 lg:pb-4">
        <div
          className={cn(
            'grid grid-cols-1 gap-4 md:grid-cols-2',
            sphere.show !== 'off' ? 'lg:grid-cols-[1.6fr_1fr_1fr]' : 'lg:grid-cols-[1.6fr_1fr]',
          )}
        >
          <div
            ref={clockRef}
            className="hero-pane hero-pane-warm flex flex-col justify-center gap-3 p-6 md:col-span-2 md:p-8 lg:col-span-1 lg:h-[19rem]"
          >
            <h1 id="home-greeting" className="text-base font-medium text-ink/70">
              Good {greeting}, {displayName}
            </h1>
            <ClockDigits
              as="time"
              value={face.time}
              tone="glass"
              className="text-ink text-[52px] md:text-[72px] xl:text-[84px]"
            />
            {/* The date is also the "As of" picker on Home (the header has none here). */}
            <div className="mt-1 flex items-center gap-2">
              <AsOfControl asOf={asOf} onChange={onAsOfChange} variant="hero" />
              {/* A phone has no month pane, so the large calendar opens from here. */}
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label="Open the calendar"
                onClick={(event) =>
                  setCalendar({
                    day: asOf,
                    from: event.currentTarget.getBoundingClientRect(),
                    open: true,
                  })
                }
                className="hero-pill press inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink/85 hover:text-ink focus-visible:outline-none md:hidden"
              >
                <Maximize2 className="size-4" aria-hidden />
              </button>
            </div>
            <p className="max-w-md font-display text-xl font-semibold text-balance text-ink">
              {lineOfTheDay(today)}
            </p>
          </div>
          <MiniMonth
            today={today}
            shown={asOf}
            onOpen={(day, pane) => setCalendar({ day, from: pane, open: true })}
            className={cn(
              'hero-pane hidden justify-center p-6 md:flex md:h-[19rem] md:px-7',
              sphere.show === 'off' && 'md:col-span-2 lg:col-span-1',
            )}
          />
          {sphere.show !== 'off' && (
            <HeroOrb className="hero-pane p-4 max-md:flex-row max-md:gap-4 md:h-[19rem] md:p-5" />
          )}
        </div>
        {/* The focus tools: a row under the time on narrower screens; from lg, one rail centred
            in the 96px kept free at the right edge, where it stays put however far you scroll.
            Once you scroll past the clock, a small clock joins it above. */}
        <div className="mt-4 flex justify-center lg:pointer-events-none lg:fixed lg:top-1/2 lg:right-0 lg:z-30 lg:mt-0 lg:w-24 lg:-translate-y-1/2">
          <div
            aria-hidden={!compact}
            className={cn(
              'absolute inset-x-0 bottom-full mb-3 hidden justify-center lg:flex',
              fade,
            )}
          >
            <Glass
              radius={22}
              className="relative flex h-11 w-14 items-center justify-center rounded-[22px] font-display text-sm font-semibold text-ink tabular-nums"
            >
              <time>{face.time}</time>
            </Glass>
          </div>
          <FocusTools label="Focus tools" last={lastMode} from={from} />
        </div>
      </div>

      {/* Scrolled down to the cards: the time stays at the top in a compact glass bar, with the
          focus tools beside it below lg (from lg they are already docked on the right). */}
      <div
        aria-hidden={!compact}
        inert={!compact}
        className={cn(
          docked,
          'inset-x-0 top-3 flex justify-center px-4 md:px-6 lg:hidden',
          !compact && 'motion-safe:-translate-y-3',
        )}
      >
        <Glass radius={20} className="relative flex items-center gap-2 rounded-[20px] p-1.5">
          <ClockDigits value={face.time} className={'text-ink text-[28px]'} />
          <span className="h-6 w-px bg-line" aria-hidden />
          <FocusTools compact label="Quick focus tools" last={lastMode} from={from} />
        </Glass>
      </div>
      <CalendarDialog
        {...calendar}
        onClose={closeCalendar}
        onShowHome={(day) => {
          closeCalendar()
          onAsOfChange(day)
        }}
      />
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
