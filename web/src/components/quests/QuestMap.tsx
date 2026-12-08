import { ChevronRight, Map as MapIcon } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import {
  getGoalTree,
  getMainQuests,
  getSideQuestsView,
  getSideQuestTree,
  type QuestKind,
} from '@/lib/api'
import {
  buildStructure,
  KIND_LABELS,
  keyFromHash,
  type ProjectStructure,
  progressLabel,
  questKey,
  type StructureNode,
  structurePath,
} from '@/lib/quests'
import { cn } from '@/lib/utils'

import { LEVEL_TONES, LevelIcon } from './QuestVisuals'
import { errorMessage } from './useQuestView'

/** The whole project, read from the same views the screens use. */
export async function loadQuestStructure(): Promise<ProjectStructure> {
  const [main, side] = await Promise.all([getMainQuests(), getSideQuestsView()])
  const goalIds = [
    ...main.ambitions.flatMap((section) => section.goals.map((goal) => goal.id)),
    ...main.independent_goals.map((goal) => goal.id),
  ]
  const [goalTrees, sideTrees] = await Promise.all([
    Promise.all(goalIds.map((id) => getGoalTree(id))),
    Promise.all(side.side_quests.map((quest) => getSideQuestTree(quest.id))),
  ])
  return buildStructure(main, goalTrees, sideTrees, side.standalone_tasks)
}

const LEGEND: readonly QuestKind[] = ['ambition', 'goal', 'milestone', 'chapter', 'side_quest']

/**
 * The project map: every ambition, goal, milestone, chapter, side quest, and task as one tree,
 * with the item you are on highlighted and its ancestors opened. The page's item comes from
 * `selected`; a `#kind-id` address (a click in the map) narrows it to an item inside the page.
 * `version` reloads the map after the page changed something.
 */
