// The ambition map and its table (docs/domain/quests.md#the-map): which items show at each level
// of detail, where they sit, and how a branch follows the scroll. Pure functions, no browser. No
// progress is computed here: every share, percentage, and next step comes from `/views/quest-map`.

import type {
  AboveItem,
  Ambition,
  GoalActivity,
  GoalTree,
  QuestGoal,
  QuestMap,
  QuestMilestone,
  QuestTask,
} from './api'
import type { FirstStep } from './quests'

export type NodeState = 'done' | 'doing' | 'todo' | 'empty'

type NodeBase = {
  /** `kind-id`, the same as the item's address (`#goal-4`). */
  key: string
  id: number
  title: string
  parent: MapNode | null
  children: MapNode[]
  state: NodeState
  /** 0–1 from the API; null with nothing under it yet. */
  progress: number | null
  /** How it counts toward each item above it, nearest first. */
  above: AboveItem[]
  /** Key of the task to do next under it. */
  next: string | null
}

/** One item of the map. `item` is null on the faint outline of a goal still being written. */
export type MapNode = NodeBase &
  (
    | { kind: 'ambition'; item: Ambition }
    /** The map of goals under no ambition. */
    | { kind: 'own'; item: null }
    | { kind: 'goal'; item: QuestGoal | null; activity: GoalActivity | null }
    | { kind: 'milestone'; item: QuestMilestone | null }
    | { kind: 'task'; item: QuestTask | null; chapter: { id: number; title: string } | null }
  )

/** Stands for the items a branch keeps folded, or, when it is open, for "Show less". */
export type MoreNode = {
  key: string
  kind: 'more'
  parent: MapNode
  hidden: MapNode[]
  open: boolean
}
export type Shown = MapNode | MoreNode

export const OWN_KEY = 'own'
const OWN_TITLE = 'On their own'

// ---------------------------------------------------------------- The tree

export type QuestMapTree = {
  /** One root per ambition, then the goals on their own when there are any. */
  roots: MapNode[]
  /** Every item by key. A chapter's key leads to the milestone that holds it. */
  byKey: Map<string, MapNode>
}

export function buildMap(map: QuestMap): QuestMapTree {
  const byKey = new Map<string, MapNode>()

  function add<T extends MapNode>(node: T): T {
    byKey.set(node.key, node)
    node.parent?.children.push(node)
    return node
  }
  const above = (key: string) => map.items[key]?.above ?? []

  function addTask(
    task: QuestTask,
    parent: MapNode,
    chapter: { id: number; title: string } | null,
  ) {
    const key = `task-${task.id}`
    add({
      kind: 'task',
      key,
      id: task.id,
      title: task.title,
      parent,
      children: [],
      state:
        task.status === 'completed' ? 'done' : task.status === 'in_progress' ? 'doing' : 'todo',
      progress: task.status === 'completed' ? 1 : 0,
      above: above(key),
      next: null,
      item: task,
      chapter,
    })
  }

  function addGoal({ goal, milestones, tasks }: GoalTree, parent: MapNode) {
    const key = `goal-${goal.id}`
    const node = add({
      kind: 'goal',
      key,
      parent,
      children: [],
      above: above(key),
      item: goal,
      activity: map.items[key]?.activity ?? null,
      ...common(goal),
    })
    for (const tree of milestones) {
      const { milestone } = tree
      const own = `milestone-${milestone.id}`
      const step = add({
        kind: 'milestone',
        key: own,
        parent: node,
        children: [],
        above: above(own),
        item: milestone,
        ...common(milestone),
      })
      for (const { chapter, tasks: grouped } of tree.chapters) {
        byKey.set(`chapter-${chapter.id}`, step)
        for (const task of grouped) addTask(task, step, { id: chapter.id, title: chapter.title })
      }
      for (const task of tree.tasks) addTask(task, step, null)
    }
    for (const task of tasks) addTask(task, node, null)
  }

  const roots: MapNode[] = map.ambitions.map(({ ambition, goals, tasks }) => {
    const root = add({
      kind: 'ambition',
      key: `ambition-${ambition.id}`,
      parent: null,
      children: [],
      above: [],
      item: ambition,
      ...common(ambition),
    })
    for (const goal of goals) addGoal(goal, root)
    for (const task of tasks) addTask(task, root, null)
    return root
  })
  if (map.independent_goals.length > 0) {
    const own = add(ownRoot())
    for (const goal of map.independent_goals) addGoal(goal, own)
    roots.push(own)
  }
  for (const node of byKey.values()) {
    if (node.kind !== 'task' && node.state === 'todo' && started(node)) node.state = 'doing'
  }
  return { roots, byKey }
}

