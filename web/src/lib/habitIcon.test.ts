import { AlarmClock, BookOpen, Dumbbell } from 'lucide-react'
import { describe, expect, it } from 'vitest'

import { TIME_OF_DAY_ICON } from '@/components/habits/HabitBadges'
import type { HabitRule } from '@/lib/api'
import { habitIcon } from './habitIcon'

const habit = (name: string, source: HabitRule['source'] = null) => ({
  name,
  time_of_day: 'evening' as const,
  rule: { source } as HabitRule,
})

describe('habitIcon', () => {
  it('goes by the data it reads, then its name, then its time of day', () => {
    expect(habitIcon(habit('Read the alarm', 'wake_time'))).toBe(AlarmClock)
    expect(habitIcon(habit('Read 30 minutes'))).toBe(BookOpen)
    expect(habitIcon(habit('Morning pushups'))).toBe(Dumbbell)
    expect(habitIcon(habit('Plan tomorrow'))).toBe(TIME_OF_DAY_ICON.evening)
  })
})
