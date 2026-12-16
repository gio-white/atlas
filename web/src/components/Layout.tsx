import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation, useSearchParams } from 'react-router-dom'

import { VoiceButton } from '@/components/capture/VoiceButton'
import { LogDialog } from '@/components/LogDialog'
import { PageLoading } from '@/components/PageState'
import { AddMenu } from '@/components/shell/AddMenu'
import { AsOfControl } from '@/components/shell/AsOfControl'
import { BottomBar, Rail } from '@/components/shell/DestinationNav'
import { FocusButton } from '@/components/shell/FocusButton'
import { QuickTaskDialog } from '@/components/shell/QuickTaskDialog'
import { StyleButton } from '@/components/shell/StyleButton'
import { getInbox } from '@/lib/api'
import type { ShellContext } from '@/lib/asOf'
import { activeDestination } from '@/lib/nav'
import { preloadPageViews } from '@/lib/pageViews'
import { persistDisplayName, readDisplayName } from '@/lib/profile'
import { INBOX_CHANGED_EVENT } from '@/lib/quests'
import { cn, todayIso } from '@/lib/utils'

/**
 * Number of Inbox items for the Quests badge; refreshed on every navigation and whenever a
 * screen announces an Inbox change (`notifyInboxChanged`).
 */
function useInboxCount(): number {
  const { pathname } = useLocation()
  const [count, setCount] = useState(0)
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    const onChange = () => setChanges((value) => value + 1)
    window.addEventListener(INBOX_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(INBOX_CHANGED_EVENT, onChange)
  }, [])
  useEffect(() => {
    let cancelled = false
    void pathname
    void changes
    getInbox()
      .then((inbox) => {
        if (!cancelled) setCount(inbox.count)
      })
      .catch(() => {
        if (!cancelled) setCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [pathname, changes])
  return count
}

/**
 * About a second after the shell first shows a date, once the browser is idle, read the main
 * pages' views for that date in the background (`preloadPageViews`), so the first visit to each
 * page opens on content instead of the loading skeleton.
 */
function usePreloadPageViews(asOf: string) {
  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      const run = () => {
        if (!cancelled) void preloadPageViews(asOf)
      }
      if (typeof window.requestIdleCallback === 'function')
        window.requestIdleCallback(run, { timeout: 1000 })
      else run()
    }, 1000)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [asOf])
}

/**
 * The app shell: floating liquid glass navigation (a pill of destinations centred on the left
 * on wide screens, a tab bar at the bottom on narrow ones, Settings bottom left), and
 * a header with the date ("As of"), Style (Home only), Focus, Speak (voice capture), and Add.
 */
export function Layout() {
  const { pathname } = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const on = searchParams.get('on')
  const asOf = on ?? todayIso()
  usePreloadPageViews(asOf)
  // Only the "As of" date follows you between destinations; a page's own filters stay behind.
  const search = on === null ? '' : new URLSearchParams({ on }).toString()
  const [displayName, setDisplayNameState] = useState(readDisplayName)
  const [logOpen, setLogOpen] = useState(false)
  const [taskOpen, setTaskOpen] = useState(false)
  const inboxCount = useInboxCount()
  const active = activeDestination(pathname)
  // Home's hero runs under the header, so there the header floats over it with no bar behind.
  const overHero = pathname === '/'
  // Pages over the chosen background (Habits) keep a sticky header, but a clear one.
  const overBackdrop = pathname === '/habits'

  function onDateChange(value: string) {
    const next = new URLSearchParams(searchParams)
    if (!value || value === todayIso()) next.delete('on')
    else next.set('on', value)
    setSearchParams(next, { replace: true })
  }

  const nav = { active, search, inboxCount }

  return (
    <div className="relative min-h-svh bg-canvas">
      <Rail {...nav} />
      <div>
        <header
          className={cn(
            'z-20 flex items-center gap-2 px-4 py-3 md:pr-6 md:pl-24',
            overHero
              ? 'absolute inset-x-0 top-0'
              : overBackdrop
                ? 'sticky top-0 bg-canvas/30 backdrop-blur-md'
                : 'sticky top-0 border-b border-line bg-canvas/90 backdrop-blur-md',
          )}
        >
          <AsOfControl asOf={asOf} onChange={onDateChange} />
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {overHero && <StyleButton />}
            <FocusButton />
            <VoiceButton />
            <AddMenu onTask={() => setTaskOpen(true)} onEntry={() => setLogOpen(true)} />
          </div>
        </header>
        <main className={cn('pb-24 md:pb-8', !overHero && 'px-4 pt-5 md:pr-6 md:pl-24')}>
          <Suspense fallback={<PageLoading />}>
            <Outlet
              context={
                {
                  asOf,
                  displayName,
                  setDisplayName: (name) => setDisplayNameState(persistDisplayName(name)),
                  inboxCount,
                  openLog: () => setLogOpen(true),
                } satisfies ShellContext
              }
            />
          </Suspense>
        </main>
      </div>
      <BottomBar {...nav} />
      <LogDialog open={logOpen} onOpenChange={setLogOpen} occurredOn={asOf} />
      <QuickTaskDialog open={taskOpen} onOpenChange={setTaskOpen} />
    </div>
  )
}
