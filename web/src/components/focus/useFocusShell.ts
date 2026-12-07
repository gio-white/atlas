import { useCallback, useEffect, useRef, useState } from 'react'

import { CONTROLS_HIDE_MS } from '@/lib/focus'

/**
 * Keeps the screen on while the focus space is open (Screen Wake Lock). The browser drops the
 * lock when the tab is hidden, so it is asked for again each time the tab comes back. Browsers
 * without the API simply let the screen sleep as usual.
 */
export function useWakeLock(): void {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let disposed = false
    const request = async () => {
      try {
        const next = await navigator.wakeLock.request('screen')
        if (disposed) void next.release()
        else lock = next
      } catch {
        // Refused (battery saver, hidden tab): the screen may sleep, nothing else changes.
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void request()
    }
    void request()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibility)
      void lock?.release().catch(() => undefined)
    }
  }, [])
}

export function fullscreenSupported(): boolean {
  return typeof document !== 'undefined' && document.fullscreenEnabled === true
}

/** Asks for full screen. Must run inside a click or key press; quietly does nothing otherwise. */
export function enterFullscreen(): void {
  if (!fullscreenSupported() || document.fullscreenElement) return
  document.documentElement.requestFullscreen().catch(() => undefined)
}

export function exitFullscreen(): void {
  if (typeof document === 'undefined' || !document.fullscreenElement) return
  document.exitFullscreen().catch(() => undefined)
}

/** Whether the page is full screen now, following Esc and the browser's own controls too. */
export function useIsFullscreen(): boolean {
  const [on, setOn] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
  )
  useEffect(() => {
    const onChange = () => setOn(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  return on
}

/**
 * Controls show on any movement, tap, or key press and fade after a few quiet seconds. They
 * stay while the pointer rests on them or keyboard focus is inside them (`hold`).
 */
export function useAutoHide(delay = CONTROLS_HIDE_MS) {
  const [visible, setVisible] = useState(true)
  const held = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const schedule = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (!held.current) setVisible(false)
    }, delay)
  }, [delay])

  const reveal = useCallback(() => {
    setVisible(true)
    schedule()
  }, [schedule])

  const hold = useCallback(
    (on: boolean) => {
      held.current = on
      if (on) {
        clearTimeout(timer.current)
        setVisible(true)
      } else schedule()
    },
    [schedule],
  )

  useEffect(() => {
    schedule()
    return () => clearTimeout(timer.current)
  }, [schedule])

  return { visible, reveal, hold }
}