function common(item: Ambition | QuestGoal | QuestMilestone) {
  const state: NodeState =
    item.status === 'completed' ? 'done' : item.total_tasks === 0 ? 'empty' : 'todo'
  return {
    id: item.id,
    title: item.title,
    state,
    progress: item.progress,
    next:
      item.status === 'completed' || item.next_action === null
        ? null
        : `task-${item.next_action.id}`,
  }
}

function ownRoot(): MapNode {
  return {
    kind: 'own',
    key: OWN_KEY,
    id: 0,
    title: OWN_TITLE,
    parent: null,
    children: [],
    state: 'todo',
    progress: null,
    above: [],
    next: null,
    item: null,
  }
}

const started = (node: MapNode): boolean =>
  node.kind === 'task'
    ? node.state === 'doing' || node.state === 'done'
    : node.children.some(started)

export function rootOf(node: MapNode): MapNode {
  return node.parent === null ? node : rootOf(node.parent)
}

/** The item and everything above it, nearest first, without the "On their own" root. */
export function lineage(node: MapNode): MapNode[] {
  const line: MapNode[] = []
  for (let at: MapNode | null = node; at !== null; at = at.parent) {
    if (at.kind !== 'own') line.push(at)
  }
  return line
}

/** The item and everything under it. */
export function withUnder(node: MapNode): MapNode[] {
  return [node, ...node.children.flatMap(withUnder)]
}

/** A goal being written, as a branch that is not there yet. */
export type GoalDraft = { title: string; ambitionId: number | null; steps: FirstStep[] }
export const DRAFT_KEY = 'draft-goal'
export const isDraft = (node: MapNode) => node.key.startsWith('draft-')

/** `root` with the goal being written added after its goals. The original is left alone. */
export function withDraft(root: MapNode, draft: GoalDraft): MapNode {
  const base = { id: 0, state: 'todo' as const, progress: null, above: [], next: null, item: null }
  const next: MapNode = { ...root, children: [] }
  const goal: MapNode = {
    ...base,
    kind: 'goal',
    key: DRAFT_KEY,
    title: draft.title.trim() === '' ? 'New goal' : draft.title.trim(),
    parent: next,
    children: [],
    activity: null,
  }
  goal.children = draft.steps.map((step, index): MapNode => {
    const key = `draft-${index}`
    if (step.tasks.length === 0)
      return {
        ...base,
        kind: 'task',
        key,
        title: step.title,
        parent: goal,
        children: [],
        chapter: null,
      }
    const milestone: MapNode = {
      ...base,
      kind: 'milestone',
      key,
      title: step.title,
      parent: goal,
      children: [],
    }
    milestone.children = step.tasks.map((title, at) => ({
      ...base,
      kind: 'task',
      key: `${key}-${at}`,
      title,
      parent: milestone,
      children: [],
      chapter: null,
    }))
    return milestone
  })
  const loose = root.children.findIndex((child) => child.kind === 'task')
  const at = loose === -1 ? root.children.length : loose
  next.children = [...root.children.slice(0, at), goal, ...root.children.slice(at)]
  return next
}

// ---------------------------------------------------------------- What just happened

