import { useState } from 'react'

import { DayNode } from '@/components/habits/matrix/DayNode'
import { HabitDetailDialog } from '@/components/habits/matrix/HabitDetailDialog'
import { TargetRing } from '@/components/habits/matrix/TargetRing'
import type { useDayActions } from '@/components/habits/useDayActions'
import type { HabitFreeze, HabitsSpanView } from '@/lib/api'
import { parseIsoDate } from '@/lib/dates'
import { priorityFirst } from '@/lib/habitFlags'
import {
  cellAction,
  DAY_STATUS_LABEL,
  ownDayFreeze,
  reasonLine,
  rowActions,
  shortDay,
} from '@/lib/habits'
import { cn } from '@/lib/utils'

/**
 * Home's Habits card as a small Habits matrix: this week's days as pills for each habit, today
 * outlined, and the target ring. Tap a day to tick it; tap a habit's name to open the same
 * detail as on Habits (a window, or a bottom sheet on a phone).
 */
export function HabitsMiniMatrix({
  week,
  freezes,
  actions,
  onChanged,
}: {
  week: HabitsSpanView
  freezes: HabitFreeze[]
  actions: ReturnType<typeof useDayActions>
  onChanged: () => Promise<void>
}) {
  const [open, setOpen] = useState<string | null>(null)
  const rows = priorityFirst(week.rows)
  const today = week.as_of
  const days = rows[0]?.days.map((result) => result.day) ?? []
  const openRow = rows.find((row) => row.habit.slug === open) ?? null
  return (
    <div className="flex flex-col gap-1.5">
      <div
        aria-hidden
        className="grid grid-cols-[minmax(0,1fr)_repeat(7,1rem)_1.75rem] items-end gap-x-[3px] px-2.5 text-center text-[10px] text-muted"
      >
        <span />
        {days.map((day) => (
          <span key={day} className={cn('font-medium', day === today && 'text-[var(--hm-peach)]')}>
            {parseIsoDate(day).toLocaleDateString('en-GB', { weekday: 'narrow' })}
          </span>
        ))}
        <span />
      </div>
      <ul aria-label="Habits this week" className="flex flex-col gap-1.5">
        {rows.map((row, rowIndex) => {
          const { habit } = row
          return (
            <li
              key={habit.slug}
              className="hm-glass grid grid-cols-[minmax(0,1fr)_repeat(7,1rem)_1.75rem] items-center gap-x-[3px] rounded-[16px] px-2.5 py-1.5"
            >
              <button
                type="button"
                onClick={() => setOpen(habit.slug)}
                className="mr-1.5 min-w-0 truncate rounded-lg py-0.5 text-left text-sm font-medium text-ink hover:text-[var(--hm-peach)] focus-visible:ring-2 focus-visible:ring-[var(--hm-peach)] focus-visible:outline-none"
              >
                {habit.name}
              </button>
              {row.days.map((original, col) => {
                const result = actions.shown(habit.slug, original)
                const reason = reasonLine({ habit, result })
                return (
                  <span
                    key={result.day}
                    className={cn(
                      'rounded-full',
                      result.day === today && 'ring-1 ring-[var(--hm-peach)]/60',
                    )}
                  >
                    <DayNode
                      result={result}
                      label={`${habit.name}, ${shortDay(result.day)}: ${DAY_STATUS_LABEL[result.status]}${
                        reason === null ? '' : `, ${reason}`
                      }`}
                      kind={cellAction(result, habit.rule.check)}
                      actions={rowActions(
                        result,
                        ownDayFreeze(freezes, habit.slug, result.day) !== undefined,
                      )}
                      busy={actions.isBusy(habit.slug, result.day)}
                      compact={false}
                      mini
                      tabbable
                      position={{ row: rowIndex, col }}
                      onToggle={() => actions.toggle(habit.slug, result)}
                      onAction={(action) => actions.act(habit.slug, result.day, action, freezes)}
                      onKeyDown={() => undefined}
                    />
                  </span>
                )
              })}
              <TargetRing target={row.target} span="week" size={28} className="justify-self-end" />
            </li>
          )
        })}
      </ul>
      <HabitDetailDialog
        row={openRow}
        span="week"
        asOf={today}
        onClose={() => setOpen(null)}
        onChanged={onChanged}
      />
    </div>
  )
}
