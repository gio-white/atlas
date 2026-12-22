import { Maximize2, Minimize2 } from 'lucide-react'

import {
  fullscreenSupported,
  toggleFullscreen,
  useFullscreenKey,
  useIsFullscreen,
} from '@/components/shell/useFullscreen'
import { cn } from '@/lib/utils'

/**
 * Puts the whole app in full screen and back (F does the same). A round glass icon button, in the
 * header on every page and at the top right of Focus. It isn't there where the browser has no
 * full screen for pages (iPhone Safari), nor in the header of a phone too narrow to hold it.
 */
export function FullscreenButton({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const on = useIsFullscreen()
  useFullscreenKey()
  if (!fullscreenSupported()) return null
  const Icon = on ? Minimize2 : Maximize2
  const label = on ? 'Leave full screen' : 'Full screen'
  return (
    <button
      type="button"
      onClick={toggleFullscreen}
      aria-label={label}
      title={`${label} (F)`}
      className={cn(
        'glass press relative inline-flex shrink-0 items-center justify-center rounded-full text-[var(--glass-ink-dim)] hover:text-ink focus-visible:outline-none',
        size === 'lg' ? 'size-11' : 'size-9 max-[379px]:hidden',
      )}
    >
      <Icon className={size === 'lg' ? 'size-5' : 'size-[18px]'} aria-hidden />
    </button>
  )
}
