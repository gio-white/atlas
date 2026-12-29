import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType, useOutlet, useSearchParams } from 'react-router-dom'

import { CalendarDialog } from '@/components/calendar/CalendarDialog'
import { AmbientLight } from '@/components/glass/AmbientLight'
import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { useSpecularLight } from '@/components/glass/useSpecularLight'
import { LogDialog } from '@/components/LogDialog'
import { PageLoading } from '@/components/PageState'
import { Dock } from '@/components/shell/Dock'
import { Header } from '@/components/shell/Header'
import { OfflineNote } from '@/components/shell/OfflineNote'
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
import type { OpenCalendar, ShellContext } from '@/lib/asOf'
import { shiftPeriodDate } from '@/lib/dates'
import { activeDestination, destinationLabel, pageTitle, SEASON_PATH, sectionFor } from '@/lib/nav'
import { useShownDay } from '@/lib/offline'
import { preloadPageViews, saveForOffline, viewKey } from '@/lib/pageViews'
import { INBOX_CHANGED_EVENT, notifyInboxChanged } from '@/lib/quests'
import { useBack, useReturn } from '@/lib/useReturn'
import { useToday } from '@/lib/useToday'
import { todayIso } from '@/lib/utils'
import { keepView } from '@/lib/viewCache'

/** The header's height: one row on every screen. */
const HEADER_SPACE = 'h-[4.25rem]'

/**
 * What waits for you on Quests: Inbox items, and sessions that ended without an answer. The dock and
 * the orb's menu show the two together, the Inbox tab its own; refreshed on every navigation and whenever a
 * screen announces an Inbox change (`notifyInboxChanged`).
 */
function useQuestsWaiting(): { inbox: number; answers: number } {
  const { pathname } = useLocation()
  const [waiting, setWaiting] = useState({ inbox: 0, answers: 0 })
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    const onChange = () => setChanges((value) => value + 1)
    window.addEventListener(INBOX_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(INBOX_CHANGED_EVENT, onChange)
  }, [])
  // What was sent when the computer came back may be in it.
  useBack(notifyInboxChanged)
  useEffect(() => {
    let cancelled = false
    void pathname
    void changes
    getInbox()
      .then((inbox) => {
        // The Inbox opens on the same answer.
        keepView(viewKey.quest('inbox'), inbox)
        if (!cancelled) setWaiting({ inbox: inbox.count, answers: inbox.unanswered ?? 0 })
      })
      .catch(() => {
        if (!cancelled) setWaiting({ inbox: 0, answers: 0 })
      })
    return () => {
      cancelled = true
    }
  }, [pathname, changes])
  return waiting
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

const SAVE_AFTER_MS = 6000

