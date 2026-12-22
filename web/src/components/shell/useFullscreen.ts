import { useEffect, useState } from 'react'

import { FOCUS_PATH } from '@/lib/focus'

/**
 * Full screen for the whole app. The page element itself goes full screen, so every page, dialog
 * and the focus space stay in it as you move around, until you leave it (the header's button, F,
 * or the browser's Esc).
 */

/** Focus took the screen itself, so leaving Focus gives it back. */
let takenByFocus = false

export function fullscreenSupported(): boolean {
  return typeof document !== 'undefined' && document.fullscreenEnabled === true
}

/** Asks for full screen. Must run inside a click or key press; quietly does nothing otherwise. */
export function enterFullscreen(): void {
  if (!fullscreenSupported() || document.fullscreenElement) return
  takenByFocus = false
  document.documentElement.requestFullscreen().catch(() => undefined)
}

export function exitFullscreen(): void {
  takenByFocus = false
  if (typeof document === 'undefined' || !document.fullscreenElement) return
  document.exitFullscreen().catch(() => undefined)
}

export function toggleFullscreen(): void {
  if (document.fullscreenElement) exitFullscreen()
  else enterFullscreen()
}

/** Opening Focus takes the whole screen, unless the app already has it. */
export function enterFocusFullscreen(): void {
  if (!fullscreenSupported() || document.fullscreenElement) return
  enterFullscreen()
  takenByFocus = true
}

/** Leaving Focus gives the screen back only if Focus took it: an app in full screen stays so. */
export function leaveFocusFullscreen(): void {
  if (takenByFocus && window.location.pathname !== FOCUS_PATH) exitFullscreen()
}

/** Whether the page is full screen now, following Esc and the browser's own controls too. */
export function useIsFullscreen(): boolean {
  const [on, setOn] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
  )
  useEffect(() => {
    const onChange = () => {
      const now = Boolean(document.fullscreenElement)
      if (!now) takenByFocus = false
      setOn(now)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  return on
}

function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest('input, textarea, select') !== null)
  )
}

/** F turns full screen on and off, except while you type, with a modifier, or in a dialog. */
export function useFullscreenKey(): void {
  useEffect(() => {
    if (!fullscreenSupported()) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'f' || event.repeat || event.defaultPrevented) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      if (typing(event.target) || document.querySelector('[role="dialog"], [role="menu"]')) return
      toggleFullscreen()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