/** What changed between two readings of the map: what was finished, and what now can be. */
export type News = { done: MapNode[]; ready: MapNode | null }

const canFinish = (node: MapNode) =>
  node.kind !== 'task' &&
  node.kind !== 'own' &&
  node.item !== null &&
  node.item.status === 'active' &&
  node.item.eligible

/** The items finished since `before`, and the innermost one whose last open part was among them. */
export function newsBetween(before: QuestMapTree, after: QuestMapTree): News | null {
  const nodes = [...new Set(after.byKey.values())]
  const was = (node: MapNode) => before.byKey.get(node.key)
  const done = nodes.filter(
    (node) => node.state === 'done' && (was(node)?.state ?? 'done') !== 'done',
  )
  const ready = done
    .flatMap((node) => lineage(node).slice(1))
    .find((node) => {
      const earlier = was(node)
      return canFinish(node) && earlier !== undefined && !canFinish(earlier)
    })
  return done.length === 0 ? null : { done, ready: ready ?? null }
}

/** How recently the goal an item belongs to was worked on. */
export function warmthOf(node: MapNode): GoalActivity['warmth'] {
  const goal = lineage(node).find((item) => item.kind === 'goal')
  return goal?.kind === 'goal' ? (goal.activity?.warmth ?? null) : null
}

// ---------------------------------------------------------------- Level of detail

/** The four steps of detail, shared by the map and the table. */
export const LEVELS = [
  { id: 'goals', label: 'Goals' },
  { id: 'milestones', label: 'Milestones' },
  { id: 'next', label: 'Next task' },
  { id: 'all', label: 'All tasks' },
] as const
export type Level = (typeof LEVELS)[number]['id']

/** A branch shows nothing under it, only its next task, or everything. */
export type BranchMode = 'none' | 'peek' | 'open'

/** The step set for the whole map, and the branches opened or folded one by one since. */
export type Detail = { level: Level; branches: ReadonlyMap<string, BranchMode> }

export function modeOf(node: MapNode, detail: Detail): BranchMode {
  if (node.kind !== 'goal' && node.kind !== 'milestone') return 'open'
  if (isDraft(node)) return 'open'
  const own = detail.branches.get(node.key)
  if (own !== undefined) return own
  if (node.kind === 'goal') return detail.level === 'goals' ? 'none' : 'open'
  return detail.level === 'all' ? 'open' : detail.level === 'next' ? 'peek' : 'none'
}

/** What pressing a branch's arrow or dots does: a goal opens or folds, a milestone shows
 * everything or goes back to its next task. */
export function toggled(node: MapNode, detail: Detail): Detail {
  const open = modeOf(node, detail) === 'open'
  return withMode(detail, node, open ? (node.kind === 'goal' ? 'none' : 'peek') : 'open')
}

/** What a row's arrow does in the table, where a folded milestone shows nothing under it. */
export function foldedOrNot(node: MapNode, detail: Detail): Detail {
  const shown = modeOf(node, detail) !== 'none'
  return withMode(detail, node, shown ? 'none' : node.kind === 'goal' ? 'open' : 'peek')
}

function withMode(detail: Detail, node: MapNode, mode: BranchMode): Detail {
  return { ...detail, branches: new Map(detail.branches).set(node.key, mode) }
}

/** `detail` with every branch above `node` open far enough to show it. */
export function revealing(node: MapNode, detail: Detail): Detail {
  let next = detail
  for (const above of lineage(node).slice(1)) {
    const shown = shownChildren(above, next).includes(node) || above.kind === 'ambition'
    if (above.kind === 'milestone' && !shown) next = withMode(next, above, 'open')
    if (above.kind === 'goal' && modeOf(above, next) !== 'open')
      next = withMode(next, above, 'open')
  }
  return next
}

