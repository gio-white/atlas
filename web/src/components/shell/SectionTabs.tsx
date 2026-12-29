import { SegmentedNav } from '@/components/glass/SegmentedNav'
import { INBOX_PATH, SECTIONS, type SectionId } from '@/lib/nav'
import { cn } from '@/lib/utils'

/**
 * The section's tabs as a glass segmented control, with the Inbox count as an amber glass bead.
 * The bead keeps its slot (hidden) while the count loads or reads 0, so the capsule never changes
 * width and the tabs never slide. Quests sets Plan apart with a thin divider. `short` is for a
 * phone: shorter names, closer together, so they share one row with Add.
 */
export function SectionTabs({
  section,
  search,
  inboxCount,
  short = false,
  className,
}: {
  section: SectionId
  search: string
  inboxCount: number
  short?: boolean
  className?: string
}) {
  const { title, tabs } = SECTIONS[section]
  return (
    <SegmentedNav
      label={title}
      search={search}
      className={cn(short && (tabs.length > 4 ? '[&_a]:px-2' : '[&_a]:px-3'), className)}
      segments={tabs.map((tab, index) => ({
        label: short ? (tab.short ?? tab.label) : tab.label,
        to: tab.to,
        within: tab.pages?.map((page) => page.to),
        dividerBefore: !short && section === 'quests' && index === tabs.length - 1,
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
