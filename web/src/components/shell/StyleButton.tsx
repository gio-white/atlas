import { Palette } from 'lucide-react'

import { openHomeStyle } from '@/lib/homeHero'

/**
 * The header's Style button, on Home only: just a palette icon, named "Style" on hover and to a
 * screen reader. It opens Home's background picker.
 */
export function StyleButton() {
  return (
    <button
      type="button"
      onClick={openHomeStyle}
      aria-label="Style"
      title="Style"
      className="glass press relative inline-flex size-9 items-center justify-center rounded-full text-[var(--glass-ink-dim)] hover:text-ink focus-visible:outline-none"
    >
      <Palette className="size-5" aria-hidden />
    </button>
  )
}
