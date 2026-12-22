import { Focus } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import { enterFocusFullscreen } from '@/components/shell/useFullscreen'
import { FOCUS_PATH, type FocusEntryState } from '@/lib/focus'

/**
 * The header's Focus button (a round glass icon button), on every page and screen size. It opens the focus space and, where
 * the browser allows, takes the whole screen in the same tap (full screen needs a tap to start).
 */
export function FocusButton() {
  const { pathname, search } = useLocation()
  return (
    <Link
      to={FOCUS_PATH}
      state={{ from: `${pathname}${search}` } satisfies FocusEntryState}
      onClick={enterFocusFullscreen}
      title="Focus"
      className="glass press relative inline-flex size-9 items-center justify-center rounded-full text-[var(--glass-ink-dim)] hover:text-ink focus-visible:outline-none"
    >
      <Focus className="size-[18px]" aria-hidden />
      <span className="sr-only">Focus</span>
    </Link>
  )
}
