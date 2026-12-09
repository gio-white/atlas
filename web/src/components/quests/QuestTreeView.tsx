import { ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import {
  KIND_LABELS,
  keyFromHash,
  progressLabel,
  type StructureNode,
  structurePath,
} from '@/lib/quests'
import { cn } from '@/lib/utils'

import { LEVEL_TONES, LevelIcon, QuestBar } from './QuestVisuals'

/** Levels that start open, the root included: under an ambition its goals and milestones open, chapters start folded. */
const OPEN_DEPTH = 3

/**
 * One item and everything under it as a tree: a node per level in that level's tone, joined by
 * lines, each branch folding softly. A `#kind-id` address highlights that node and opens the
 * branches above it. Each node links to the place that shows it.
 */
export function QuestTreeView({ root }: { root: StructureNode }) {
  const { hash } = useLocation()
  const selectedKey = keyFromHash(hash)
  const onPath = useMemo(
    () => new Set(selectedKey === null ? [] : structurePath([root], selectedKey)),
    [root, selectedKey],
  )
  const [toggled, setToggled] = useState<Map<string, boolean>>(new Map())
  const [all, setAll] = useState<boolean | null>(null)

  function isOpen(item: StructureNode, depth: number): boolean {
    const choice = toggled.get(item.key)
    if (choice !== undefined) return choice
    if (all !== null) return all
    return depth < OPEN_DEPTH || onPath.has(item.key)
  }

  function setEvery(open: boolean) {
    setToggled(new Map())
    setAll(open)
  }

  function renderNode(item: StructureNode, depth: number, visible: boolean) {
    const open = isOpen(item, depth)
    const tone = LEVEL_TONES[item.kind]
    const current = item.key === selectedKey
    const hasChildren = item.children.length > 0
    const isTask = item.kind === 'task'
    const body = (
      <>
        <span
          className={cn(
            'grid shrink-0 place-items-center rounded-lg',
            isTask ? 'size-6' : 'size-8',
            tone.soft,
          )}
        >
          <LevelIcon kind={item.kind} className={isTask ? 'size-3.5' : 'size-4'} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          {!isTask && (
            <span className={cn('text-[10px] font-semibold tracking-wide uppercase', tone.text)}>
              {KIND_LABELS[item.kind]}
            </span>
          )}
          <span
            className={cn(
              'min-w-0 truncate',
              isTask ? 'text-sm' : 'text-[15px] font-semibold tracking-tight text-ink',
              isTask && (item.done ? 'text-muted line-through' : 'text-ink'),
            )}
          >
            {isTask && <span className="sr-only">Task: </span>}
            {item.title}
          </span>
          {!isTask && (
            <span className="flex items-center gap-2">
              <QuestBar
                kind={item.kind}
                value={item.progress}
                completed={item.done}
                className="max-w-40 flex-1"
              />
              <span className="font-mono text-[11px] tabular-nums text-muted">
                {progressLabel(item.progress)}
              </span>
            </span>
          )}
        </span>
      </>
    )
    const nodeClass = cn(
      'flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl ring-1 ring-inset transition-[background-color,box-shadow,transform] duration-300 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
      isTask ? 'min-h-10 px-2 py-1.5' : 'px-3 py-2.5',
      current
        ? cn('glass-thumb', tone.ring, 'ring-2')
        : cn(
            isTask ? 'ring-transparent' : 'bg-[var(--glass-inset)] ring-line/70',
            'hover:-translate-y-px hover:bg-[var(--glass-fill-hover)]',
          ),
    )
    return (
      <li
        key={item.key}
        className={cn(
          'relative',
          depth > 0 &&
            'pl-6 before:absolute before:top-0 before:left-0 before:h-6 before:w-5 before:rounded-bl-xl before:border-b before:border-l before:border-muted/35',
        )}
      >
        <div className="flex items-center gap-1">
          {item.href === null ? (
            <div className={nodeClass} aria-current={current ? 'location' : undefined}>
              {body}
            </div>
          ) : (
            <Link
              to={item.href}
              className={nodeClass}
              aria-current={current ? 'location' : undefined}
              tabIndex={visible ? undefined : -1}
            >
              {body}
            </Link>
          )}
          {hasChildren ? (
            <button
              type="button"
              aria-expanded={open}
              aria-label={`${open ? 'Fold' : 'Open'} ${item.title}`}
              tabIndex={visible ? undefined : -1}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-muted transition-colors duration-300 hover:bg-[var(--glass-fill-hover)] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              onClick={() => setToggled((now) => new Map(now).set(item.key, !open))}
            >
              <ChevronRight
                className={cn(
                  'size-4 transition-transform duration-500 ease-soft',
                  open && 'rotate-90',
                )}
                aria-hidden
              />
            </button>
          ) : (
            <span className="size-9 shrink-0" aria-hidden />
          )}
        </div>
        {hasChildren && (
          <div className="fold" data-open={open} inert={!open}>
            <div>
              <ul className="mt-2 ml-4 flex flex-col gap-2 border-l border-muted/35 pb-0.5">
                {item.children.map((child) => renderNode(child, depth + 1, visible && open))}
              </ul>
            </div>
          </div>
        )}
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end gap-1 text-xs">
        <button
          type="button"
          className="rounded-full px-2.5 py-1 text-muted transition-colors duration-300 hover:bg-[var(--glass-fill-hover)] hover:text-ink"
          onClick={() => setEvery(true)}
        >
          Open all
        </button>
        <button
          type="button"
          className="rounded-full px-2.5 py-1 text-muted transition-colors duration-300 hover:bg-[var(--glass-fill-hover)] hover:text-ink"
          onClick={() => setEvery(false)}
        >
          Fold all
        </button>
      </div>
      <ul aria-label={`${root.title} as a tree`} className="flex max-w-3xl flex-col gap-2">
        {renderNode(root, 0, true)}
      </ul>
    </div>
  )
}
