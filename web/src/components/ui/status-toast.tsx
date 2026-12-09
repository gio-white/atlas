import { useEffect, useState } from 'react'

import { cn } from '@/lib/utils'

const SHOWN_MS = 5000

/**
 * Layout stability: a confirmation ("Session cancelled.") floats over the page near the top
 * instead of being inserted above the content, so nothing moves when it comes and goes. The
 * live region is always mounted so screen readers announce each new message; the toast fades
 * out on its own after a few seconds.
 */
export function StatusToast({ message }: { message: string | null }) {
  const [shown, setShown] = useState<string | null>(message)

  useEffect(() => {
    setShown(message)
    if (message === null) return
    const timer = window.setTimeout(() => setShown(null), SHOWN_MS)
    return () => window.clearTimeout(timer)
  }, [message])

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-16 z-40 flex justify-center px-4"
    >
      {message !== null && (
        <p
          className={cn(
            'max-w-lg rounded-xl border border-good/30 bg-surface px-4 py-2 text-sm text-good shadow-[var(--shadow-card)] motion-safe:transition-[opacity,translate]',
            shown === message ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0',
          )}
        >
          {message}
        </p>
      )}
    </div>
  )
}
