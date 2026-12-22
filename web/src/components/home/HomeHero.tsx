import { Check, ImagePlus, Trash2 } from 'lucide-react'
import { type ChangeEvent, type RefObject, useEffect, useId, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { ClockDigits } from '@/components/clock/ClockDigits'
import { useMinute } from '@/components/focus/ClockMode'
import { SCENES, Scene } from '@/components/focus/scenes'
import { Glass } from '@/components/glass/Glass'
import { DayDial } from '@/components/home/DayDial'
import { FocusTools } from '@/components/home/FocusTools'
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
import type { ScheduledBlock, SleepNight } from '@/lib/api'
import type { OpenCalendar } from '@/lib/asOf'
import { clockFace, readStoredFocusMode, resolveFocusMode } from '@/lib/focus'
import { clearOwnImage, loadOwnImage, prepareImage, saveOwnImage } from '@/lib/focusImageStore'
import {
  type HeroBackground,
  OPEN_HOME_STYLE_EVENT,
  persistHeroBackground,
  quoteOfTheDay,
  readHeroBackground,
  shownBackground,
  useFocusTools,
} from '@/lib/homeHero'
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
 * Home's hero, over a background you choose (a built-in scene, your own photo, or Plain) that fills
 * the whole screen behind Home: the quote of the day, on the picture itself; then two glass panes, your day
 * as a dial (`DayDial`) and the month, today an amber bead, which opens the large calendar. At the
 * right edge, a glass rail opens the focus space in one of its tools (`FocusTools`), unless you
 * hid it.
 */
export function HomeHero({
  sessions,
  night,
  asOf,
  onAsOfChange,
  onOpenCalendar,
}: {
  /** The sessions of the day Home shows; null while they load. */
  sessions: ScheduledBlock[] | null
  /** The night before that day. */
  night: SleepNight | null
  /** The day Home shows, and how to show another (`''` for today): the date beside the dial. */
  asOf: string
  onAsOfChange: (value: string) => void
  /** Opens the large calendar, from the month or from the date's small one. */
  onOpenCalendar: OpenCalendar
}) {
  const face = clockFace(useMinute())
  const today = todayIso()
  const quote = quoteOfTheDay(today)
  const tools = useFocusTools() === 'shown'
  const { pathname, search } = useLocation()
  const [choice, setChoice] = useState<HeroBackground>(readHeroBackground)
  const [picking, setPicking] = useState(false)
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
    <section aria-label="Today" className="relative">
      {/* The background fills the whole screen and stays put; Home's cards float over it. */}
      <div className="fixed inset-0 -z-20 bg-raised" aria-hidden>
        <BackgroundPicture shown={shown} ownUrl={own.url} />
      </div>
      <div
        className="fixed inset-0 -z-10 bg-gradient-to-b from-canvas/45 via-canvas/50 to-canvas/70"
        aria-hidden
      />
      <div className={cn('w-full px-4 pt-16 pb-2 md:px-6 lg:pb-4', tools && 'lg:pr-24')}>
        <h1 className="sr-only">Home</h1>
        {/* The quote rests on the picture, beside the header's buttons from md: no pane, so it
            stays apart from the day. It keeps room for two lines, so a longer one moves nothing. */}
        <figure className="mb-5 flex min-h-[4.75rem] max-w-2xl flex-col justify-end md:-mt-11 md:mb-6 md:max-w-[min(42rem,60%)] md:justify-start">
          <blockquote className="hero-quote font-display text-xl font-medium text-balance text-ink">
            {quote.text}
          </blockquote>
          <figcaption className="hero-quote mt-1 text-sm text-ink/75">
            {quote.author}, <cite className="not-italic">{quote.source}</cite>
          </figcaption>
        </figure>
        <div
          ref={clockRef}
          className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
        >
          <DayDial
            day={asOf}
            sessions={sessions}
            night={night}
            from={from}
            date={
              <AsOfControl
                asOf={asOf}
                onChange={onAsOfChange}
                onOpenCalendar={onOpenCalendar}
                variant="hero"
              />
            }
          />
          <MiniMonth
            today={today}
            shown={asOf}
            onOpen={onOpenCalendar}
            className="hero-pane hidden justify-center p-6 md:flex md:px-7"
          />
        </div>
        {/* The focus tools: a row under the time on narrower screens; from lg, one rail centred
            in the 96px kept free at the right edge, where it stays put however far you scroll.
            Once you scroll past the clock, a small clock joins it above. */}
        {tools && (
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
        )}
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
          {tools && (
            <>
              <span className="h-6 w-px bg-line" aria-hidden />
              <FocusTools compact label="Quick focus tools" last={lastMode} from={from} />
            </>
          )}
        </Glass>
      </div>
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
