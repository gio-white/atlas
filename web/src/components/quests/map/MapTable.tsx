import { ChevronRight, Search } from 'lucide-react'
import { useId, useMemo, useState } from 'react'

import { Input } from '@/components/ui/input'
import { type Detail, type MapNode, type MoreNode, moreLabel, tableRows } from '@/lib/questMap'
import { paceLabel, progressLabel, questDateLabel, TASK_STATUS_LABELS } from '@/lib/quests'
import { cn } from '@/lib/utils'

import { LevelIcon, QuestBar } from '../QuestVisuals'
import { PACE_TONES, Pips, TickButton } from './MapParts'

/**
 * The map as a table: every ambition with its levels nested under it, at the same level of detail
 * as the map, with a search over everything. Choosing a row opens the same details beside it.
 */
export function MapTable({
  roots,
  detail,
  selected,
  onSelect,
  onToggle,
  onFold,
  onTick,
}: {
  roots: MapNode[]
  detail: Detail
  selected: MapNode | null
  onSelect: (node: MapNode) => void
  /** Opens a milestone's folded tasks. */
  onToggle: (node: MapNode) => void
  /** A row's arrow. */
  onFold: (node: MapNode) => void
  onTick: (node: MapNode) => void
}) {
  const searchId = useId()
  const [query, setQuery] = useState('')
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const rows = useMemo(
    () => tableRows(roots, detail, closed, query),
    [roots, detail, closed, query],
  )

  function fold(node: MapNode) {
    if (node.parent !== null) {
      onFold(node)
      return
    }
    setClosed((before) => {
      const next = new Set(before)
      if (!next.delete(node.key)) next.add(node.key)
      return next
    })
  }

  return (
    <div className="map-table">
      <div className="relative w-full sm:max-w-72">
        <label htmlFor={searchId} className="sr-only">
          Find an ambition, goal, milestone, or task
        </label>
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
          aria-hidden
        />
        <Input
          id={searchId}
          type="search"
          placeholder="Find anything"
          className="pl-9"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="map-table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Progress</th>
              <th scope="col">Due</th>
              <th scope="col">Pace</th>
              <th scope="col">Next task</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ node, depth, expanded }) =>
              node.kind === 'more' ? (
                <MoreRow key={node.key} more={node} depth={depth} onToggle={onToggle} />
              ) : (
                <ItemRow
                  key={node.key}
                  node={node}
                  depth={depth}
                  expanded={expanded}
                  selected={selected?.key === node.key}
                  onSelect={onSelect}
                  onFold={fold}
                  onTick={onTick}
                />
              ),
            )}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p role="status" className="px-4 py-6 text-sm text-muted">
            Nothing is called “{query.trim()}”.
          </p>
        )}
      </div>
    </div>
  )
}

const indent = (depth: number) => ({ '--depth': depth }) as React.CSSProperties

function MoreRow({
  more,
  depth,
  onToggle,
}: {
  more: MoreNode
  depth: number
  onToggle: (node: MapNode) => void
}) {
  return (
    <tr data-kind="more">
      <td>
        <div className="map-cell" style={indent(depth)}>
          <button
            type="button"
            className="map-more"
            aria-label={`${moreLabel(more)} in ${more.parent.title}`}
            onClick={() => onToggle(more.parent)}
          >
            <Pips more={more} />
          </button>
        </div>
      </td>
      <td />
      <td />
      <td />
      <td />
    </tr>
  )
}

function ItemRow({
  node,
  depth,
  expanded,
  selected,
  onSelect,
  onFold,
  onTick,
}: {
  node: MapNode
  depth: number
  expanded: boolean | null
  selected: boolean
  onSelect: (node: MapNode) => void
  onFold: (node: MapNode) => void
  onTick: (node: MapNode) => void
}) {
  const due =
    node.item === null ? null : 'due_on' in node.item ? node.item.due_on : node.item.target_on
  const pace = node.kind === 'goal' || node.kind === 'milestone' ? (node.item?.pace ?? null) : null
  const next =
    node.kind === 'task' || node.next === null ? null : (node.item?.next_action?.title ?? null)
  return (
    <tr data-kind={node.kind} data-state={node.state} data-selected={selected ? '' : undefined}>
      <th scope="row">
        <div className="map-cell" style={indent(depth)}>
          {expanded === null ? (
            <span className="map-twist" />
          ) : (
            <button
              type="button"
              className="map-twist"
              aria-expanded={expanded}
              aria-label={expanded ? `Fold ${node.title}` : `Unfold ${node.title}`}
              onClick={() => onFold(node)}
            >
              <ChevronRight
                className={cn(
                  'size-4 motion-safe:transition-transform motion-safe:duration-200',
                  expanded && 'rotate-90',
                )}
                aria-hidden
              />
            </button>
          )}
          {node.kind === 'task' ? (
            <TickButton node={node} onTick={onTick} />
          ) : (
            node.kind !== 'own' && <LevelIcon kind={node.kind} label />
          )}
          <button
            type="button"
            className="map-name"
            aria-pressed={selected}
            onClick={() => onSelect(node)}
          >
            {node.title}
          </button>
        </div>
      </th>
      <td>
        {node.kind === 'task' && node.item !== null
          ? node.item.status !== 'todo' && TASK_STATUS_LABELS[node.item.status]
          : node.kind !== 'own' &&
            node.kind !== 'task' &&
            (node.progress === null ? (
              'No tasks yet'
            ) : (
              <span className="flex items-center gap-2 tabular-nums">
                <QuestBar
                  value={node.progress}
                  kind={node.kind}
                  completed={node.state === 'done'}
                  className="w-14 max-sm:hidden"
                />
                {progressLabel(node.progress)}
              </span>
            ))}
      </td>
      <td>{due !== null && questDateLabel(due)}</td>
      <td>{pace !== null && <span className={PACE_TONES[pace.state]}>{paceLabel(pace)}</span>}</td>
      <td>
        <span className="line-clamp-1">{next}</span>
      </td>
    </tr>
  )
}
