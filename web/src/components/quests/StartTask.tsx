import { CalendarPlus, Timer } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import type { QuestTask } from '@/lib/api'
import { type FocusEntryState, timerLinkFor } from '@/lib/focus'

import { TimeBlockDialog } from './time/TimeBlockDialog'

/**
 * Begin a task from where you see it: a 25 minute focus block that carries its name, or a session
 * on the calendar. The timer records nothing; Exit comes back to the same place.
 */
export function StartTask({ task, onChanged }: { task: QuestTask; onChanged: () => void }) {
  const navigate = useNavigate()
  const { pathname, search, hash } = useLocation()
  const [planning, setPlanning] = useState(false)
  if (task.status === 'completed' || task.archived_at !== null) return null

  function focus() {
    const state: FocusEntryState = { from: pathname + search + hash }
    navigate(timerLinkFor(task.title), { state })
  }

  return (
    <div className="grid grid-cols-2 gap-2">
      <Button type="button" onClick={focus}>
        <Timer className="size-4" aria-hidden />
        Start focus
      </Button>
      <Button type="button" variant="outline" onClick={() => setPlanning(true)}>
        <CalendarPlus className="size-4" aria-hidden />
        Plan a session
      </Button>
      <TimeBlockDialog
        open={planning}
        onOpenChange={setPlanning}
        task={task}
        onSaved={() => {
          setPlanning(false)
          onChanged()
        }}
      />
    </div>
  )
}
