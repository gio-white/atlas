import type { LucideIcon } from 'lucide-react'
import { createContext, useContext, useEffect, useId, useRef } from 'react'

/** Something the open page can create, offered first in the header's Add menu. */
export type AddAction = { label: string; icon: LucideIcon; onSelect: () => void }

/** Sets (or, with `null`, clears) what a page adds to the menu, under the page's id. */
export type SetHeaderAdd = (id: string, actions: AddAction[] | null) => void

export const HeaderAddContext = createContext<SetHeaderAdd>(() => undefined)

/**
 * Puts what this page creates (a goal, a habit, a title) at the top of the header's Add menu while
 * the page is open. Registered once per set of labels; the newest handlers always run.
 */
export function useHeaderAdd(actions: AddAction[]): void {
  const set = useContext(HeaderAddContext)
  const id = useId()
  const latest = useRef(actions)
  latest.current = actions
  const key = actions.map((action) => action.label).join('\n')
  useEffect(() => {
    const labels = key === '' ? [] : key.split('\n')
    set(
      id,
      labels.flatMap((label) => {
        const action = latest.current.find((item) => item.label === label)
        if (action === undefined) return []
        const onSelect = () => latest.current.find((item) => item.label === label)?.onSelect()
        return [{ label, icon: action.icon, onSelect }]
      }),
    )
    return () => set(id, null)
  }, [set, id, key])
}
