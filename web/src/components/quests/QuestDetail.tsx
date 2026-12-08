import { ListTree, Rows3 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'

import { PageLoading } from '@/components/PageState'
import type { QuestKind } from '@/lib/api'
import { cn } from '@/lib/utils'

import { QuestPanel } from './QuestHero'
import { QuestTreeView } from './QuestTreeView'
import { LevelIcon } from './QuestVisuals'
import { useHashTarget, useQuestSubtree } from './questStructure'

export type DetailView = 'overview' | 'tree'

/** The page's view, kept in the address (`?view=tree`) so a Tree link can be shared. */
export function useDetailView(): [DetailView, (view: DetailView) => void] {
  const [params, setParams] = useSearchParams()
  const view: DetailView = params.get('view') === 'tree' ? 'tree' : 'overview'
  function setView(next: DetailView) {
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        if (next === 'tree') updated.set('view', 'tree')
        else updated.delete('view')
        return updated
      },
      { replace: true },
    )
  }
  return [view, setView]
}

const VIEWS: { id: DetailView; label: string; icon: ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <Rows3 className="size-3.5" aria-hidden /> },
  { id: 'tree', label: 'Tree', icon: <ListTree className="size-3.5" aria-hidden /> },
]

/** Overview / Tree: a small glass switch with a lens that slides to the chosen view. */
export function ViewSwitch({
  view,
  onChange,
}: {
  view: DetailView
  onChange: (view: DetailView) => void
}) {
  return (
    <fieldset
      aria-label="View"
      className="glass relative m-0 inline-grid min-w-0 grid-cols-2 rounded-full border-0 p-1"
    >
      <span
        aria-hidden
        className={cn(
          'glass-thumb absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-soft',
          view === 'tree' && 'translate-x-full',
        )}
      />
      {VIEWS.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={view === option.id}
          className={cn(
            'relative z-10 inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
            view === option.id ? 'text-ink' : 'text-muted hover:text-ink',
          )}
          onClick={() => onChange(option.id)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </fieldset>
  )
}

/**
 * The body of an ambition, goal, or side quest page: the overview (cards, milestones, tasks) or
 * the item as a tree, chosen with the switch in the page head. Also scrolls to a `#kind-id`
 * item picked in the tree.
 */
export function QuestDetailBody({
  item,
  version,
  view,
  children,
}: {
  item: { kind: QuestKind; id: number; title: string }
  version: unknown
  view: DetailView
  children: ReactNode
}) {
  useHashTarget(view === 'overview' ? version : null)
  const { node, error } = useQuestSubtree(item, version, view === 'tree')
  if (view === 'overview') return <>{children}</>
  return (
    <QuestPanel
      id="quest-tree"
      title="Tree"
      icon={<LevelIcon kind={item.kind} />}
      hint={`Everything under ${item.title}, level by level. Pick an item to open it.`}
    >
      {node !== null ? (
        <QuestTreeView root={node} />
      ) : error !== null ? (
        <p className="text-sm text-muted">{error}</p>
      ) : (
        <PageLoading />
      )}
    </QuestPanel>
  )
}