/** Everything a branch shows under it at this level of detail. */
export function shownChildren(node: MapNode, detail: Detail): Shown[] {
  if (node.kind === 'ambition' || node.kind === 'own') return node.children
  if (node.children.length === 0) return []
  const more = (hidden: MapNode[], open = false): MoreNode => ({
    key: `more-${node.key}`,
    kind: 'more',
    parent: node,
    hidden,
    open,
  })
  const mode = modeOf(node, detail)
  if (node.kind === 'goal') return mode === 'open' ? node.children : [more(node.children)]
  if (mode === 'none') return []
  if (mode === 'open')
    return node.children.length > 1 && !isDraft(node)
      ? [...node.children, more([], true)]
      : node.children
  const next = node.children.filter((child) => child.key === node.next)
  const rest = node.children.filter((child) => child.key !== node.next)
  return rest.length > 0 ? [...next, more(rest)] : next
}

/** "4 more", "3 done", "2 milestones": what a branch's dots stand for. */
export function moreLabel(more: MoreNode): string {
  if (more.open) return 'Show less'
  const milestones = more.hidden.filter((node) => node.kind === 'milestone').length
  if (milestones > 0) return milestones === 1 ? '1 milestone' : `${milestones} milestones`
  const left = more.hidden.filter((node) => node.state !== 'done').length
  return left > 0 ? `${left} more` : `${more.hidden.length} done`
}

// ---------------------------------------------------------------- Layout

/** Where an item sits: `x` is its left edge and `y` its middle. */
export type Place = { x: number; y: number; w: number }
/** The stretch of the map a branch covers, and the height of its own card. */
export type Branch = { top: number; bottom: number; card: number }
export type Layout = {
  nodes: Shown[]
  places: Map<string, Place>
  branches: Map<string, Branch>
  width: number
  height: number
}

/** How far the map zooms out and in. At 1 its columns fill the room. */
export const ZOOM = { min: 0.5, max: 2 }

/** The sizes of the map at one zoom, before `scale`. */
export type Spacing = {
  /** How large everything is drawn. It changes less than the zoom, so words stay readable. */
  scale: number
  column: { task: number; milestone: number; goal: number; ambition: number }
  gap: number
  row: { task: number; more: number }
  /** The least height a card's branch takes, so a card never touches the next one. */
  least: { milestone: number; goal: number; ambition: number }
  /** Room after a branch, before the next one. */
  after: { milestone: number; goal: number }
  /** How thick the lines are. */
  line: number
  /** Zoomed far out: cards carry their ring and name only. */
  compact: boolean
}

/** Three looks the map moves between. Columns (task, milestone, goal, ambition) and the gap
 * between them follow the room there is for them. */
const ACROSS = [
  [192, 172, 190, 110, 30],
  [262, 214, 226, 136, 56],
  [430, 276, 292, 160, 132],
] as const
/** Rows (task, more), the room after a milestone and a goal, and the lines follow the zoom. */
const DOWN = [
  [27, 23, 7, 16, 0.6],
  [38, 32, 10, 28, 1],
  [50, 42, 24, 60, 1.1],
] as const
const widthOf = ([task, milestone, goal, ambition, gap]: readonly number[], own: boolean) =>
  task + milestone + goal + 2 * gap + (own ? 0 : ambition + gap)

/** The look at `value`, when the three looks are those at `stops`. */
function between(looks: typeof ACROSS | typeof DOWN, stops: readonly number[], value: number) {
  const at = value < stops[1] ? 0 : 1
  const part = Math.max(0, Math.min(1, (value - stops[at]) / (stops[at + 1] - stops[at])))
  return looks[at].map((from, index) => from + (looks[at + 1][index] - from) * part)
}
/** Wider than this the columns would drift apart. */
const WIDEST = 1320
const LEAST_SCALE = 0.8
const COMPACT_UNDER = 0.8

/**
 * The map's sizes in `room` pixels at `zoom`. The map gets as wide as the zoom says, but words
 * grow and shrink less than that: zooming in turns into room for whole names and air between
 * branches, and zooming out draws the branches together instead of making them too small to read.
 */
