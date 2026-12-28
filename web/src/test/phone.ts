import { vi } from 'vitest'

import { PHONE } from '@/lib/useMediaQuery'

/** Lets the pages see a phone (`usePhone`) until the test calls `vi.unstubAllGlobals()`. */
export function onPhone(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === PHONE,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}
