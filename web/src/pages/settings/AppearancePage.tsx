import { type FormEvent, useState } from 'react'

import { ClockDigits } from '@/components/clock/ClockDigits'
import { useMinute } from '@/components/focus/ClockMode'
import { PageHeader } from '@/components/PageState'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useShell } from '@/lib/asOf'
import { CARD_SURFACES, setCardSurface, useCardSurface } from '@/lib/cardSurface'
import { CLOCK_STYLES, setClockStyle, useClockStyle } from '@/lib/clockStyle'
import { DOCK_MODES, setDockMode, useDockMode } from '@/lib/dock'
import { clockFace } from '@/lib/focus'
import { useSphereSettings, writeSphereSettings } from '@/lib/homeSphere'
import { currentTheme, setTheme, type Theme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const THEMES: { id: Theme; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
]

/**
 * Settings → Appearance: the theme, the clock style, the cards' surface, the Home sphere, the dock, and the name Atlas greets you with. All stay
 * on this device.
 */
export function AppearancePage() {
  const { displayName, setDisplayName } = useShell()
  const [theme, setThemeState] = useState(currentTheme)
  const [draft, setDraft] = useState(displayName)
  const [saved, setSaved] = useState(false)

  function chooseTheme(next: Theme) {
    setTheme(next)
    setThemeState(next)
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    setDisplayName(draft)
    setSaved(true)
  }

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <PageHeader tab title="Appearance" description="How Atlas looks and what it calls you." />
      <Card className="p-4">
        <fieldset className="flex flex-wrap items-center justify-between gap-3">
          <legend className="sr-only">Theme</legend>
          <p className="text-sm font-medium text-ink" aria-hidden>
            Theme
          </p>
          <div className="inline-flex gap-1 rounded-lg bg-raised p-1">
            {THEMES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={theme === option.id}
                className={cn(
                  'min-h-8 cursor-pointer rounded-md px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                  theme === option.id
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-muted hover:text-ink',
                )}
                onClick={() => chooseTheme(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>
      </Card>
      <ClockStyleCard />
      <CardSurfaceCard />
      <SphereCard />
      <DockCard />
      <Card className="p-4">
        <form className="flex flex-col gap-3" onSubmit={onSubmit}>
          <div className="flex flex-col gap-1">
            <Label htmlFor="display-name">Your name</Label>
            <Input
              id="display-name"
              value={draft}
              autoComplete="nickname"
              onChange={(event) => {
                setDraft(event.target.value)
                setSaved(false)
              }}
            />
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit">Save</Button>
            {saved && (
              <p className="text-sm text-muted" role="status">
                Saved
              </p>
            )}
          </div>
        </form>
      </Card>
    </div>
  )
}
/** One clock style for every clock in Atlas: Home, Focus, and the timers. Each option is a live preview. */
function ClockStyleCard() {
  const current = useClockStyle()
  const face = clockFace(useMinute())
  return (
    <Card className="p-4">
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium text-ink">Clock style</legend>
        <p className="text-sm text-muted">
          Used for the time on Home, in Focus, and on the timers.
        </p>
        <div className="grid grid-cols-2 gap-3">
          {CLOCK_STYLES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={current === option.id}
              onClick={() => setClockStyle(option.id)}
              className={cn(
                'flex flex-col items-center gap-3 rounded-xl border-2 bg-raised px-3 pt-5 pb-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                current === option.id
                  ? 'border-accent-strong text-ink'
                  : 'border-transparent text-muted hover:text-ink',
              )}
            >
              <span aria-hidden className="flex h-12 items-center text-ink">
                <ClockDigits value={face.time} styleOverride={option.id} className="text-[34px]" />
              </span>
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>
    </Card>
  )
}

/** Frosted cards blur the background behind them; Solid keeps the tint without the blur, which
 * scrolls more smoothly. */
function CardSurfaceCard() {
  const current = useCardSurface()
  return (
    <Card className="p-4">
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Cards</legend>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-ink" aria-hidden>
            Cards
          </p>
          <div className="inline-flex gap-1 rounded-lg bg-raised p-1">
            {CARD_SURFACES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={current === option.id}
                className={cn(
                  'min-h-8 cursor-pointer rounded-md px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                  current === option.id
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-muted hover:text-ink',
                )}
                onClick={() => setCardSurface(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-sm text-muted">
          Frosted cards blur the background behind them. Solid cards keep their colour without the
          blur, so pages scroll more smoothly.
        </p>
      </fieldset>
    </Card>
  )
}

/** The point sphere beside Home's clock: on, or off for a quieter, lighter Home. */
function SphereCard() {
  const { on } = useSphereSettings()
  const options = [
    { id: true, label: 'On' },
    { id: false, label: 'Off' },
  ]
  return (
    <Card className="p-4">
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Home sphere</legend>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-ink" aria-hidden>
            Home sphere
          </p>
          <div className="inline-flex gap-1 rounded-lg bg-raised p-1">
            {options.map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={on === option.id}
                className={cn(
                  'min-h-8 cursor-pointer rounded-md px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                  on === option.id ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink',
                )}
                onClick={() => writeSphereSettings({ on: option.id })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-sm text-muted">
          The sphere of points beside the clock on Home, which moves with music and your voice.
        </p>
      </fieldset>
    </Card>
  )
}

/** Whether the navigation dock hides until you reach for it or always shows. */
function DockCard() {
  const current = useDockMode()
  return (
    <Card className="p-4">
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Dock</legend>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-ink" aria-hidden>
            Dock
          </p>
          <div className="inline-flex gap-1 rounded-lg bg-raised p-1">
            {DOCK_MODES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={current === option.id}
                className={cn(
                  'min-h-8 cursor-pointer rounded-md px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                  current === option.id
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-muted hover:text-ink',
                )}
                onClick={() => setDockMode(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-sm text-muted">
          The dock at the bottom holds Home, Quests, Habits, Stats, Library and Settings. Hidden, it
          waits as a small bar: move the pointer to the bottom of the screen, tap the bar, or scroll
          up on a phone to bring it back.
        </p>
      </fieldset>
    </Card>
  )
}
