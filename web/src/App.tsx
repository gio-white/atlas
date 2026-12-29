import { MotionConfig } from 'motion/react'
import { type ComponentType, lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from '@/components/Layout'
import { Redirect, ToMap } from '@/components/shell/Redirect'
import { SectionLayout } from '@/components/shell/SectionLayout'
import { HomePage } from '@/pages/HomePage'
import { HabitsPage } from '@/pages/habits/HabitsPage'

// Home and Habits are in the main bundle; every other page is in its own chunk
// (Layout and SectionLayout wrap pages in Suspense). Chunks are fetched ahead of time when
// the browser is idle; a page whose chunk has arrived renders straight away, without suspending
// (React.lazy would still suspend for a moment on its first render, flashing the skeleton).
const pageLoaders: (() => Promise<unknown>)[] = []
function lazyPage<K extends string>(
  load: () => Promise<Record<K, ComponentType>>,
  name: K,
): ComponentType {
  let ready: ComponentType | null = null
  const fetchPage = () =>
    load().then((m) => {
      ready = m[name] as ComponentType
      return m
    })
  pageLoaders.push(fetchPage)
  const Lazy = lazy(() => fetchPage().then((m) => ({ default: m[name] as ComponentType })))
  function Page() {
    const Ready: ComponentType | null = ready
    return Ready === null ? <Lazy /> : <Ready />
  }
  Page.displayName = name
  return Page
}

const FocusPage = lazyPage(() => import('@/pages/FocusPage'), 'FocusPage')
const HealthPage = lazyPage(() => import('@/pages/HealthPage'), 'HealthPage')
const ChallengesPage = lazyPage(() => import('@/pages/habits/ChallengesPage'), 'ChallengesPage')
const HabitPage = lazyPage(() => import('@/pages/habits/HabitPage'), 'HabitPage')
const JournalPage = lazyPage(() => import('@/pages/JournalPage'), 'JournalPage')
const AppearancePage = lazyPage(() => import('@/pages/settings/AppearancePage'), 'AppearancePage')
const ClaudePage = lazyPage(() => import('@/pages/settings/ClaudePage'), 'ClaudePage')
const DevicesPage = lazyPage(() => import('@/pages/settings/DevicesPage'), 'DevicesPage')
const MetricsPage = lazyPage(() => import('@/pages/settings/MetricsPage'), 'MetricsPage')
const ScreenTimeSetupPage = lazyPage(
  () => import('@/pages/settings/ScreenTimeSetupPage'),
  'ScreenTimeSetupPage',
)
const LibraryCategoryPage = lazyPage(
  () => import('@/pages/LibraryCategoryPage'),
  'LibraryCategoryPage',
)
const LibraryInsightsPage = lazyPage(
  () => import('@/pages/LibraryInsightsPage'),
  'LibraryInsightsPage',
)
const LibraryPage = lazyPage(() => import('@/pages/LibraryPage'), 'LibraryPage')
const EntriesPage = lazyPage(() => import('@/pages/EntriesPage'), 'EntriesPage')
const ScreenPage = lazyPage(() => import('@/pages/ScreenPage'), 'ScreenPage')
const ThisWeekPage = lazyPage(() => import('@/pages/ThisWeekPage'), 'ThisWeekPage')
const SleepPage = lazyPage(() => import('@/pages/SleepPage'), 'SleepPage')
const ToolsPage = lazyPage(() => import('@/pages/ToolsPage'), 'ToolsPage')
const PrismPage = lazyPage(() => import('@/pages/prism/PrismPage'), 'PrismPage')
const BalancePage = lazyPage(() => import('@/pages/prism/BalancePage'), 'BalancePage')
const SeasonPage = lazyPage(() => import('@/pages/prism/SeasonPage'), 'SeasonPage')
const PlanPage = lazyPage(() => import('@/pages/quests/PlanPage'), 'PlanPage')
const InboxPage = lazyPage(() => import('@/pages/quests/InboxPage'), 'InboxPage')
const MainQuestsPage = lazyPage(() => import('@/pages/quests/MainQuestsPage'), 'MainQuestsPage')
const SideQuestPage = lazyPage(() => import('@/pages/quests/SideQuestPage'), 'SideQuestPage')
const SideQuestsPage = lazyPage(() => import('@/pages/quests/SideQuestsPage'), 'SideQuestsPage')

// Once the first screen is up and the browser is idle, fetch every page chunk, so opening a page
// or switching a tab never waits for its code.
function prefetchPages() {
  for (const load of pageLoaders) void load().catch(() => undefined)
}
if (typeof window !== 'undefined') {
  const whenIdle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1500))
  if (document.readyState === 'complete') whenIdle(prefetchPages)
  else window.addEventListener('load', () => whenIdle(prefetchPages), { once: true })
}

