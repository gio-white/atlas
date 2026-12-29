import { Check } from 'lucide-react'
import { useState } from 'react'

import { ClockDigits } from '@/components/clock/ClockDigits'
import { useMinute } from '@/components/focus/ClockMode'
import { Segmented } from '@/components/glass/Segmented'
import { HomeBackgroundPicker } from '@/components/home/HomeBackground'
import { SettingsGroup, SettingsPage, SettingsRow } from '@/components/settings/SettingsList'
import { Button } from '@/components/ui/button'
import { BRANDS, setBrand, useBrand } from '@/lib/brand'
import { CARD_SURFACES, setCardSurface, useCardSurface } from '@/lib/cardSurface'
import { CLOCK_STYLES, setClockStyle, useClockStyle } from '@/lib/clockStyle'
import { DOCK_MODES, setDockMode, useDockMode } from '@/lib/dock'
import { clockFace } from '@/lib/focus'
import { ORB_SHOWS, useSphereSettings, writeSphereSettings } from '@/lib/homeSphere'
import { currentTheme, setTheme, type Theme } from '@/lib/theme'
import { usePhone } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'

const THEMES: { id: Theme; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
]

/** Settings → Appearance: how Atlas looks on this device. */
export function AppearancePage() {
  const [theme, setThemeState] = useState(currentTheme)
  const surface = useCardSurface()
  const dock = useDockMode()
  const { show: orb } = useSphereSettings()
  const phone = usePhone()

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
        {phone && <BackgroundRow />}
        <SettingsRow
          label="Orb"
          hint="Press it to speak. Drag it up or hold it for the menu. Off, the dock shows every page instead."
        >
          <Segmented
            kind="choice"
            size="md"
            label="Orb"
            options={ORB_SHOWS}
            value={orb}
            onChange={(show) => writeSphereSettings({ show })}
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

/** A phone's Home has no Style button in its header, so its background is picked here. */
function BackgroundRow() {
  const [picking, setPicking] = useState(false)
  return (
    <SettingsRow label="Home background" hint="A scene or your own photo, behind every page.">
      <Button type="button" variant="secondary" onClick={() => setPicking(true)}>
        Choose
      </Button>
      {picking && <HomeBackgroundPicker onClose={() => setPicking(false)} />}
    </SettingsRow>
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
            className="rounded-full flex size-9 items-center justify-center text-white focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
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
