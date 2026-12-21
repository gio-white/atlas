import { Suspense } from 'react'
import { Outlet } from 'react-router-dom'

import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { PageLoading } from '@/components/PageState'
import { useShell } from '@/lib/asOf'
import type { SectionId } from '@/lib/nav'

/**
 * A destination with sub-pages (Quests, Stats, Settings). Its title and tabs sit in the app's
 * header (`SectionTabs` in `Header`); this holds the active tab's page. Detail pages (a goal, a
 * side quest) sit outside it. `glass` puts the section over your Home background (Quests).
 */
export function SectionLayout({ section, glass = false }: { section: SectionId; glass?: boolean }) {
  const shell = useShell()
  return (
    <div
      data-section={section}
      className={
        glass
          ? 'relative isolate mx-auto flex w-full max-w-[1352px] flex-col gap-5'
          : 'flex flex-col gap-5'
      }
    >
      {glass && <ChosenBackdrop />}
      <Suspense fallback={<PageLoading />}>
        <Outlet context={shell} />
      </Suspense>
    </div>
  )
}
