import { CircleAlert } from 'lucide-react'

import type { SessionActions } from '@/components/quests/time/SessionRow'
import { SessionRow } from '@/components/quests/time/SessionRow'
import type { TodayQuests } from '@/lib/api'

import { HomeBlock } from './HomeBlock'

type QuestBlockProps = {
  today: TodayQuests | null
  search: string
  className?: string
}

/** Sessions whose time has passed without an answer. Shown only when there are some. */
export function ToConfirmBlock({
  today,
  search,
  actions,
  className,
}: QuestBlockProps & { actions: SessionActions }) {
  if (today === null || today.unconfirmed.length === 0) return null
  const count = today.unconfirmed.length
  return (
    <HomeBlock
      id="to-confirm"
      title="To confirm"
      icon={CircleAlert}
      tone="accent"
      search={search}
      className={`border-warn/40 ${className ?? ''}`}
    >
      <p className="text-sm text-muted">
        {count === 1 ? '1 session to confirm' : `${count} sessions to confirm`}
      </p>
      <ol className="flex flex-col gap-3">
        {today.unconfirmed.map((item) => (
          <SessionRow key={item.block.id} item={item} actions={actions} showDay unconfirmed />
        ))}
      </ol>
    </HomeBlock>
  )
}