// Paths are written in full, also inside a section, so each one reads as the address it is
// and the docs drift test can match it against docs/product/navigation.md.
export default function App() {
  return (
    // With "reduce motion" on, Motion skips transforms and layout glides (opacity still fades).
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Routes>
          {/* Focus covers the whole screen, so it sits outside the shell (no rail, tab bar, or header). */}
          <Route path="/focus" element={<FocusPage />} />
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="/journal" element={<JournalPage />} />

            <Route element={<SectionLayout section="quests" />}>
              <Route path="/quests" element={<MainQuestsPage />} />
              <Route path="/quests/side-quests" element={<SideQuestsPage />} />
              <Route path="/quests/inbox" element={<InboxPage />} />
              <Route path="/quests/plan" element={<PlanPage />} />
            </Route>
            <Route path="/quests/side-quests/:id" element={<SideQuestPage />} />

            <Route path="/habits" element={<HabitsPage />} />
            <Route path="/habits/challenges" element={<ChallengesPage />} />
            <Route path="/habit/:slug" element={<HabitPage />} />

            <Route element={<SectionLayout section="prism" />}>
              <Route path="/prism" element={<PrismPage />} />
              <Route path="/prism/week" element={<ThisWeekPage />} />
              <Route path="/prism/sleep" element={<SleepPage />} />
              <Route path="/prism/screen-time" element={<ScreenPage />} />
              <Route path="/prism/health" element={<HealthPage />} />
            </Route>
            <Route path="/prism/balance" element={<BalancePage />} />
            <Route path="/prism/season" element={<SeasonPage />} />

            <Route path="/library" element={<LibraryPage />} />
            <Route path="/library/insights" element={<LibraryInsightsPage />} />
            <Route path="/library/:category" element={<LibraryCategoryPage />} />

            <Route path="/tools" element={<ToolsPage />} />

            <Route path="/settings" element={<Redirect to="/settings/appearance" />} />
            <Route element={<SectionLayout section="settings" />}>
              <Route path="/settings/appearance" element={<AppearancePage />} />
              <Route path="/settings/screen-time" element={<ScreenTimeSetupPage />} />
              <Route path="/settings/devices" element={<DevicesPage />} />
              <Route path="/settings/claude" element={<ClaudePage />} />
              <Route path="/settings/metrics" element={<MetricsPage />} />
              <Route path="/settings/entries" element={<EntriesPage />} />
            </Route>

            {/* Ambitions and goals had pages of their own before the map. */}
            <Route path="/quests/ambitions/:id" element={<ToMap kind="ambition" />} />
            <Route path="/quests/goals/:id" element={<ToMap kind="goal" />} />

            {/* Addresses from before the rail. Each one lands on the page's new home. */}
            <Route path="/side-quests" element={<Redirect to="/quests/side-quests" />} />
            <Route path="/side-quests/:id" element={<Redirect to="/quests/side-quests/:id" />} />
            <Route path="/inbox" element={<Redirect to="/quests/inbox" />} />
            <Route path="/calendar" element={<Redirect to="/quests/plan" />} />
            <Route path="/sleep" element={<Redirect to="/prism/sleep" />} />
            <Route path="/screen" element={<Redirect to="/prism/screen-time" />} />
            <Route path="/health" element={<Redirect to="/prism/health" />} />
            {/* Prism was called Stats. */}
            <Route path="/stats" element={<Redirect to="/prism" />} />
            <Route path="/stats/week" element={<Redirect to="/prism/week" />} />
            <Route path="/stats/sleep" element={<Redirect to="/prism/sleep" />} />
            <Route path="/stats/screen-time" element={<Redirect to="/prism/screen-time" />} />
            <Route path="/stats/health" element={<Redirect to="/prism/health" />} />
            <Route path="/today" element={<Redirect to="/" />} />
            <Route path="/adventure" element={<Redirect to="/" />} />
            <Route path="/entertainment/*" element={<Redirect to="/library/*" />} />
            <Route path="/history" element={<Redirect to="/settings/entries" />} />
            <Route path="/catalog" element={<Redirect to="/settings/metrics" />} />
            <Route path="/area/:slug" element={<Redirect to="/settings/metrics" />} />
            {/* Old addresses from before the habits rebuild. */}
            <Route path="/habit" element={<Redirect to="/habits" />} />
            <Route path="/week" element={<Redirect to="/habits" />} />
            {/* Habits had Day and Week tabs before its one-page calendar. */}
            <Route path="/habits/week" element={<Redirect to="/habits" />} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </MotionConfig>
  )
}
