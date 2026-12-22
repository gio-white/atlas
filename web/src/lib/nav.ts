import { categoryFor, categoryFromPath } from './library'

/**
 * The app's map: the destinations on the rail (and the phone tab bar) and the tabs inside
 * each one. Labels follow docs/product/navigation.md; a path here must have a route in
 * `App.tsx`.
 */

export type DestinationId = 'home' | 'quests' | 'habits' | 'stats' | 'library' | 'settings'

export type Destination = {
  id: DestinationId
  label: string
  to: string
  /** Path prefixes that light this destination up. Home is matched exactly, not by prefix. */
  owns: readonly string[]
}

/** The five destinations, in rail order. Settings is separate: it sits apart on the rail. */
// Stats and Settings open their first tab directly: through the redirect the page would fade in
// twice.
export const DESTINATIONS: readonly Destination[] = [
  // Earlier notes (`/journal`) is reached from Home's note, so it lights Home up.
  { id: 'home', label: 'Home', to: '/', owns: ['/journal'] },
  { id: 'quests', label: 'Quests', to: '/quests', owns: ['/quests'] },
  { id: 'habits', label: 'Habits', to: '/habits', owns: ['/habits', '/habit'] },
  { id: 'stats', label: 'Stats', to: '/stats/week', owns: ['/stats'] },
  { id: 'library', label: 'Library', to: '/library', owns: ['/library'] },
]

export const SETTINGS: Destination = {
  id: 'settings',
  label: 'Settings',
  to: '/settings/appearance',
  owns: ['/settings'],
}

export type SectionId = 'quests' | 'habits' | 'library' | 'stats' | 'settings'

type Tab = { label: string; to: string }

export type Section = { title: string; tabs: readonly Tab[] }

export const SECTIONS: Record<SectionId, Section> = {
  quests: {
    title: 'Quests',
    tabs: [
      { label: 'Main quests', to: '/quests' },
      { label: 'Side quests', to: '/quests/side-quests' },
      { label: 'Inbox', to: '/quests/inbox' },
      { label: 'Plan', to: '/quests/plan' },
    ],
  },
  habits: {
    title: 'Habits',
    tabs: [
      { label: 'Habits', to: '/habits' },
      { label: 'Challenges', to: '/habits/challenges' },
    ],
  },
  library: {
    title: 'Library',
    tabs: [
      { label: 'Shelf', to: '/library' },
      { label: 'Videos', to: '/library/videos' },
      { label: 'Books', to: '/library/books' },
      { label: 'Podcasts', to: '/library/podcasts' },
      { label: 'Music', to: '/library/music' },
      { label: 'Insights', to: '/library/insights' },
    ],
  },
  stats: {
    title: 'Stats',
    tabs: [
      { label: 'This week', to: '/stats/week' },
      { label: 'Sleep', to: '/stats/sleep' },
      { label: 'Screen time', to: '/stats/screen-time' },
      { label: 'Health', to: '/stats/health' },
    ],
  },
  settings: {
    title: 'Settings',
    tabs: [
      { label: 'Appearance', to: '/settings/appearance' },
      { label: 'Screen time setup', to: '/settings/screen-time' },
      { label: 'Devices', to: '/settings/devices' },
      { label: 'Metrics', to: '/settings/metrics' },
      { label: 'All entries', to: '/settings/entries' },
    ],
  },
}

export const INBOX_PATH = '/quests/inbox'

function owns(destination: Destination, pathname: string): boolean {
  return destination.owns.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

/** The destination a page belongs to, so the rail can mark it. Unknown paths belong to Home. */
export function activeDestination(pathname: string): DestinationId {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (owns(SETTINGS, path)) return 'settings'
  return DESTINATIONS.find((destination) => owns(destination, path))?.id ?? 'home'
}

/** A destination's name as the dock shows it. */
export function destinationLabel(id: DestinationId): string {
  return DESTINATIONS.find((destination) => destination.id === id)?.label ?? SETTINGS.label
}

/**
 * The section whose tab a page is, so the header can show the section's title and tabs. A
 * detail page inside a destination (a goal, a side quest) is no tab, so it gets `null`.
 */
export function sectionFor(pathname: string): SectionId | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  for (const [id, section] of Object.entries(SECTIONS) as [SectionId, Section][]) {
    if (section.tabs.some((tab) => tab.to === path)) return id
  }
  return null
}

/** A page's title as the header shows it: the page's name, and the page it sits under. */
export type PageTitle = {
  title: string
  /** The page above this one (a detail page's list), shown before the title as a link. */
  parent: { label: string; to: string } | null
  /** Set when the title is the page above and the page names itself (a goal's card holds its own
   * name): the title is then a link, followed by a chevron. */
  to?: string
}

/**
 * The header's title for a page, from its address alone: the section's name on a section's tab,
 * the destination's name on a destination, and "parent › page" on a page inside one (a
 * habit, a Library category, earlier notes). A page that knows a better name once its data is in
 * (a habit's name) passes it with `useHeaderTitle`.
 */
export function pageTitle(pathname: string): PageTitle {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const section = sectionFor(path)
  if (section !== null) return { title: SECTIONS[section].title, parent: null }
  const quests = { label: 'Quests', to: '/quests' }
  const habits = { label: 'Habits', to: '/habits' }
  const library = { label: 'Library', to: '/library' }
  // These pages hold their own name, large, so the header only leads back up. A goal in an
  // ambition names the ambition here (`useHeaderTitle`).
  if (path.startsWith('/quests/ambitions/') || path.startsWith('/quests/goals/'))
    return { title: 'Quests', parent: null, to: '/quests' }
  if (path.startsWith('/quests/side-quests/'))
    return { title: 'Side quests', parent: quests, to: '/quests/side-quests' }
  if (path.startsWith('/habit/')) return { title: 'Habit', parent: habits }
  if (path === '/journal') return { title: 'Earlier notes', parent: { label: 'Home', to: '/' } }
  if (path.startsWith('/library/')) {
    const category = categoryFromPath(path.slice('/library/'.length))
    if (category !== null) return { title: categoryFor(category).label, parent: library }
  }
  const id = activeDestination(path)
  const destination = id === 'settings' ? SETTINGS : DESTINATIONS.find((d) => d.id === id)
  return { title: destination?.label ?? 'Atlas', parent: null }
}
