import { VoiceButton } from '@/components/capture/VoiceButton'
import { SegmentedNav } from '@/components/glass/SegmentedNav'
import { AddMenu } from '@/components/shell/AddMenu'
import { AsOfControl } from '@/components/shell/AsOfControl'
import { FocusButton } from '@/components/shell/FocusButton'
import { StyleButton } from '@/components/shell/StyleButton'
import { INBOX_PATH, SECTIONS, type SectionId } from '@/lib/nav'
import { cn } from '@/lib/utils'

type HeaderProps = {
  /** Where the header sits: over Home's hero (no bar), over the chosen background (Habits, a
   * clear bar), or over a plain page. */
  over: 'hero' | 'backdrop' | 'page'
  section: SectionId | null
  asOf: string
  onDateChange: (value: string) => void
  search: string
  inboxCount: number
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
                'bead inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] leading-none',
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
 * The app's header, one compact row. Left: the date as a frosted capsule (also the "As of"
 * control) and, on a section's tab, the section's title. Centre: the section's tabs. Right:
 * Focus (a glass icon button), Speak (a cyan glass pill) and Add (an amber glass pill). On a
 * phone the tabs drop to a second row. On Home the date moves under the hero's clock and Focus
 * gives way to the hero's tiles; Style takes their place.
 */
export function Header({
  over,
  section,
  asOf,
  onDateChange,
  search,
  inboxCount,
  onTask,
  onEntry,
}: HeaderProps) {
  const hero = over === 'hero'
  return (
    <header
      className={cn(
        'z-20 px-4 py-3 md:px-6',
        hero
          ? 'absolute inset-x-0 top-0'
          : over === 'backdrop'
            ? 'sticky top-0 bg-canvas/30 backdrop-blur-md'
            : 'app-header sticky top-0',
      )}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="flex min-w-0 items-center gap-3 md:gap-5">
          {!hero && <AsOfControl asOf={asOf} onChange={onDateChange} />}
          {section !== null && (
            // On a phone the tabs below already say where you are, so the title makes room.
            <h1 className="sr-only truncate font-display text-xl font-bold tracking-tight text-ink sm:not-sr-only">
              {SECTIONS[section].title}
            </h1>
          )}
        </div>
        {section !== null && (
          <SectionTabs
            section={section}
            search={search}
            inboxCount={inboxCount}
            className="col-span-2 row-start-2 justify-self-center md:col-span-1 md:col-start-2 md:row-start-1"
          />
        )}
        <div className="col-start-2 row-start-1 flex shrink-0 items-center gap-2 justify-self-end md:col-start-3">
          {hero && <StyleButton />}
          {!hero && <FocusButton />}
          <VoiceButton />
          <AddMenu onTask={onTask} onEntry={onEntry} />
        </div>
      </div>
    </header>
  )
}
