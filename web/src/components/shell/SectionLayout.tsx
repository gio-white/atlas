import { type ReactNode, Suspense, useEffect, useRef } from 'react'
import { NavLink, Outlet, useLocation, useSearchParams } from 'react-router-dom'

import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { SegmentedNav } from '@/components/glass/SegmentedNav'
import { PageLoading } from '@/components/PageState'
import { useShell } from '@/lib/asOf'
import { INBOX_PATH, SECTIONS, type SectionId } from '@/lib/nav'
import { cn } from '@/lib/utils'

/**
 * A destination with sub-pages: its title, a row of text tabs (each with its own address),
 * and the active tab's page underneath. Detail pages (a goal, a habit) sit outside it. `action`
 * sits beside the title (Habits' New habit). `glass` puts the section over your Home background
 * with the tabs as a centred glass segmented control (Quests).
 */
export function SectionLayout({
  section,
  action,
  glass = false,
}: {
  section: SectionId
  action?: ReactNode
  glass?: boolean
}) {
  const shell = useShell()
  const [params] = useSearchParams()
  const on = params.get('on')
  const search = on === null ? '' : new URLSearchParams({ on }).toString()
  const { title, tabs } = SECTIONS[section]
  const { pathname } = useLocation()
  const tabsRef = useRef<HTMLElement>(null)

  // On a narrow screen the row scrolls sideways; keep the tab you are on in view.
  useEffect(() => {
    void pathname
    tabsRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [pathname])

  if (glass) {
    return (
      <div className="relative isolate mx-auto flex w-full max-w-[1352px] flex-col gap-5">
        <ChosenBackdrop />
        <div className="grid grid-cols-[1fr_auto] items-center gap-3 md:grid-cols-[1fr_auto_1fr]">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          <SegmentedNav
            label={title}
            search={search}
            className="col-span-2 justify-self-center md:col-span-1 md:col-start-2 md:row-start-1"
            segments={tabs.map((tab) => ({
              label: tab.label,
              to: tab.to,
              // The Inbox count keeps its slot (two digits wide) while it loads or reads 0, so
              // the centred pill never changes width and the tabs never slide.
              badge:
                tab.to === INBOX_PATH ? (
                  <span
                    aria-hidden={shell.inboxCount > 0 ? undefined : true}
                    className={cn(
                      'min-w-6 rounded-full bg-accent-strong/20 px-1.5 text-center text-xs text-accent tabular-nums',
                      shell.inboxCount === 0 && 'invisible',
                    )}
                  >
                    {shell.inboxCount}
                    <span className="sr-only"> to sort</span>
                  </span>
                ) : undefined,
            }))}
          />
          {action !== undefined && (
            <div className="col-start-2 row-start-1 justify-self-end md:col-start-3">{action}</div>
          )}
        </div>
        <Suspense fallback={<PageLoading />}>
          <Outlet context={shell} />
        </Suspense>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          {action}
        </div>
        <nav
          ref={tabsRef}
          aria-label={title}
          className="-mx-4 flex gap-6 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0"
        >
          {tabs.map((tab) => {
            const badge = tab.to === INBOX_PATH && shell.inboxCount > 0 ? shell.inboxCount : null
            return (
              <NavLink
                key={tab.to}
                to={{ pathname: tab.to, search }}
                end
                className={({ isActive }) =>
                  cn(
                    '-mb-px inline-flex min-h-10 shrink-0 scroll-mx-4 items-center gap-2 border-b-2 text-sm font-medium whitespace-nowrap motion-safe:transition-colors motion-safe:duration-200 focus-visible:text-accent focus-visible:outline-none',
                    isActive
                      ? 'border-accent text-ink'
                      : 'border-transparent text-muted hover:text-ink',
                  )
                }
              >
                {tab.label}
                {badge !== null && (
                  <span className="rounded-full bg-raised px-2 py-0.5 text-xs text-muted tabular-nums">
                    {badge}
                    <span className="sr-only"> to sort</span>
                  </span>
                )}
              </NavLink>
            )
          })}
        </nav>
      </div>
      <Suspense fallback={<PageLoading />}>
        <Outlet context={shell} />
      </Suspense>
    </div>
  )
}
