import { X } from 'lucide-react'
import { type ComponentType, useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ClockMode } from '@/components/focus/ClockMode'
import { ImageMode } from '@/components/focus/ImageMode'
import { MusicMode } from '@/components/focus/MusicMode'
import { MODE_ICONS } from '@/components/focus/modeIcons'
import { TimerMode } from '@/components/focus/TimerMode'
import '@/components/focus/focus.css'
import { useAutoHide, useWakeLock } from '@/components/focus/useFocusShell'
import { AmbientLight } from '@/components/glass/AmbientLight'
import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { Segmented } from '@/components/glass/Segmented'
import '@/components/home/heroBento.css'
import { FullscreenButton } from '@/components/shell/FullscreenButton'
import { fullscreenSupported, leaveFocusFullscreen } from '@/components/shell/useFullscreen'
import {
  FOCUS_MODES,
  type FocusEntryState,
  type FocusModeId,
  type FocusModeProps,
  persistFocusMode,
  readStoredFocusMode,
  resolveFocusMode,
} from '@/lib/focus'
import { cn } from '@/lib/utils'

const MODE_VIEWS: Record<FocusModeId, ComponentType<FocusModeProps>> = {
  clock: ClockMode,
  timer: TimerMode,
  music: MusicMode,
  image: ImageMode,
}

function keyboardFocus(target: EventTarget): boolean {
  try {
    return target instanceof HTMLElement && target.matches(':focus-visible')
  } catch {
    return false
  }
}

const TOOLS = FOCUS_MODES.map((mode) => {
  const Icon = MODE_ICONS[mode.id]
  return { ...mode, icon: <Icon className="size-4" /> }
})

/**
 * Focus: one full-screen space over the whole app, with no rail, tab bar, header, or badges.
 * The screen stays on while it is open. Controls (Exit, the tool switcher, Full screen) fade
 * after a few quiet seconds and come back on any movement, tap, or key; Esc leaves. A tool stays
 * mounted once opened, so a timer keeps counting and music keeps playing under another tool. The
 * tools sit over the same softened background as the app's pages.
 */
export function FocusPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const mode = resolveFocusMode(params.get('mode'), readStoredFocusMode())
  const [opened, setOpened] = useState<ReadonlySet<FocusModeId>>(() => new Set([mode]))
  const { visible, reveal, hold } = useAutoHide()
  const from = (location.state as FocusEntryState | null)?.from ?? '/'

  useWakeLock()

  // However you leave (Exit, Esc, the browser's Back), the screen goes back to how it was.
  useEffect(() => leaveFocusFullscreen, [])

  const leave = useCallback(() => {
    navigate(from)
  }, [from, navigate])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      reveal()
      // In full screen the browser takes Esc to leave full screen first; a second Esc leaves.
      if (event.key === 'Escape' && !document.fullscreenElement) leave()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointermove', reveal)
    window.addEventListener('pointerdown', reveal)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointermove', reveal)
      window.removeEventListener('pointerdown', reveal)
    }
  }, [leave, reveal])

  function chooseMode(next: FocusModeId) {
    persistFocusMode(next)
    setOpened((before) => new Set(before).add(next))
    setParams(new URLSearchParams({ mode: next }), { replace: true, state: location.state })
  }

  return (
    <div
      className={cn(
        'focus-space fixed inset-0 isolate z-50 flex flex-col bg-canvas text-ink select-none',
        !visible && 'cursor-none',
      )}
    >
      <ChosenBackdrop />
      <AmbientLight mood="focus" />
      <h1 className="sr-only">Focus</h1>
      <div
        role="toolbar"
        aria-label="Focus controls"
        className={cn(
          'flex items-center gap-1.5 px-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-6 md:pt-5 motion-safe:transition-opacity motion-safe:duration-500',
          visible ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        // A mouse resting on the controls, or keyboard focus in them, keeps them up. A tap or
        // click does not, so they still fade after you pick a tool.
        onPointerEnter={(event) => event.pointerType === 'mouse' && hold(true)}
        onPointerLeave={(event) => event.pointerType === 'mouse' && hold(false)}
        onFocus={(event) => keyboardFocus(event.target) && hold(true)}
        onBlur={() => hold(false)}
      >
        <button
          type="button"
          className="glass press relative inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[var(--glass-ink-dim)] hover:text-ink focus-visible:outline-none"
          aria-label="Exit focus"
          title="Exit (Esc)"
          onClick={leave}
        >
          <X className="size-5" aria-hidden />
        </button>
        <Segmented
          label="Focus tool"
          kind="choice"
          size="lg"
          className="focus-switch mx-auto"
          options={TOOLS}
          value={mode}
          onChange={chooseMode}
        />
        {fullscreenSupported() ? (
          <FullscreenButton size="lg" />
        ) : (
          // Keeps the switcher centred where full screen is not offered (iPhone Safari).
          <span className="size-11" aria-hidden />
        )}
      </div>
      <main className="flex min-h-0 flex-1 overflow-y-auto px-4 pt-4 low:pt-1 low:pb-2 [scrollbar-gutter:auto] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {FOCUS_MODES.filter((option) => opened.has(option.id) || option.id === mode).map(
          (option) => {
            const View = MODE_VIEWS[option.id]
            const active = option.id === mode
            return (
              <section
                key={option.id}
                aria-label={option.label}
                hidden={!active}
                className="focus-scene m-auto flex min-h-full w-full flex-col items-center justify-center"
              >
                <View active={active} controlsVisible={visible} />
              </section>
            )
          },
        )}
      </main>
    </div>
  )
}