/** Saves what the app needs without the computer once the pages are in, and when you come back. */
function useSaveForOffline(today: string) {
  const tomorrow = shiftPeriodDate(today, 'day', 1)
  useEffect(() => {
    const timer = window.setTimeout(() => void saveForOffline(today, tomorrow), SAVE_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [today, tomorrow])
  useReturn(() => void saveForOffline(today, tomorrow))
}

/**
 * A page opened from a link starts at its top, wherever the last one was scrolled to; Back and
 * Forward keep the browser's own place. Returns whether the page being left was scrolled: it would
 * jump while fading, so it leaves at once instead (`PageTransition`).
 */
function useScrollToTop(pathname: string): boolean {
  const navigation = useNavigationType()
  const shown = useRef(pathname)
  const changed = shown.current !== pathname
  useLayoutEffect(() => {
    if (shown.current === pathname) return
    shown.current = pathname
    if (navigation !== 'POP') window.scrollTo(0, 0)
  }, [pathname, navigation])
  return changed && window.scrollY > 0
}

/**
 * The large calendar: whether it is open, the day it opens on and the pane it grows out of. It
 * closes when you go somewhere from it (a heading in the chosen day).
 */
function useCalendar() {
  const { pathname, search } = useLocation()
  const [calendar, setCalendar] = useState<{ day: string; from: DOMRect | null; open: boolean }>({
    day: todayIso(),
    from: null,
    open: false,
  })
  const open = useCallback<OpenCalendar>((day, from) => setCalendar({ day, from, open: true }), [])
  const close = useCallback(() => setCalendar((before) => ({ ...before, open: false })), [])
  useEffect(() => {
    void pathname
    void search
    close()
  }, [pathname, search, close])
  return { calendar, open, close }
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
  const today = useToday()
  // Without the computer, the last day this device has saved.
  const shownDay = useShownDay(today)
  const asOf = on ?? shownDay
  usePreloadPageViews(asOf)
  useSaveForOffline(today)
  useSpecularLight()
  // Only the "As of" date follows you between destinations; a page's own filters stay behind.
  const search = on === null ? '' : new URLSearchParams({ on }).toString()
  const [logOpen, setLogOpen] = useState(false)
  const [taskOpen, setTaskOpen] = useState(false)
  const { calendar, open: openCalendar, close: closeCalendar } = useCalendar()
  const leaveAtOnce = useScrollToTop(pathname)
  const { inbox: inboxCount, answers } = useQuestsWaiting()
  const active = activeDestination(pathname)
  // Home's hero runs under the header, so there the header floats over it with no bar behind.
  const overHero = pathname === '/'
  const oneDay = pathname === SEASON_PATH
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

  const nav = { active, search, inboxCount, answers }

  const outlet = useOutlet({
    asOf,
    inboxCount,
    openLog: () => setLogOpen(true),
    setAsOf: onDateChange,
    openCalendar,
  } satisfies ShellContext)

  return (
    <div className="relative isolate min-h-svh">
      {!overHero && <ChosenBackdrop />}
      <AmbientLight
        mood={active === 'prism' ? 'reflect' : active === 'settings' ? 'calm' : 'focus'}
      />
      <Header
        over={overHero ? 'hero' : 'page'}
        destination={active}
        title={title}
        section={sectionFor(pathname)}
        asOf={oneDay ? today : asOf}
        oneDay={oneDay}
        onDateChange={onDateChange}
        onOpenCalendar={openCalendar}
        search={search}
        inboxCount={inboxCount}
        pageActions={pageAdds?.actions ?? []}
        onTask={() => setTaskOpen(true)}
        onEntry={() => setLogOpen(true)}
      />
      {/* Home's header floats, so this holds its place: the page starts at the same height on every
          page, and Home pulls its hero up under the header. */}
      {overHero && <div className={HEADER_SPACE} aria-hidden />}
      <main className="orb-yields relative flow-root pb-28" data-calm={!overHero || undefined}>
        <HeaderAddContext.Provider value={setHeaderAdd}>
          <HeaderTitleContext.Provider value={setHeaderTitle}>
            <PageTransition
              id={pathname}
              leaveAtOnce={leaveAtOnce}
              className={overHero ? '-mt-[4.25rem]' : 'px-4 pt-5 md:px-6'}
            >
              <Suspense fallback={<PageLoading />}>{outlet}</Suspense>
            </PageTransition>
          </HeaderTitleContext.Provider>
        </HeaderAddContext.Provider>
      </main>
      <Dock
        {...nav}
        adds={{
          pageActions: pageAdds?.actions ?? [],
          onTask: () => setTaskOpen(true),
          onEntry: () => setLogOpen(true),
        }}
      />
      <OfflineNote />
      <CalendarDialog
        {...calendar}
        place={destinationLabel(active)}
        onClose={closeCalendar}
        onShow={(day) => {
          closeCalendar()
          onDateChange(day)
        }}
      />
      <LogDialog open={logOpen} onOpenChange={setLogOpen} occurredOn={asOf} />
      <QuickTaskDialog open={taskOpen} onOpenChange={setTaskOpen} />
    </div>
  )
}
