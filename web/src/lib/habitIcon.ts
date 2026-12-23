import {
  AlarmClock,
  BedDouble,
  BookOpen,
  Brain,
  CalendarCheck,
  Dumbbell,
  Footprints,
  GlassWater,
  Languages,
  type LucideIcon,
  Moon,
  Music,
  PenLine,
  Phone,
  Salad,
  Smartphone,
  Sparkles,
} from 'lucide-react'

import { TIME_OF_DAY_ICON } from '@/components/habits/HabitBadges'
import type { Habit, HabitSource } from '@/lib/api'

/** A habit judged from your data takes its data's icon. */
const SOURCE_ICON: Record<HabitSource, LucideIcon> = {
  wake_time: AlarmClock,
  bedtime: Moon,
  time_asleep: BedDouble,
  screen_bad_apps: Smartphone,
  screen_category: Smartphone,
  screen_app: Smartphone,
  screen_total: Smartphone,
  sessions_planned: CalendarCheck,
}

/** Words in a habit's name, most telling first. */
const NAME_ICON: readonly (readonly [RegExp, LucideIcon])[] = [
  [/\b(danish|english|italian|spanish|french|german|language|vocab\w*)\b/i, Languages],
  [/\b(read\w*|books?|pages?)\b/i, BookOpen],
  [/\b(walk\w*|steps?|hik\w*|run\w*|jog\w*)\b/i, Footprints],
  [/\b(gym|train\w*|workout|exercis\w*|physical|push-?ups?|lift\w*|strength|sport)\b/i, Dumbbell],
  [/\b(water|hydrat\w*|drink\w*)\b/i, GlassWater],
  [/\b(meditat\w*|breath\w*|mindful\w*)\b/i, Brain],
  [/\b(writ\w*|journal\w*|diary|notes?)\b/i, PenLine],
  [/\b(eat\w*|cook\w*|meals?|vegetables?|fruit|protein)\b/i, Salad],
  [/\b(call\w*|phone)\b/i, Phone],
  [/\b(music|guitar|piano|practi[cs]e|sing\w*)\b/i, Music],
  [/\b(clean\w*|tidy\w*|declutter\w*)\b/i, Sparkles],
]

/** The icon in a habit's tile: from its data, else from its name, else its time of day. */
export function habitIcon(habit: Pick<Habit, 'name' | 'time_of_day' | 'rule'>): LucideIcon {
  if (habit.rule.source !== null) return SOURCE_ICON[habit.rule.source]
  const named = NAME_ICON.find(([words]) => words.test(habit.name))
  return named?.[1] ?? TIME_OF_DAY_ICON[habit.time_of_day]
}
