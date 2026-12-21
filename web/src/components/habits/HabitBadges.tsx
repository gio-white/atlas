import { type LucideIcon, Moon, Repeat, Sun, Sunrise } from 'lucide-react'

import type { Habit, TimeOfDay } from '@/lib/api'
import { FLAG_LOOK } from '@/lib/habitFlags'
import { cn } from '@/lib/utils'

/** A habit's badge: its time of day, so a list reads as the shape of a day. */
export const TIME_OF_DAY_ICON: Record<TimeOfDay, LucideIcon> = {
  morning: Sunrise,
  afternoon: Sun,
  evening: Moon,
  anytime: Repeat,
}

/** The small flag mark on a habit's icon: Priority, Watch, or Steady; nothing when unflagged. */
export function FlagBadge({ flag }: { flag: Habit['flag'] }) {
  const look = flag ? FLAG_LOOK[flag] : null
  const FlagIcon = look?.icon
  return (
    <span
      className={cn(
        'absolute -top-1 -right-1 grid size-4 place-items-center rounded-full ring-2 ring-[var(--glass-solid)] motion-safe:transition-[opacity,transform] motion-safe:duration-200',
        look ? cn(look.badge, 'scale-100 opacity-100') : 'scale-50 opacity-0',
      )}
    >
      {FlagIcon && <FlagIcon className="size-2.5" strokeWidth={2.5} />}
    </span>
  )
}
