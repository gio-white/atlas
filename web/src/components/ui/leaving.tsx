import {
  createContext,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useRef,
  useState,
} from 'react'

/** Set by `Leaving` around a window: it should close, and say when it is gone. */
export const LeavingContext = createContext<{ leaving: boolean; onGone: () => void } | null>(null)

/** The value from while `open` was last true, so what closes keeps its content until it is gone. */
export function useKept<T>(open: boolean, value: T): T {
  const kept = useRef(value)
  if (open) kept.current = value
  return kept.current
}

/**
 * Around a window that is rendered only while it is open (`{thing && <ThingDialog … />}`): when it
 * goes, the last one stays until its `Dialog` has faded away, instead of vanishing. Opening it
 * again starts afresh.
 */
export function Leaving({ children }: { children: ReactNode }) {
  const here = children !== null && children !== undefined && children !== false
  const kept = useKept(here, children)
  const [was, setWas] = useState(here)
  const [round, setRound] = useState(0)
  const [gone, setGone] = useState(!here)
  if (was !== here) {
    setWas(here)
    if (here) {
      setGone(false)
      setRound(round + 1)
    }
  }
  const latest = useRef(here)
  latest.current = here
  // A window that is only drawn again, still open, is not gone.
  const onGone = useCallback(() => {
    if (!latest.current) setGone(true)
  }, [])
  if (!here && gone) return null
  return (
    <LeavingContext.Provider key={round} value={{ leaving: !here, onGone }}>
      {kept}
    </LeavingContext.Provider>
  )
}

/**
 * For a menu's `onCloseAutoFocus`: it hands focus back to its button once it has faded away. By then
 * the window one of its items opened may have the focus, which must stay there.
 */
export function leaveWindowFocused(event: Event) {
  if (document.activeElement?.closest('[role="dialog"]')?.getAttribute('data-state') === 'open')
    event.preventDefault()
}

/**
 * For a menu item's `onPointerLeave`: a menu takes the focus back when the pointer leaves an item,
 * and one that is fading away must not take it from the window that just opened.
 */
export function ignoreWhileClosing(event: PointerEvent) {
  if (event.currentTarget.closest('.menu-pop')?.getAttribute('data-state') === 'closed')
    event.preventDefault()
}
