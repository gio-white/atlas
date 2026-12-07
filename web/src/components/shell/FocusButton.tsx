import { Focus } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import { enterFullscreen } from '@/components/focus/useFocusShell'
import { FOCUS_PATH, type FocusEntryState } from '@/lib/focus'

/**
 * The header's Focus button, on every page and screen size. It opens the focus space and, where
 * the browser allows, takes the whole screen in the same tap (full screen needs a tap to start).
 */
export function FocusButton() {
  const { pathname, search } = useLocation()
  return (
    <Link
      to={FOCUS_PATH}
      state={{ from: `${pathname}${search}` } satisfies FocusEntryState}
      onClick={enterFullscreen}
      className="inline-flex h-9 min-w-9 items-center justify-center gap-2 rounded-lg px-2 text-muted hover:bg-raised hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
    >
      <Focus className="size-5" aria-hidden />
      <span className="sr-only text-sm font-medium md:not-sr-only">Focus</span>
    </Link>
  )
}
