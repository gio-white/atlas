import { useLocation } from 'react-router-dom'

import { VoiceButton } from '@/components/capture/VoiceButton'
import { AddMenu } from '@/components/shell/AddMenu'
import { AsOfControl } from '@/components/shell/AsOfControl'
import type { HeaderProps } from '@/components/shell/Header'
import { SectionTabs } from '@/components/shell/SectionTabs'
import { TitleTrail } from '@/components/shell/TitleTrail'
import { useSphereSettings } from '@/lib/homeSphere'
import { SECTIONS } from '@/lib/nav'
import { cn, todayIso } from '@/lib/utils'

/** Plan shows the day itself, large, so its header keeps the tabs whatever day that is. */
const SHOWS_ITS_DAY = '/quests/plan'

/**
 * The header on a phone: one row with where you are and Add, a round +. Where you are is the
 * section's tabs, or the page's title. Home has the date there, and so has any other page while it
 * shows another day than today. The rest is in the orb's menu; with the orb off, Speak is here.
 */
export function PhoneHeader({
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
  const { pathname } = useLocation()
  const orb = useSphereSettings().show !== 'off'
  const hero = over === 'hero'
  const dated = hero || (asOf !== todayIso() && pathname !== SHOWS_ITS_DAY)
  return (
    <header
      className={cn(
        'orb-yields shell-header z-20 flex h-[4.25rem] items-center gap-2 px-4',
        hero ? 'absolute inset-x-0 top-0' : 'app-header sticky top-0',
      )}
    >
      <div className="flex min-w-0 flex-1 items-center">
        {dated && (
          <AsOfControl asOf={asOf} onChange={onDateChange} onOpenCalendar={onOpenCalendar} />
        )}
        {section !== null && !dated && (
          <>
            <h1 className="sr-only">{SECTIONS[section].title}</h1>
            <SectionTabs
              key={section}
              className="appear"
              section={section}
              search={search}
              inboxCount={inboxCount}
              short
            />
          </>
        )}
        {!hero && (dated || section === null) && (
          <TitleTrail
            key={`${destination} ${title.title}`}
            destination={destination}
            title={title}
            search={search}
            bead={false}
            className={dated ? 'sr-only' : undefined}
          />
        )}
      </div>
      <VoiceButton inOrb={orb} />
      <AddMenu pageActions={pageActions} onTask={onTask} onEntry={onEntry} round />
    </header>
  )
}
