import { Suspense } from 'react'
import { Outlet } from 'react-router-dom'

import { PageLoading } from '@/components/PageState'
import { useShell } from '@/lib/asOf'
import type { SectionId } from '@/lib/nav'

/**
 * A destination with sub-pages (Quests, Stats, Settings). Its title and tabs sit in the app's
 * header (`SectionTabs` in `Header`); this holds the active tab's page. Detail pages (a goal, a
 * side quest) sit outside it.
 */
export function SectionLayout({ section }: { section: SectionId }) {
  const shell = useShell()
  return (
    <div data-section={section} className="flex flex-col gap-5">
      <Suspense fallback={<PageLoading />}>
        <Outlet context={shell} />
      </Suspense>
    </div>
  )
}
