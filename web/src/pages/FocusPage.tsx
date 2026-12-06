import { Maximize, Minimize, X } from 'lucide-react'
import { type ReactNode, useCallback, useEffect } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'

import { ClockMode } from '@/components/focus/ClockMode'
import {
  enterFullscreen,
  exitFullscreen,
  fullscreenSupported,
  useAutoHide,
  useIsFullscreen,
  useWakeLock,
} from '@/components/focus/useFocusShell'
import {
  FOCUS_MODES,
  type FocusEntryState,
  type FocusModeId,
  persistFocusMode,
  readStoredFocusMode,
  resolveFocusMode,
} from '@/lib/focus'
import { cn } from '@/lib/utils'

const MODE_VIEWS: Partial<Record<FocusModeId, () => ReactNode>> = {
  clock: () => <ClockMode />,
}

function keyboardFocus(target: EventTarget): boolean {
  try {
    return target instanceof HTMLElement && target.matches(':focus-visible')
  } catch {
    return false
  }
}

const controlButton =
  'inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'

/**
 * Focus: one full-screen space over the whole app, with no rail, tab bar, header, or badges.
 * The screen stays on while it is open. Controls (Exit, the mode switcher, Full screen) fade
 * after a few quiet seconds and come back on any movement, tap, or key; Esc leaves.
 */
export function FocusPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const mode = resolveFocusMode(params.get('mode'), readStoredFocusMode())
  const fullscreen = useIsFullscreen()
  const { visible, reveal, hold } = useAutoHide()
  const from = (location.state as FocusEntryState | null)?.from ?? '/'

  useWakeLock()

  const leave = useCallback(() => {
    exitFullscreen()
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
    setParams(new URLSearchParams({ mode: next }), { replace: true, state: location.state })
  }

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex flex-col bg-canvas text-ink select-none',
        !visible && 'cursor-none',
      )}
    >
      <h1 className="sr-only">Focus</h1>
      <div
        role="toolbar"
        aria-label="Focus controls"
        className={cn(
          'flex items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-6 md:pt-5 motion-safe:transition-opacity motion-safe:duration-500',
          visible ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        // A mouse resting on the controls, or keyboard focus in them, keeps them up. A tap or
        // click does not, so they still fade after you pick a tool.
        onPointerEnter={(event) => event.pointerType === 'mouse' && hold(true)}
        onPointerLeave={(event) => event.pointerType === 'mouse' && hold(false)}
        onFocus={(event) => keyboardFocus(event.target) && hold(true)}
        onBlur={() => hold(false)}
      >
        <button type="button" className={controlButton} aria-label="Exit focus" onClick={leave}>
          <X className="size-5" aria-hidden />
        </button>
        <fieldset className="mx-auto inline-flex gap-1 rounded-full border border-line bg-surface/80 p-1 backdrop-blur-md">
          <legend className="sr-only">Focus tool</legend>
          {FOCUS_MODES.map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={!option.ready}
              aria-pressed={mode === option.id}
              title={option.ready ? undefined : 'Coming soon'}
              className={cn(
                'min-h-9 rounded-full px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none md:px-4',
                mode === option.id
                  ? 'bg-accent text-on-accent'
                  : option.ready
                    ? 'text-muted hover:text-ink'
                    : 'cursor-not-allowed text-muted/50',
              )}
              onClick={() => chooseMode(option.id)}
            >
              {option.label}
              {!option.ready && <span className="sr-only">, coming soon</span>}
            </button>
          ))}
        </fieldset>
        {fullscreenSupported() ? (
          <button
            type="button"
            className={controlButton}
            aria-label={fullscreen ? 'Leave full screen' : 'Full screen'}
            onClick={() => (fullscreen ? exitFullscreen() : enterFullscreen())}
          >
            {fullscreen ? (
              <Minimize className="size-5" aria-hidden />
            ) : (
              <Maximize className="size-5" aria-hidden />
            )}
          </button>
        ) : (
          // Keeps the switcher centred where full screen is not offered (iPhone Safari).
          <span className="size-11" aria-hidden />
        )}
      </div>
      <main className="flex flex-1 items-center justify-center px-4 pb-[max(3rem,env(safe-area-inset-bottom))]">
        {MODE_VIEWS[mode]?.()}
      </main>
    </div>
  )
}