export function spacingFor(room: number, zoom: number, own = false): Spacing {
  const widths = ACROSS.map((look) => widthOf(look, own))
  const base = Math.max(0.84, Math.min(1.06, room / widths[1]))
  const scale = Math.max(LEAST_SCALE, base * zoom ** (zoom < 1 ? 0.45 : 0.35))
  const width = (Math.min(room, WIDEST) * zoom) / scale
  const [task, milestone, goal, ambition, gap] = between(ACROSS, widths, width)
  const [row, more, afterMilestone, afterGoal, line] = between(DOWN, [ZOOM.min, 1, ZOOM.max], zoom)
  const compact = zoom < COMPACT_UNDER
  return {
    scale,
    column: { task, milestone, goal, ambition },
    gap,
    row: { task: row, more },
    least: compact
      ? { milestone: 54, goal: 72, ambition: 170 }
      : { milestone: 94, goal: 108, ambition: 220 },
    after: { milestone: afterMilestone, goal: afterGoal },
    line,
    compact,
  }
}

/** A task that belongs to no milestone has the columns before it to itself. */
const LOOSE = 1.6

/**
 * Tasks on the left run into milestones, those into goals, and all into the ambition on the
 * right. Each branch is as tall as what it shows; its card starts in the middle of it.
 */
export function layoutMap(root: MapNode, detail: Detail, spacing: Spacing): Layout {
  const places = new Map<string, Place>()
  const branches = new Map<string, Branch>()
  const nodes: Shown[] = []
  const { column, gap, row, after } = spacing
  const milestoneX = column.task + gap
  const goalX = milestoneX + column.milestone + gap
  const x = { milestone: milestoneX, goal: goalX, ambition: goalX + column.goal + gap }

  let y = 10
  /** Puts `node` and all it shows at `y` and below; returns what it placed. */
  function put(node: Shown): Shown[] {
    nodes.push(node)
    if (node.kind === 'task' || node.kind === 'more') {
      const parent = node.parent?.kind
      // A row ends where the column before its parent does.
      const end =
        parent === 'milestone'
          ? column.task
          : parent === 'goal'
            ? x.milestone + column.milestone
            : x.goal + column.goal
      const h = node.kind === 'more' ? row.more : row.task
      const w = Math.min(end, column.task * (parent === 'milestone' ? 1 : LOOSE))
      places.set(node.key, { x: end - w, y: y + h / 2, w })
      y += h
      return [node]
    }
    const kind = node.kind === 'own' ? 'ambition' : node.kind
    const top = y
    const placed = shownChildren(node, detail).flatMap(put)
    const least = spacing.least[kind]
    const used = y - top
    if (used < least) {
      const add = (least - used) / 2
      for (const child of placed) {
        const place = places.get(child.key)
        if (place !== undefined) place.y += add
        const branch = branches.get(child.key)
        if (branch !== undefined) {
          branch.top += add
          branch.bottom += add
        }
      }
      y = top + least
    }
    branches.set(node.key, { top, bottom: y, card: least - 8 })
    places.set(node.key, { x: x[kind], y: (top + y) / 2, w: column[kind] })
    if (node.kind === 'goal') y += after.goal
    else if (node.kind === 'milestone') y += after.milestone
    return [node, ...placed]
  }
  if (root.kind === 'own') for (const child of root.children) put(child)
  else put(root)
  return {
    nodes,
    places,
    branches,
    width: root.kind === 'own' ? x.goal + column.goal : x.ambition + column.ambition,
    height: y + 6,
  }
}

/**
 * Where a branch's card sits while the map shows `top` to `bottom`. A long branch keeps its card
 * in the centre of the screen until its last step has gone by; a short one keeps it in the
 * middle of the part you can see, because centring several at once would pile them up. In between,
 * the two blend. The card never leaves its own branch.
 */
