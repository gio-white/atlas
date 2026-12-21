import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useOutlet, useSearchParams } from 'react-router-dom'

import { AmbientLight } from '@/components/glass/AmbientLight'
import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { useSpecularLight } from '@/components/glass/useSpecularLight'
import { LogDialog } from '@/components/LogDialog'
import { PageLoading } from '@/components/PageState'
import { Dock } from '@/components/shell/Dock'
import { Header } from '@/components/shell/Header'
import { PageTransition } from '@/components/shell/PageTransition'
import { QuickTaskDialog } from '@/components/shell/QuickTaskDialog'
import {
  type AddAction,
  HeaderAddContext,
  type SetHeaderAdd,
} from '@/components/shell/useHeaderAdd'
import {
  type HeaderTitle,
  HeaderTitleContext,
  type SetHeaderTitle,
} from '@/components/shell/useHeaderTitle'
import { getInbox } from '@/lib/api'
import type { ShellContext } from '@/lib/asOf'
import { activeDestination, pageTitle, sectionFor } from '@/lib/nav'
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
 * The app shell: your background (`ChosenBackdrop`; Home's hero draws its own) and the slow
 * ambient light behind every page (`AmbientLight`), the header (date,
 * section title and tabs, Focus, Speak, Add: `Header`), the page, which changes with a short
 * glass-pane transition (`PageTransition`), and the navigation dock (a liquid glass capsule at
 * the bottom centre that hides until you reach for it, `Dock`). Glass anywhere catches a
 * highlight where the pointer is (`useSpecularLight`).
 */
export function Layout() {
  const { pathname } = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const on = searchParams.get('on')
  const asOf = on ?? todayIso()
  usePreloadPageViews(asOf)
  useSpecularLight()
  // Only the "As of" date follows you between destinations; a page's own filters stay behind.
  const search = on === null ? '' : new URLSearchParams({ on }).toString()
  const [displayName, setDisplayNameState] = useState(readDisplayName)
  const [logOpen, setLogOpen] = useState(false)
  const [taskOpen, setTaskOpen] = useState(false)
  const inboxCount = useInboxCount()
  const active = activeDestination(pathname)
  // Home's hero runs under the header, so there the header floats over it with no bar behind.
  const overHero = pathname === '/'
  // A page's own title for the header (a habit's name), set with `useHeaderTitle`.
  // Kept with the address it was set on, so a page fading out never names the next one.
  const [ownTitle, setOwnTitle] = useState<{
    id: string
    title: HeaderTitle
    path: string
  } | null>(null)
  const pathRef = useRef(pathname)
  pathRef.current = pathname
  const setHeaderTitle = useCallback<SetHeaderTitle>((id, title) => {
    setOwnTitle((current) =>
      title !== null ? { id, title, path: pathRef.current } : current?.id === id ? null : current,
    )
  }, [])
  // What the open page adds to the header's Add menu, set with `useHeaderAdd`.
  const [pageAdds, setPageAdds] = useState<{ id: string; actions: AddAction[] } | null>(null)
  const setHeaderAdd = useCallback<SetHeaderAdd>((id, actions) => {
    setPageAdds((current) =>
      actions !== null ? { id, actions } : current?.id === id ? null : current,
    )
  }, [])
  const addressTitle = pageTitle(pathname)
  const title =
    ownTitle !== null && ownTitle.path === pathname
      ? typeof ownTitle.title === 'string'
        ? { ...addressTitle, title: ownTitle.title }
        : ownTitle.title
      : addressTitle

  function onDateChange(value: string) {
    const next = new URLSearchParams(searchParams)
    if (!value || value === todayIso()) next.delete('on')
    else next.set('on', value)
    setSearchParams(next, { replace: true })
  }

  const nav = { active, search, inboxCount }

  const outlet = useOutlet({
    asOf,
    displayName,
    setDisplayName: (name) => setDisplayNameState(persistDisplayName(name)),
    inboxCount,
    openLog: () => setLogOpen(true),
    setAsOf: onDateChange,
  } satisfies ShellContext)

  return (
    <div className="relative isolate min-h-svh">
      {!overHero && <ChosenBackdrop />}
      <AmbientLight
        mood={active === 'stats' ? 'reflect' : active === 'settings' ? 'calm' : 'focus'}
      />
      <Header
        over={overHero ? 'hero' : 'page'}
        destination={active}
        title={title}
        section={sectionFor(pathname)}
        asOf={asOf}
        onDateChange={onDateChange}
        search={search}
        inboxCount={inboxCount}
        pageActions={pageAdds?.actions ?? []}
        onTask={() => setTaskOpen(true)}
        onEntry={() => setLogOpen(true)}
      />
      <main className="relative pb-28">
        <HeaderAddContext.Provider value={setHeaderAdd}>
          <HeaderTitleContext.Provider value={setHeaderTitle}>
            <PageTransition id={pathname} className={cn(!overHero && 'px-4 pt-5 md:px-6')}>
              <Suspense fallback={<PageLoading />}>{outlet}</Suspense>
            </PageTransition>
          </HeaderTitleContext.Provider>
        </HeaderAddContext.Provider>
      </main>
      <Dock {...nav} />
      <LogDialog open={logOpen} onOpenChange={setLogOpen} occurredOn={asOf} />
      <QuickTaskDialog open={taskOpen} onOpenChange={setTaskOpen} />
    </div>
  )
}
