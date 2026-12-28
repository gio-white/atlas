import { useEffect, useState } from 'react'

import { useKept } from '@/components/ui/leaving'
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

  // Taken away early, it still fades out with its words.
  const words = useKept(message !== null, message)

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
      {words !== null && (
        <p
          className={cn(
            'max-w-lg rounded-xl border border-done/30 bg-surface px-4 py-2 text-sm text-done shadow-[var(--shadow-card)] motion-safe:transition-[opacity,translate] motion-safe:duration-200 starting:-translate-y-1 starting:opacity-0',
            message !== null && shown === message
              ? 'translate-y-0 opacity-100'
              : '-translate-y-1 opacity-0',
          )}
        >
          {words}
        </p>
      )}
    </div>
  )
}
