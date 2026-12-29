import { VoiceButton } from '@/components/capture/VoiceButton'
import { AddMenu } from '@/components/shell/AddMenu'
import { AsOfControl } from '@/components/shell/AsOfControl'
import { FocusButton } from '@/components/shell/FocusButton'
import { FullscreenButton } from '@/components/shell/FullscreenButton'
import { PhoneHeader } from '@/components/shell/PhoneHeader'
import { SectionTabs } from '@/components/shell/SectionTabs'
import { StyleButton } from '@/components/shell/StyleButton'
import { TitleTrail } from '@/components/shell/TitleTrail'
import type { AddAction } from '@/components/shell/useHeaderAdd'
import type { OpenCalendar } from '@/lib/asOf'
import type { DestinationId, PageTitle, SectionId } from '@/lib/nav'
import { TABLET, useMediaQuery, usePhone } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'

export type HeaderProps = {
  /** Where the header sits: over Home's hero (no bar, no title) or over any other page. */
  over: 'hero' | 'page'
  /** The destination the page belongs to; its dock icon marks the title. */
  destination: DestinationId
  title: PageTitle
  section: SectionId | null
  asOf: string
  /** The page shows this day only (`SEASON_PATH`). */
  oneDay?: boolean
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
 * The app's header, the same compact row on every page but Home. Left: the date as a frosted
 * capsule (also the "As of" control, with its small calendar) and the page's title (`TitleTrail`). Centre: the section's
 * tabs, on a section's tab. Right: Focus and Full screen (glass icon buttons), Speak (a cyan glass
 * pill) and Add (a quiet glass pill, offering first what the page creates). On Home the hero
 * carries the date and greeting, so the header there floats over it with only Style, Full screen,
 * Speak and Add. A phone has a shorter row of its own (`PhoneHeader`).
 */
export function Header(props: HeaderProps) {
  return usePhone() ? <PhoneHeader {...props} /> : <WideHeader {...props} />
}

function WideHeader({
  over,
  destination,
  title,
  section,
  asOf,
  oneDay = false,
  onDateChange,
  onOpenCalendar,
  search,
  inboxCount,
  pageActions,
  onTask,
  onEntry,
}: HeaderProps) {
  const hero = over === 'hero'
  // A tablet has the phone's names: the full ones don't fit beside the date and the buttons.
  const tablet = useMediaQuery(TABLET)
  return (
    <header
      className={cn(
        'orb-yields z-20 px-6 py-3',
        hero ? 'absolute inset-x-0 top-0' : 'app-header sticky top-0',
      )}
    >
      {/* The row keeps one height on every page (HEADER_SPACE in Layout), so changing page never
          moves what is under the header. The date and icon on the left and the buttons keep their room; where the tabs don't fit
          beside them, the tabs scroll sideways. */}
      <div className="grid h-11 grid-cols-[minmax(5.5rem,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-x-3">
        <div className="flex min-w-0 items-center gap-5">
          {!hero && (
            <AsOfControl
              asOf={asOf}
              onChange={onDateChange}
              onOpenCalendar={onOpenCalendar}
              fixed={oneDay}
            />
          )}
          {!hero && (
            <TitleTrail
              destination={destination}
              title={title}
              search={search}
              beside={section !== null}
              // The lit tab says where you are; the date needs the room.
              className={tablet && section !== null ? 'sr-only' : undefined}
            />
          )}
        </div>
        {section !== null && (
          <SectionTabs
            section={section}
            search={search}
            inboxCount={inboxCount}
            short={tablet}
            className="col-start-2 justify-self-center"
          />
        )}
        <div className="col-start-3 row-start-1 flex shrink-0 items-center gap-2 justify-self-end">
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
