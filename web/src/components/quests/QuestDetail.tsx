import { type ReactNode, useEffect } from 'react'
import { useLocation } from 'react-router-dom'

import { keyFromHash } from '@/lib/quests'

/**
 * The body of an ambition, goal, or side quest page. A `#kind-id` address (a link to a
 * milestone, chapter, or task) scrolls that item into view and outlines it
 * (`data-quest-selected`) until the address changes.
 */
export function QuestDetailBody({ version, children }: { version: unknown; children: ReactNode }) {
  const { hash } = useLocation()
  useEffect(() => {
    void version
    const key = keyFromHash(hash)
    if (key === null) return
    const target = document.getElementById(key)
    if (target === null) return
    target.setAttribute('data-quest-selected', '')
    target.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    return () => target.removeAttribute('data-quest-selected')
  }, [hash, version])
  return <>{children}</>
}
