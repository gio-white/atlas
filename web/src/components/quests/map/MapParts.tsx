import { Check, ChevronDown, Compass, Diamond, Flag, type LucideIcon } from 'lucide-react'

import type { MapNode, MoreNode, NodeState } from '@/lib/questMap'
import { isDraft, moreLabel } from '@/lib/questMap'
import { paceLabel, progressLabel } from '@/lib/quests'
import { cn } from '@/lib/utils'

const ICONS: Partial<Record<MapNode['kind'], LucideIcon>> = {
  ambition: Compass,
  goal: Flag,
  milestone: Diamond,
}

const STATE_WORDS: Record<NodeState, string> = {
  done: 'done',
  doing: 'in progress',
  todo: 'to do',
  empty: 'nothing under it yet',
}

/** What a screen reader says for an item on the map: "Goal: Learn Rust, 40%". */
export function nodeName(node: MapNode): string {
  const kind = node.kind[0].toUpperCase() + node.kind.slice(1)
  const how =
    node.kind === 'task' || node.state === 'done' || node.progress === null
      ? STATE_WORDS[node.state]
      : progressLabel(node.progress)
  return `${kind}: ${node.title}, ${how}`
}

/** A progress ring drawn in the item's tone, as wide as its box. */
export function NodeRing({ value, stroke = 10 }: { value: number | null; stroke?: number }) {
  const r = 50 - stroke / 2
  return (
    <svg className="map-ring" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r={r} strokeWidth={stroke} />
      {value !== null && value > 0 && (
        <circle
          className="map-ring-value"
          cx="50"
          cy="50"
          r={r}
          strokeWidth={stroke}
          pathLength={1}
          strokeDasharray={`${value} 2`}
          transform="rotate(-90 50 50)"
        />
      )}
    </svg>
  )
}

/** The round marker of an ambition, goal, or milestone: its ring around its icon or percentage. */
export function NodeDot({ node }: { node: MapNode }) {
  const Icon = ICONS[node.kind]
  return (
    <span className="map-dot">
      {node.state !== 'done' && (
        <NodeRing value={node.progress} stroke={node.kind === 'ambition' ? 8 : 9} />
      )}
      {node.kind === 'ambition' ? (
        <b>{node.progress === null ? '—' : progressLabel(node.progress)}</b>
      ) : node.state === 'done' ? (
        <Check aria-hidden strokeWidth={3} />
      ) : (
        Icon !== undefined && <Icon aria-hidden />
      )}
    </span>
  )
}

/** The line under a goal's or milestone's name. */
export function NodeFacts({ node }: { node: MapNode }) {
  if (node.kind === 'milestone' && node.item !== null) {
    const { done_tasks, total_tasks } = node.item
    if (node.state === 'done') return <small>Reached</small>
    return (
      <small>{total_tasks === 0 ? 'No tasks yet' : `${done_tasks} of ${total_tasks} done`}</small>
    )
  }
  if (node.kind !== 'goal' || node.item === null) return null
  const { pace } = node.item
  const off = pace !== null && pace.state !== 'on_pace' ? pace : null
  // A goal gone cold says so, unless its date is in trouble.
  const cold =
    node.activity?.warmth === 'cold' && off?.state !== 'behind' && off?.state !== 'overdue'
  return (
    <small className="flex flex-wrap gap-x-1.5">
      {node.state === 'done'
        ? 'Completed'
        : node.progress === null
          ? 'No tasks yet'
          : progressLabel(node.progress)}
      {cold && node.activity !== null ? (
        <span>Quiet for {Math.round(node.activity.quiet_days / 7)} weeks</span>
      ) : (
        off !== null &&
        node.state !== 'done' && <span className={PACE_TONES[off.state]}>{paceLabel(off)}</span>
      )}
    </small>
  )
}

export const PACE_TONES = {
  ahead: 'text-good',
  on_pace: 'text-good',
  behind: 'text-warn',
  overdue: 'text-bad',
} as const

/** A milestone's tasks as one line of pieces, each as long as what it counts for. */
export function Pieces({ node }: { node: MapNode }) {
  if (node.children.length === 0) return null
  return (
    <span className="map-pieces" aria-hidden>
      {node.children.map((child) => (
        <i
          key={child.key}
          data-state={child.state}
          style={{ flexGrow: child.above[0]?.share ?? 1 / node.children.length }}
        />
      ))}
    </span>
  )
}

/** At most this many dots; the label always says how many there are. */
const PIPS = 7

/** The dots that stand for what a branch keeps folded, with "4 more" beside them. */
export function Pips({ more }: { more: MoreNode }) {
  return (
    <>
      <span className="map-pips" aria-hidden>
        {more.open ? (
          <ChevronDown className="size-3.5 rotate-180" />
        ) : (
          more.hidden
            .slice(0, PIPS)
            .map((node) => <i key={node.key} data-state={node.state} data-kind={node.kind} />)
        )}
      </span>
      <span className="whitespace-nowrap">{moreLabel(more)}</span>
    </>
  )
}

/** The round checkbox of a task on the map and in the table. */
export function TickButton({
  node,
  onTick,
  className,
}: {
  node: MapNode
  onTick: (node: MapNode) => void
  className?: string
}) {
  const done = node.state === 'done'
  return (
    <button
      type="button"
      className={cn('map-tick', className)}
      data-state={node.state}
      disabled={node.item === null}
      aria-label={done ? `Reopen ${node.title}` : `Mark ${node.title} done`}
      onClick={() => onTick(node)}
    >
      <span>{done && <Check aria-hidden strokeWidth={3.5} />}</span>
    </button>
  )
}

/** An item on the map with what is under it: its card, and the arrow that opens or folds it. */
export function MapCard({
  node,
  open,
  selected,
  onSelect,
  onToggle,
}: {
  node: MapNode
  open: boolean
  selected: boolean
  onSelect: (node: MapNode) => void
  onToggle: (node: MapNode) => void
}) {
  return (
    <>
      <button
        type="button"
        data-face={node.key}
        className="map-card"
        aria-label={nodeName(node)}
        aria-pressed={selected}
        onClick={() => onSelect(node)}
      >
        <NodeDot node={node} />
        <span className="map-label">
          <span className="map-title">{node.title}</span>
          <NodeFacts node={node} />
          {node.kind === 'milestone' && <Pieces node={node} />}
        </span>
      </button>
      {node.kind !== 'ambition' && node.children.length > 0 && !isDraft(node) && (
        <button
          type="button"
          className="map-fold"
          aria-expanded={open}
          aria-label={open ? `Show less of ${node.title}` : `Show everything in ${node.title}`}
          onClick={() => onToggle(node)}
        >
          <ChevronDown className="size-4" aria-hidden />
        </button>
      )}
    </>
  )
}
