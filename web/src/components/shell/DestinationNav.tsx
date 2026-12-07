import {
  ChartColumn,
  House,
  Library,
  type LucideIcon,
  Map as MapIcon,
  Mountain,
  Repeat,
  Settings,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { DESTINATIONS, type Destination, type DestinationId, SETTINGS } from '@/lib/nav'
import { cn } from '@/lib/utils'

// None of these is a quest level icon (compass, flag, diamond, bookmark, scroll).
const ICONS: Record<DestinationId, LucideIcon> = {
  home: House,
  quests: MapIcon,
  habits: Repeat,
  stats: ChartColumn,
  library: Library,
  settings: Settings,
}

type NavProps = {
  active: DestinationId
  /** The query string to carry (the "As of" date), without the leading `?`. */
  search: string
  inboxCount: number
}

function DestinationLink({
  destination,
  active,
  search,
  inboxCount,
  className,
}: NavProps & { destination: Destination; className?: string }) {
  const Icon = ICONS[destination.id]
  const current = active === destination.id
  const badge = destination.id === 'quests' && inboxCount > 0 ? inboxCount : null
  return (
    <Link
      to={{ pathname: destination.to, search }}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'flex flex-col items-center justify-center gap-1 rounded-xl text-[11px] leading-none font-medium motion-safe:transition-colors motion-safe:duration-200 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
        current ? 'text-accent' : 'text-muted hover:text-ink',
        className,
      )}
    >
      <span className="relative">
        <Icon className="size-5" aria-hidden />
        {badge !== null && (
          <span className="absolute -top-1.5 left-3.5 min-w-4 rounded-full bg-accent px-1 py-0.5 text-center text-[10px] leading-none font-semibold text-on-accent tabular-nums">
            {badge}
          </span>
        )}
      </span>
      <span>
        {destination.label}
        {badge !== null && <span className="sr-only">, {badge} in your Inbox to sort</span>}
      </span>
    </Link>
  )
}

/** One icon on the slim rail: the label is its accessible name and its tooltip. */
function RailLink({
  destination,
  active,
  search,
  inboxCount,
}: NavProps & { destination: Destination }) {
  const Icon = ICONS[destination.id]
  const current = active === destination.id
  const badge = destination.id === 'quests' && inboxCount > 0 ? inboxCount : null
  return (
    <Link
      to={{ pathname: destination.to, search }}
      aria-current={current ? 'page' : undefined}
      title={destination.label}
      className={cn(
        'relative flex size-10 items-center justify-center rounded-lg border motion-safe:transition-colors motion-safe:duration-100 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
        current
          ? 'border-accent-strong/60 bg-accent-strong/20 text-accent'
          : 'border-transparent text-muted hover:bg-raised hover:text-ink',
      )}
    >
      <Icon className="size-5" aria-hidden />
      <span className="sr-only">
        {destination.label}
        {badge !== null && <>, {badge} in your Inbox to sort</>}
      </span>
      {badge !== null && (
        <span
          aria-hidden
          className="absolute -top-1 -right-1 min-w-4 rounded-full bg-accent-strong px-1 py-0.5 text-center text-[10px] leading-none font-semibold text-white tabular-nums"
        >
          {badge}
        </span>
      )}
    </Link>
  )
}

/**
 * The slim left rail on wide screens: the Atlas mark, then an icon for each of the five
 * destinations, with Settings at the bottom. Each icon names itself on hover and to a screen
 * reader.
 */
export function Rail(props: NavProps) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-16 flex-col items-center border-r border-line bg-sidebar py-5 md:flex">
      <span
        className="mb-6 flex size-9 items-center justify-center rounded-lg border border-accent-strong/50 bg-accent-strong/15 text-accent"
        title="Atlas"
      >
        <Mountain className="size-5" aria-hidden />
        <span className="sr-only">Atlas</span>
      </span>
      <nav aria-label="Primary" className="flex flex-1 flex-col items-center gap-2">
        {DESTINATIONS.map((destination) => (
          <RailLink key={destination.id} destination={destination} {...props} />
        ))}
        <div className="mt-auto">
          <RailLink destination={SETTINGS} {...props} />
        </div>
      </nav>
    </aside>
  )
}

/** The same five destinations as a bottom tab bar on narrow screens. */
export function BottomBar(props: NavProps) {
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {DESTINATIONS.map((destination) => (
        <DestinationLink
          key={destination.id}
          destination={destination}
          className="min-h-14 rounded-none"
          {...props}
        />
      ))}
    </nav>
  )
}
