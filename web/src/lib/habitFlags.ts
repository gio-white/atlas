import { Eye, Leaf, type LucideIcon, Star } from 'lucide-react'

import type { HabitFlag } from '@/lib/api'

/** A flag as the Habits page shows it: its name, what it means, its icon and colours. */
export type FlagLook = {
  label: string
  hint: string
  icon: LucideIcon
  /** The icon's colour. */
  text: string
  /** The small badge on a habit's icon. */
  badge: string
  /** The habit's row in the list and the calendar: a soft wash and rim in the flag's colour. */
  wash: string
}

/** The flags in menu order (docs/domain/habits.md, Flags). */
export const HABIT_FLAGS: HabitFlag[] = ['priority', 'watch', 'steady']

export const FLAG_LOOK: Record<HabitFlag, FlagLook> = {
  priority: {
    label: 'Priority',
    hint: 'Working on it now. Listed first.',
    icon: Star,
    text: 'text-accent',
    badge: 'bg-accent-strong text-on-accent',
    wash: 'shadow-[inset_3px_0_0_var(--accent-strong)]',
  },
  watch: {
    label: 'Watch',
    hint: 'Slipping. Keep an eye on it.',
    icon: Eye,
    text: 'text-bad',
    badge: 'bg-data-bad text-white',
    wash: 'shadow-[inset_3px_0_0_var(--data-bad)]',
  },
  steady: {
    label: 'Steady',
    hint: 'Running on its own.',
    icon: Leaf,
    text: 'text-cyan',
    badge: 'bg-cyan-strong text-white',
    wash: 'shadow-[inset_3px_0_0_var(--cyan-strong)]',
  },
}

/** A habit's flag in words, for screen readers: ", flagged Priority", or nothing. */
export function flagWords(flag: HabitFlag | null | undefined): string {
  return flag ? `, flagged ${FLAG_LOOK[flag].label}` : ''
}

/**
 * Habits flagged Priority come first, in their own order; the rest keep theirs. Only the order of
 * the list and the calendar changes, nothing about how a habit is judged.
 */
export function priorityFirst<T extends { habit: { flag?: HabitFlag | null } }>(rows: T[]): T[] {
  return [
    ...rows.filter((row) => row.habit.flag === 'priority'),
    ...rows.filter((row) => row.habit.flag !== 'priority'),
  ]
}
