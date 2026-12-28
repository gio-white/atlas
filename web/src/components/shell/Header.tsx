import { ChevronRight } from 'lucide-react'
import { motion } from 'motion/react'
import { Link } from 'react-router-dom'

import { VoiceButton } from '@/components/capture/VoiceButton'
import { SegmentedNav } from '@/components/glass/SegmentedNav'
import { AddMenu } from '@/components/shell/AddMenu'
import { AsOfControl } from '@/components/shell/AsOfControl'
import { DOCK_ICONS } from '@/components/shell/DockIcons'
import { FocusButton } from '@/components/shell/FocusButton'
import { FullscreenButton } from '@/components/shell/FullscreenButton'
import { StyleButton } from '@/components/shell/StyleButton'
import type { AddAction } from '@/components/shell/useHeaderAdd'
import type { OpenCalendar } from '@/lib/asOf'
import { type DestinationId, INBOX_PATH, type PageTitle, SECTIONS, type SectionId } from '@/lib/nav'
import { cn } from '@/lib/utils'

type HeaderProps = {
  /** Where the header sits: over Home's hero (no bar, no title) or over any other page. */
  over: 'hero' | 'page'
  /** The destination the page belongs to; its dock icon marks the title. */
  destination: DestinationId
  title: PageTitle
  section: SectionId | null
  asOf: string
  onDateChange: (value: string) => void
  /** Opens the large calendar on a day, growing out of `from`. */
  onOpenCalendar: OpenCalendar
  search: string
  inboxCount: number
  pageActions: AddAction[]
  onTask: () => void
  onEntry: () => void
}

/**
 * The section's tabs as a glass segmented control, with the Inbox count as an amber glass bead.
 * The bead keeps its slot (hidden) while the count loads or reads 0, so the capsule never changes
 * width and the tabs never slide. Quests sets Plan apart with a thin divider.
 */
function SectionTabs({
  section,
  search,
  inboxCount,
  className,
}: {
  section: SectionId
  search: string
  inboxCount: number
  className?: string
}) {
  const { title, tabs } = SECTIONS[section]
  return (
    <SegmentedNav
      label={title}
      search={search}
      className={className}
      segments={tabs.map((tab, index) => ({
        label: tab.label,
        to: tab.to,
        dividerBefore: section === 'quests' && index === tabs.length - 1,
        badge:
          tab.to === INBOX_PATH ? (
            <span
              aria-hidden={inboxCount > 0 ? undefined : true}
              className={cn(
                'bead inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-2xs leading-none',
                inboxCount === 0 && 'invisible',
              )}
            >
              {inboxCount}
              <span className="sr-only"> to sort</span>
            </span>
          ) : undefined,
      }))}
    />
  )
}

/**
 * The page's title: the destination's dock icon on a small warm glass bead, then, on a page
 * inside another (a habit, a Library category), the page above as a quiet link and a chevron,
 * then the page's name in bold. A quest's page holds its own name, so there the trail stops at
 * the page above, as a link with a chevron after it. Pointing at it plays the icon's
 * motion, as in the dock.
 */
function TitleTrail({
  destination,
  title,
  search,
  className,
}: {
  destination: DestinationId
  title: PageTitle
  search: string
  className?: string
}) {
  const Icon = DOCK_ICONS[destination]
  return (
    <motion.div
      initial={false}
      animate="rest"
      whileHover="play"
      className={cn('appear flex min-w-0 items-center gap-2.5', className)}
    >
      <span
        aria-hidden
        className="title-bead flex size-8 shrink-0 items-center justify-center rounded-full"
      >
        <span className="flex size-[18px]">
          <Icon />
        </span>
      </span>
      {title.parent !== null && (
        <>
          <Link
            to={{ pathname: title.parent.to, search }}
            className="shrink-0 rounded-full font-display text-xl font-semibold text-[var(--glass-ink-dim)] hover:text-ink focus-visible:outline-none"
          >
            {title.parent.label}
          </Link>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-[var(--glass-ink-dim)]" />
        </>
      )}
      <h1 className="min-w-0 truncate font-display text-xl font-bold tracking-tight text-ink">
        {title.to === undefined ? (
          title.title
        ) : (
          <Link
            to={{ pathname: title.to, search }}
            className="hover:text-accent focus-visible:text-accent focus-visible:outline-none"
          >
            {title.title}
          </Link>
        )}
      </h1>
      {title.to !== undefined && (
        <ChevronRight aria-hidden className="size-4 shrink-0 text-[var(--glass-ink-dim)]" />
      )}
    </motion.div>
  )
}

/**
 * The app's header, the same compact row on every page but Home. Left: the date as a frosted
 * capsule (also the "As of" control, with its small calendar) and the page's title (`TitleTrail`). Centre: the section's
 * tabs, on a section's tab. Right: Focus and Full screen (glass icon buttons), Speak (a cyan glass
 * pill) and Add (a quiet glass pill, offering first what the page creates). On a phone the title, or the tabs where there are some, drop to a
 * second row. On Home the hero carries the date and greeting, so the header there floats over it
 * with only Style, Full screen, Speak and Add.
 */
export function Header({
  over,
  destination,
  title,
  section,
  asOf,
  onDateChange,
  onOpenCalendar,
  search,
  inboxCount,
  pageActions,
  onTask,
  onEntry,
}: HeaderProps) {
  const hero = over === 'hero'
  return (
    <header
      className={cn(
        'orb-yields shell-header z-20 px-4 py-3 md:px-6',
        hero ? 'absolute inset-x-0 top-0' : 'app-header sticky top-0',
      )}
    >
      {/* The rows keep one height on every page (HEADER_SPACE in Layout), so changing page never
          moves what is under the header. The date and icon on the left and the buttons keep their room; where the tabs don't fit
          beside them, the tabs scroll sideways. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[2.25rem_2.75rem] items-center gap-x-2 gap-y-2.5 md:gap-x-3 md:grid-cols-[minmax(5.5rem,1fr)_minmax(0,auto)_minmax(max-content,1fr)] md:grid-rows-[2.75rem]">
        {/* On a phone this group dissolves into the grid, so the title can take the second row. */}
        <div className="contents md:flex md:min-w-0 md:items-center md:gap-5">
          {!hero && (
            <AsOfControl asOf={asOf} onChange={onDateChange} onOpenCalendar={onOpenCalendar} />
          )}
          {!hero && (
            <TitleTrail
              key={`${destination} ${title.title}`}
              destination={destination}
              title={title}
              search={search}
              className={
                section !== null
                  ? 'sr-only md:not-sr-only md:flex'
                  : 'col-span-2 row-start-2 md:col-span-1 md:row-start-1'
              }
            />
          )}
        </div>
        {section !== null && (
          <SectionTabs
            key={section}
            section={section}
            search={search}
            inboxCount={inboxCount}
            className="appear col-span-2 row-start-2 justify-self-center md:col-span-1 md:col-start-2 md:row-start-1"
          />
        )}
        <div className="col-start-2 row-start-1 flex shrink-0 items-center gap-1.5 justify-self-end md:gap-2 md:col-start-3">
          {hero && <StyleButton />}
          {!hero && <FocusButton />}
          <FullscreenButton />
          <VoiceButton />
          <AddMenu pageActions={pageActions} onTask={onTask} onEntry={onEntry} />
        </div>
      </div>
    </header>
  )
}
