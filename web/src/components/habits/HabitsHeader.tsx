import type { ReactNode } from 'react'

/**
 * The top of Habits and Challenges. Their title and the Habits / Challenges switch are in the
 * app's header (the `habits` section), so this holds the page's name for screen readers and its
 * action on the right.
 */
export function HabitsHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-end gap-3">
      <h2 className="sr-only">{title}</h2>
      {action}
    </div>
  )
}
