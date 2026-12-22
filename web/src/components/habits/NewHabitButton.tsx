import { Plus, Repeat2 } from 'lucide-react'
import { useState } from 'react'

import { useHeaderAdd } from '@/components/shell/useHeaderAdd'
import { Button } from '@/components/ui/button'
import { notifyHabitsChanged } from '@/lib/habits'

import { HabitSheet } from './HabitSheet'

/** "New habit": opens the habit sheet; a created habit shows on the Habits page and Home at once. */
export function NewHabitButton({ size = 'default' }: { size?: 'default' | 'sm' }) {
  const [open, setOpen] = useState(false)
  useHeaderAdd([{ label: 'Habit', icon: Repeat2, onSelect: () => setOpen(true) }])
  return (
    <>
      <Button type="button" size={size} onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden />
        New habit
      </Button>
      <HabitSheet open={open} onOpenChange={setOpen} onSaved={notifyHabitsChanged} />
    </>
  )
}
