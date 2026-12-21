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
import { type ChangeEvent, type RefObject, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { ClockDigits } from '@/components/clock/ClockDigits'
import { useMinute } from '@/components/focus/ClockMode'
import { SCENES, Scene } from '@/components/focus/scenes'
import { enterFullscreen } from '@/components/focus/useFocusShell'
import { Glass } from '@/components/glass/Glass'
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
  OPEN_HOME_STYLE_EVENT,
  persistHeroBackground,
  readHeroBackground,
  shownBackground,
} from '@/lib/homeHero'
import { useSphereSettings } from '@/lib/homeSphere'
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
 * True once the element has scrolled up past the top of the screen: Home then shows the compact
 * clock and docks the focus tools. Never true where the browser has no IntersectionObserver.
 */
export function useScrolledPast(ref: RefObject<HTMLElement | null>): boolean {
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

/** A focus tool in the compact clock bar (phones and narrow windows): just its icon. */
function CompactToolLink({
  mode,
  last,
  from,
}: {
  mode: (typeof FOCUS_MODES)[number]
  last: boolean
  from: string
}) {
  const Icon = MODE_ICONS[mode.id]
  return (
    <Link
      to={{ pathname: FOCUS_PATH, search: `?mode=${mode.id}` }}
      state={{ from } satisfies FocusEntryState}
      onClick={enterFullscreen}
      aria-label={mode.label}
      className={cn(
        'squircle inline-flex size-9 items-center justify-center hover:bg-ink/10 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
        last ? 'text-accent' : 'text-muted hover:text-ink',
      )}
    >
      <Icon className="size-[18px]" aria-hidden />
    </Link>
  )
}

/**
 * One focus tool on the hero: a liquid glass tile with just its icon. Pointing at it (or
 * tabbing to it) slides its name out beside the icon; on a touch screen, where nothing hovers,
 * the name sits under the tile instead. The tool you used last has its icon in the accent.
 */
function FocusToolButton({
  mode,
  last,
  from,
}: {
  mode: (typeof FOCUS_MODES)[number]
  last: boolean
  from: string
}) {
  const Icon = MODE_ICONS[mode.id]
  return (
    <div className="flex flex-col items-center gap-1.5">
      <Glass
        as={Link}
        radius={11}
        to={{ pathname: FOCUS_PATH, search: `?mode=${mode.id}` }}
        state={{ from } satisfies FocusEntryState}
        onClick={enterFullscreen}
        aria-label={mode.label}
        className={cn(
          'group relative inline-flex h-12 items-center rounded-[11px] px-3.5 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
          last ? 'text-ink' : 'text-muted hover:text-ink focus-visible:text-ink',
        )}
      >
        <span
          aria-hidden
          className="max-w-0 overflow-hidden text-sm font-semibold whitespace-nowrap opacity-0 motion-safe:transition-[max-width,opacity,margin] motion-safe:duration-200 motion-safe:ease-soft group-hover:mr-2 group-hover:max-w-28 group-hover:opacity-100 group-focus-visible:mr-2 group-focus-visible:max-w-28 group-focus-visible:opacity-100"
        >
          {mode.label}
        </span>
        <Icon className={cn('size-5 shrink-0', last && 'text-accent')} aria-hidden />
      </Glass>
      <span aria-hidden className="hidden text-[11px] font-medium text-muted touch:block">
        {mode.label}
      </span>
    </div>
  )
}

/**
 * Home's hero, a glass bento of three panes over a background you choose (a built-in scene, your
 * own photo, or Plain) that fills the whole screen behind Home: the greeting, the time on glass
 * flip tiles, the date (the "As of" picker) and the line of the day; the month, today an amber
 * bead, any day pressable to see Home as of it; and the liquid glass orb with its player
 * (`HeroOrb`). At the right edge, one glass tile per focus tool opens the focus space in it.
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
  const own = useOwnPhoto()
  const lastMode = readStoredFocusMode()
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
      <div className="mx-auto w-full max-w-[1480px] px-4 pt-16 pb-2 md:px-6 md:pt-20 lg:px-24 lg:pb-4">
        <div
          className={cn(
            'grid grid-cols-1 gap-4 md:grid-cols-2',
            sphere.on ? 'lg:grid-cols-[1.6fr_1fr_1fr]' : 'lg:grid-cols-[1.6fr_1fr]',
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
              suffix={face.period}
              tone="glass"
              className="text-ink text-[52px] md:text-[72px] xl:text-[84px]"
            />
            {/* The date is also the "As of" picker on Home (the header has none here). */}
            <div className="mt-1">
              <AsOfControl asOf={asOf} onChange={onAsOfChange} variant="hero" />
            </div>
            <p className="max-w-md font-display text-lg font-semibold text-balance text-ink md:text-xl">
              {lineOfTheDay(today)}
            </p>
          </div>
          <MiniMonth
            today={today}
            shown={asOf}
            onPick={onAsOfChange}
            className={cn(
              'hero-pane hidden justify-center p-6 md:flex md:h-[19rem] md:px-7',
              !sphere.on && 'md:col-span-2 lg:col-span-1',
            )}
          />
          {sphere.on && (
            <HeroOrb className="hero-pane p-4 max-md:flex-row max-md:gap-4 md:h-[19rem] md:p-5" />
          )}
        </div>
        {/* The focus tools: a row under the time on narrower screens; from lg, docked at the
            right edge, vertically centred, where they stay put however far you scroll. Once you
            scroll past the clock, a small clock joins them above (it never covers the cards). */}
        <nav
          aria-label="Focus tools"
          className="mt-4 flex justify-center gap-3 lg:mt-0 lg:fixed lg:top-1/2 lg:right-6 lg:z-30 lg:-translate-y-1/2 lg:flex-col lg:items-end"
        >
          <div
            aria-hidden={!compact}
            className={cn('absolute right-0 bottom-full mb-3 hidden lg:block', fade)}
          >
            <Glass
              radius={11}
              className="flex h-12 w-12 items-center justify-center rounded-[11px] font-mono text-[13px] font-semibold text-ink tabular-nums"
            >
              <time>{face.time}</time>
            </Glass>
          </div>
          {FOCUS_MODES.map((mode) => (
            <FocusToolButton
              key={mode.id}
              mode={mode}
              last={mode.id === (lastMode ?? 'clock')}
              from={from}
            />
          ))}
        </nav>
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
        <Glass
          radius={14}
          className="squircle-shell flex items-center gap-2 [--pad:0.375rem] [--tile:2.25rem]"
        >
          <ClockDigits
            value={face.time}
            suffix={face.period}
            className={cn('text-ink text-[28px]', face.period !== null && 'mr-4')}
          />
          <nav aria-label="Quick focus tools" className="flex items-center gap-0.5">
            <span className="mx-1 h-6 w-px bg-line" aria-hidden />
            {FOCUS_MODES.map((mode) => (
              <CompactToolLink
                key={mode.id}
                mode={mode}
                last={mode.id === (lastMode ?? 'clock')}
                from={from}
              />
            ))}
          </nav>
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