export function follow(branch: Branch, top: number, bottom: number): number {
  const seen = (Math.max(branch.top, top) + Math.min(branch.bottom, bottom)) / 2
  const tall = (branch.bottom - branch.top) / (bottom - top)
  const blend = Math.max(0, Math.min(1, (tall - 0.35) / 0.4))
  const at = seen + ((top + bottom) / 2 - seen) * blend
  const half = branch.card / 2
  return Math.max(branch.top + half, Math.min(at, branch.bottom - half))
}

/** The item nearest to a point of the map, by the middle of its box. */
export function nearestTo(places: ReadonlyMap<string, Place>, x: number, y: number): string | null {
  let nearest: string | null = null
  let least = Number.POSITIVE_INFINITY
  for (const [key, place] of places) {
    const far = Math.hypot(place.x + place.w / 2 - x, place.y - y)
    if (far < least) {
      least = far
      nearest = key
    }
  }
  return nearest
}

/** The curve from an item to the one above it. */
export function streamPath(node: Shown, from: Place, to: Place): string {
  const small = node.kind === 'task' || node.kind === 'more'
  const x1 = from.x + from.w - (small ? 14 : 6)
  const x2 = to.x + (node.parent?.kind === 'ambition' ? 28 : 6)
  const mid = (x1 + x2) / 2
  const r = (value: number) => Math.round(value * 10) / 10
  return `M${r(x1)} ${r(from.y)}C${r(mid)} ${r(from.y)} ${r(mid)} ${r(to.y)} ${r(x2)} ${r(to.y)}`
}

/** A line is as thick as what its item counts for: a stream that carries more is wider. */
export function streamWidth(node: Shown, root: MapNode): number {
  if (node.kind === 'more') return 2
  const share = node.above.at(-1)?.share ?? 0
  return Math.max(2.5, 2 + share * (root.kind === 'own' ? 9 : 62))
}

/** The goal the reader is in: the last one that starts above the reading line. The line moves from
 * the top of the screen to its bottom as you scroll, so the first and last goals get their turn. */
export function goalInView(
  layout: Layout,
  view: { top: number; bottom: number },
  scrolled: number,
): string | null {
  const line = view.top + (view.bottom - view.top) * Math.max(0, Math.min(1, scrolled))
  let current: string | null = null
  for (const node of layout.nodes) {
    if (node.kind !== 'goal') continue
    const branch = layout.branches.get(node.key)
    if (current === null || (branch !== undefined && branch.top <= line + 20)) current = node.key
  }
  return current
}

// ---------------------------------------------------------------- Table

export type TableRow = { node: Shown; depth: number; expanded: boolean | null }

/**
 * The map as rows: every root with what it shows at this level of detail. A search ignores the
 * level and keeps every item that matches, with the items above it.
 */
export function tableRows(
  roots: MapNode[],
  detail: Detail,
  closedRoots: ReadonlySet<string>,
  query = '',
): TableRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (node: MapNode) => {
    const text = node.title.toLowerCase()
    return words.every((word) => text.includes(word))
  }
  const rows: TableRow[] = []
  function search(node: MapNode, depth: number): boolean {
    const at = rows.length
    rows.push({ node, depth, expanded: null })
    let found = node.kind !== 'own' && matches(node)
    for (const child of node.children) found = search(child, depth + 1) || found
    if (!found) rows.length = at
    return found
  }
  function list(node: Shown, depth: number) {
    if (node.kind === 'more') {
      if (!node.open) rows.push({ node, depth, expanded: null })
      return
    }
    const root = node.parent === null
    const open = root ? !closedRoots.has(node.key) : modeOf(node, detail) !== 'none'
    rows.push({ node, depth, expanded: node.children.length === 0 ? null : open })
    if (open) for (const child of shownChildren(node, detail)) list(child, depth + 1)
  }
  for (const root of roots) {
    if (words.length > 0) search(root, 0)
    else list(root, 0)
  }
  return rows
}
