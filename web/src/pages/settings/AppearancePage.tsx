import { Check } from 'lucide-react'
import { type FormEvent, useState } from 'react'

import { ClockDigits } from '@/components/clock/ClockDigits'
import { useMinute } from '@/components/focus/ClockMode'
import { Segmented } from '@/components/glass/Segmented'
import { SettingsGroup, SettingsPage, SettingsRow } from '@/components/settings/SettingsList'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useShell } from '@/lib/asOf'
import { BRANDS, setBrand, useBrand } from '@/lib/brand'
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

const ON_OFF = [
  { id: 'on', label: 'On' },
  { id: 'off', label: 'Off' },
] as const

/** Settings → Appearance: how Atlas looks on this device, and the name it greets you with. */
export function AppearancePage() {
  const [theme, setThemeState] = useState(currentTheme)
  const surface = useCardSurface()
  const dock = useDockMode()
  const { on: orb } = useSphereSettings()

  return (
    <SettingsPage title="Appearance" description="How Atlas looks on this device.">
      <SettingsGroup title="Look">
        <SettingsRow label="Theme">
          <Segmented
            kind="choice"
            size="md"
            label="Theme"
            options={THEMES}
            value={theme}
            onChange={(next) => {
              setTheme(next)
              setThemeState(next)
            }}
          />
        </SettingsRow>
        <ColourRow />
        <SettingsRow
          label="Cards"
          hint="On Home, Frosted blurs the background behind each card. Solid does not, so Home scrolls more smoothly."
        >
          <Segmented
            kind="choice"
            size="md"
            label="Cards"
            options={CARD_SURFACES}
            value={surface}
            onChange={setCardSurface}
          />
        </SettingsRow>
        <ClockStyleRow />
      </SettingsGroup>

      <SettingsGroup title="Home and navigation">
        <NameRow />
        <SettingsRow
          label="Home orb"
          hint="The glass orb on Home, which moves with music and your voice."
        >
          <Segmented
            kind="choice"
            size="md"
            label="Home orb"
            options={ON_OFF}
            value={orb ? 'on' : 'off'}
            onChange={(next) => writeSphereSettings({ on: next === 'on' })}
          />
        </SettingsRow>
        <SettingsRow
          label="Dock"
          hint="Hidden, it waits as a small bar. Point at the bottom of the screen, tap the bar, or scroll up on a phone to bring it back."
        >
          <Segmented
            kind="choice"
            size="md"
            label="Dock"
            options={DOCK_MODES}
            value={dock}
            onChange={setDockMode}
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsPage>
  )
}

/** The one colour the whole app is drawn in. */
function ColourRow() {
  const current = useBrand()
  return (
    <SettingsRow label="Colour" hint="Buttons, switches, done marks and the orb all follow it.">
      <fieldset className="flex gap-2">
        <legend className="sr-only">Colour</legend>
        {BRANDS.map((brand) => (
          <button
            key={brand.id}
            type="button"
            aria-label={brand.label}
            title={brand.label}
            aria-pressed={current === brand.id}
            onClick={() => setBrand(brand.id)}
            style={{ backgroundColor: brand.colour }}
            className="squircle flex size-9 items-center justify-center text-white focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
          >
            {current === brand.id && <Check aria-hidden className="size-5" strokeWidth={3} />}
          </button>
        ))}
      </fieldset>
    </SettingsRow>
  )
}

/** One clock style for every clock in Atlas. Each option is a live preview. */
function ClockStyleRow() {
  const current = useClockStyle()
  const face = clockFace(useMinute())
  return (
    <SettingsRow stacked label="Clock style" hint="On Home, in Focus, and on the timers.">
      <fieldset className="grid grid-cols-2 gap-3">
        <legend className="sr-only">Clock style</legend>
        {CLOCK_STYLES.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={current === option.id}
            onClick={() => setClockStyle(option.id)}
            className={cn(
              'flex flex-col items-center gap-3 rounded-xl bg-[var(--quiet-fill)] px-3 pt-5 pb-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
              current === option.id
                ? 'text-ink ring-2 ring-accent-strong'
                : 'text-muted hover:text-ink',
            )}
          >
            <span aria-hidden className="flex h-12 items-center text-ink">
              <ClockDigits value={face.time} styleOverride={option.id} className="text-[34px]" />
            </span>
            {option.label}
          </button>
        ))}
      </fieldset>
    </SettingsRow>
  )
}

function NameRow() {
  const { displayName, setDisplayName } = useShell()
  const [draft, setDraft] = useState(displayName)
  const changed = draft !== displayName

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    setDisplayName(draft)
  }

  return (
    <SettingsRow label={<label htmlFor="display-name">Your name</label>} hint="Used on Home.">
      <form className="flex items-center gap-2" onSubmit={onSubmit}>
        <Input
          id="display-name"
          className="w-44"
          value={draft}
          autoComplete="nickname"
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" size="sm" variant="secondary" disabled={!changed}>
          {changed ? 'Save' : 'Saved'}
        </Button>
      </form>
    </SettingsRow>
  )
}
