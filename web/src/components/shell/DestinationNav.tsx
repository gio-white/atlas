import {
  ChartColumn,
  House,
  Library,
  type LucideIcon,
  Map as MapIcon,
  Repeat,
  Settings,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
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

function inboxBadge(destination: Destination, inboxCount: number): number | null {
  return destination.id === 'quests' && inboxCount > 0 ? inboxCount : null
}

/** The Inbox count on the Quests icon. */
function Badge({ count }: { count: number }) {
  return (
    <span
      aria-hidden
      className="absolute -top-1 -right-1.5 min-w-4 rounded-full bg-accent-strong px-1 py-0.5 text-center text-[10px] leading-none font-semibold text-white tabular-nums shadow-sm"
    >
      {count}
    </span>
  )
}

/**
 * One icon in a glass bar: the label is its accessible name, and on the rail its tooltip. With
 * `labelled` (the phone tab bar) the label also shows under the icon.
 */
function GlassLink({
  destination,
  active,
  search,
  inboxCount,
  labelled = false,
  className,
}: NavProps & { destination: Destination; labelled?: boolean; className?: string }) {
  const Icon = ICONS[destination.id]
  const current = active === destination.id
  const badge = inboxBadge(destination, inboxCount)
  return (
    <Link
      to={{ pathname: destination.to, search }}
      aria-current={current ? 'page' : undefined}
      title={labelled ? undefined : destination.label}
      className={cn(
        'glass-item flex flex-col items-center justify-center gap-0.5 rounded-full motion-safe:transition-[background-color,color] motion-safe:duration-200 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
        current ? 'text-accent' : 'text-muted hover:text-ink',
        className,
      )}
    >
      <span className="relative">
        <Icon className="size-5" strokeWidth={current ? 2.25 : 2} aria-hidden />
        {badge !== null && <Badge count={badge} />}
      </span>
      {labelled ? (
        <span className="text-[10px] leading-none font-medium">
          {destination.label}
          {badge !== null && <span className="sr-only">, {badge} in your Inbox to sort</span>}
        </span>
      ) : (
        <span className="sr-only">
          {destination.label}
          {badge !== null && <>, {badge} in your Inbox to sort</>}
        </span>
      )}
    </Link>
  )
}

/** Settings on its own small glass button, bottom left. */
function SettingsButton({ className, ...props }: NavProps & { className?: string }) {
  return (
    <Glass
      as="nav"
      aria-label="Settings"
      radius={999}
      className={cn('fixed z-30 rounded-full p-1', className)}
    >
      <GlassLink destination={SETTINGS} className="size-11" {...props} />
    </Glass>
  )
}

/**
 * On screens 768px and wider: the five destinations as a floating liquid glass pill, centred on
 * the left edge over the page's background, and Settings as its own glass button bottom left.
 * Each icon names itself on hover and to a screen reader.
 */
export function Rail(props: NavProps) {
  return (
    <div className="hidden md:block">
      <Glass
        as="nav"
        aria-label="Primary"
        radius={999}
        className="fixed top-1/2 left-4 z-30 flex -translate-y-1/2 flex-col gap-1 rounded-full p-1.5"
      >
        {DESTINATIONS.map((destination) => (
          <GlassLink
            key={destination.id}
            destination={destination}
            className="size-11"
            {...props}
          />
        ))}
      </Glass>
      <SettingsButton className="bottom-4 left-4" {...props} />
    </div>
  )
}

/**
 * On narrower screens: the same five destinations as a floating glass tab bar at the bottom,
 * icon over label, with the Settings button beside it on the left.
 */
export function BottomBar(props: NavProps) {
  const bottom = 'bottom-[calc(0.75rem+env(safe-area-inset-bottom))]'
  return (
    <div className="md:hidden">
      <SettingsButton className={cn('left-3', bottom)} {...props} />
      <Glass
        as="nav"
        aria-label="Primary"
        radius={999}
        className={cn(
          'fixed right-3 left-[4.75rem] z-30 grid grid-cols-5 rounded-full p-1',
          bottom,
        )}
      >
        {DESTINATIONS.map((destination) => (
          <GlassLink
            key={destination.id}
            destination={destination}
            labelled
            className="h-11"
            {...props}
          />
        ))}
      </Glass>
    </div>
  )
}