export function QuestMap({
  selected,
  version,
  className,
}: {
  selected: { kind: QuestKind; id: number } | null
  version?: unknown
  className?: string
}) {
  const { hash, pathname } = useLocation()
  const [structure, setStructure] = useState<ProjectStructure | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [toggled, setToggled] = useState<Map<string, boolean>>(new Map())

  useEffect(() => {
    void version
    let cancelled = false
    loadQuestStructure()
      .then((next) => {
        if (!cancelled) {
          setStructure(next)
          setError(null)
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(errorMessage(caught, "Couldn't load the project map."))
      })
    return () => {
      cancelled = true
    }
  }, [version])

  // On a narrow screen the map is a fold-out above the page: close it once you picked a place.
  useEffect(() => {
    void hash
    void pathname
    setOpen(false)
  }, [hash, pathname])

  const selectedKey = keyFromHash(hash) ?? (selected === null ? null : questKey(selected))
  const path = useMemo(() => {
    if (structure === null || selectedKey === null) return []
    const inMain = structurePath(structure.main, selectedKey)
    return inMain.length > 0 ? inMain : structurePath(structure.side, selectedKey)
  }, [structure, selectedKey])
  const onPath = useMemo(() => new Set(path), [path])
  const selectedTitle = useMemo(() => {
    if (structure === null || selectedKey === null) return null
    return findTitle([...structure.main, ...structure.side], selectedKey)
  }, [structure, selectedKey])

  // Ambitions and side quests start open; so do the selected item and everything above it.
  function isExpanded(item: StructureNode, depth: number): boolean {
    const choice = toggled.get(item.key)
    if (choice !== undefined) return choice
    return depth === 0 || onPath.has(item.key)
  }

  function toggle(item: StructureNode, depth: number) {
    setToggled((current) => new Map(current).set(item.key, !isExpanded(item, depth)))
  }

  function renderNodes(nodes: StructureNode[], depth: number) {
    return (
      <ul className={cn('flex flex-col', depth > 0 && 'ml-3 border-l border-line/80 pl-1.5')}>
        {nodes.map((item) => {
          const expanded = isExpanded(item, depth)
          const current = item.key === selectedKey
          const above = !current && onPath.has(item.key)
          const tone = LEVEL_TONES[item.kind]
          const label = (
            <>
              <LevelIcon kind={item.kind} className="size-3.5" />
              <span className="sr-only">{KIND_LABELS[item.kind]}: </span>
              <span
                className={cn(
                  'min-w-0 flex-1 truncate',
                  item.done && item.kind === 'task' && 'text-muted line-through',
                )}
              >
                {item.title}
              </span>
              {item.kind !== 'task' && item.progress !== null && (
                <span
                  className={cn(
                    'shrink-0 font-mono text-[10px] tabular-nums',
                    item.done ? 'text-good' : 'text-muted',
                  )}
                >
                  {progressLabel(item.progress)}
                </span>
              )}
            </>
          )
          const rowClass = cn(
            'flex min-h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 text-[13px] motion-safe:transition-colors',
            current
              ? cn('glass-thumb font-semibold text-ink ring-1 ring-inset', tone.ring)
              : above
                ? 'font-medium text-ink hover:bg-[var(--glass-fill-hover)]'
                : 'text-muted hover:bg-[var(--glass-fill-hover)] hover:text-ink',
          )
          return (
            <li key={item.key} data-key={item.key}>
              <div className="flex items-center">
                {item.children.length > 0 ? (
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-label={`${expanded ? 'Fold' : 'Open'} ${item.title}`}
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                    onClick={() => toggle(item, depth)}
                  >
                    <ChevronRight
                      className={cn(
                        'size-3.5 motion-safe:transition-transform',
                        expanded && 'rotate-90',
                      )}
                      aria-hidden
                    />
                  </button>
                ) : (
                  <span className="size-6 shrink-0" aria-hidden />
                )}
                {item.href === null ? (
                  <span className={rowClass} aria-current={current ? 'location' : undefined}>
                    {label}
                  </span>
                ) : (
                  <Link
                    to={item.href}
                    className={cn(
                      rowClass,
                      'focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                    )}
                    aria-current={current ? 'location' : undefined}
                  >
                    {label}
                  </Link>
                )}
              </div>
              {expanded && item.children.length > 0 && renderNodes(item.children, depth + 1)}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <Glass
      as="aside"
      variant="panel"
      radius={20}
      aria-label="Project map"
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-[20px] p-3 xl:max-h-[calc(100svh-7rem)] xl:p-4',
        className,
      )}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg text-left xl:pointer-events-none"
          onClick={() => setOpen((value) => !value)}
        >
          <MapIcon className="size-4 shrink-0 text-accent" aria-hidden />
          <span className="text-sm font-semibold text-ink">Project map</span>
          {selectedTitle !== null && (
            <span className="min-w-0 truncate text-xs text-muted xl:hidden">· {selectedTitle}</span>
          )}
          <ChevronRight
            className={cn(
              'ml-auto size-4 shrink-0 text-muted motion-safe:transition-transform xl:hidden',
              open && 'rotate-90',
            )}
            aria-hidden
          />
        </button>
      </div>
      <div className={cn('min-h-0 flex-col gap-3', open ? 'flex' : 'hidden xl:flex')}>
        <ul aria-label="Levels" className="flex flex-wrap gap-x-2.5 gap-y-1">
          {LEGEND.map((kind) => (
            <li
              key={kind}
              className={cn('inline-flex items-center gap-1 text-[11px]', LEVEL_TONES[kind].text)}
            >
              <LevelIcon kind={kind} className="size-3" />
              {KIND_LABELS[kind]}
            </li>
          ))}
        </ul>
        {error !== null && structure === null && <p className="text-sm text-muted">{error}</p>}
        {structure === null && error === null && (
          <p className="text-sm text-muted">Loading the map…</p>
        )}
        {structure !== null && (
          <div className="-mx-1 min-h-0 overflow-y-auto px-1">
            <MapGroup title="Main quests" empty="No main quests yet.">
              {structure.main.length > 0 && renderNodes(structure.main, 0)}
            </MapGroup>
            <MapGroup title="Side quests" empty="No side quests yet.">
              {structure.side.length > 0 && renderNodes(structure.side, 0)}
            </MapGroup>
          </div>
        )}
      </div>
    </Glass>
  )
}

function MapGroup({
  title,
  empty,
  children,
}: {
  title: string
  empty: string
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-1 pb-3">
      <h3 className="px-1 text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</h3>
      {children === false ? <p className="px-1 text-xs text-muted">{empty}</p> : children}
    </section>
  )
}

function findTitle(nodes: StructureNode[], key: string): string | null {
  for (const item of nodes) {
    if (item.key === key) return item.title
    const below = findTitle(item.children, key)
    if (below !== null) return below
  }
  return null
}
