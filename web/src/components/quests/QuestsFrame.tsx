import { type ReactNode, useEffect } from 'react'
import { useLocation } from 'react-router-dom'

import type { QuestKind } from '@/lib/api'
import { keyFromHash } from '@/lib/quests'
import { cn } from '@/lib/utils'

import { QuestMap } from './QuestMap'

/**
 * A quest screen beside the project map. From xl the map is a sticky column on the right; below
 * it folds into a bar above the page. `selected` is the page's own item; `version` (the page's
 * data) reloads the map after a change. A `#kind-id` address scrolls to that item on the page
 * and outlines it (`data-quest-selected`).
 */
export function QuestsFrame({
  selected,
  version,
  className,
  children,
}: {
  selected: { kind: QuestKind; id: number } | null
  version?: unknown
  className?: string
  children: ReactNode
}) {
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

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-6">
      <QuestMap
        selected={selected}
        version={version}
        className="xl:sticky xl:top-20 xl:col-start-2 xl:row-start-1"
      />
      <div className={cn('flex min-w-0 flex-col gap-6 xl:col-start-1 xl:row-start-1', className)}>
        {children}
      </div>
    </div>
  )
}
