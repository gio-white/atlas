// Display helpers for the quest screens (docs/domain/quests.md#screens).
// Nothing here computes progress, eligibility, chapter state, or next action: the API returns
// those. These helpers only label, link, order, and search what the API sent.

import type {
  ChapterState,
  GoalTree,
  ItemRef,
  MainQuests,
  ParentKind,
  PromoteKind,
  QuestKind,
  SideQuestTree,
  TaskPriority,
  TaskStatus,
} from './api'
import { parseIsoDate } from './dates'
import { formatMinutes } from './format'

export const KIND_LABELS: Record<QuestKind, string> = {
  ambition: 'Ambition',
  goal: 'Goal',
  milestone: 'Milestone',
  chapter: 'Chapter',
  side_quest: 'Side quest',
  task: 'Task',
}

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  completed: 'Done',
}

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
}

export const CHAPTER_STATE_LABELS: Record<ChapterState, string> = {
  empty: 'Empty',
  not_started: 'Not started',
  in_progress: 'In progress',
  completed: 'Completed',
}

export const NOT_BROKEN_DOWN = 'Not broken down yet'

/** "42%" for a 0–1 progress value; the plain "Not broken down yet" when the API sent null. */
export function progressLabel(progress: number | null): string {
  if (progress === null) return NOT_BROKEN_DOWN
  return `${Math.round(clamp01(progress) * 100)}%`
}

/** "35%" for a normalized weight share, or null when there is nothing to show. */
export function shareLabel(share: number | null): string | null {
  if (share === null) return null
  return `${Math.round(clamp01(share) * 100)}%`
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/** Dates read as "7 Nov 2026" (docs/product/ux-writing.md). */
export function questDateLabel(isoDate: string): string {
  return parseIsoDate(isoDate.slice(0, 10)).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function estimateLabel(minutes: number | null): string | null {
  if (minutes === null) return null
  return formatMinutes(minutes)
}

/** "2 milestones", "1 task", "No tasks". */
export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  if (count === 0) return `No ${plural}`
  return `${count} ${count === 1 ? singular : plural}`
}

/** "3 of 7 tasks done", or null when there are no tasks under the item. */
export function doneTasksLabel(done: number, total: number): string | null {
  if (total === 0) return null
  return `${done} of ${total} ${total === 1 ? 'task' : 'tasks'} done`
}

/** Ancestor titles joined for a context line: "Become a better engineer › Move to Copenhagen". */
export function pathLabel(path: ItemRef[]): string {
  return path.map((ref) => ref.title).join(' › ')
}

/**
 * The screen that shows an item. Goals, ambitions, and side quests have their own pages;
 * milestones and chapters live on the nearest goal or side quest page, so the ancestor path
 * decides. Returns null when nothing navigable is known (an Inbox task).
 */
export function itemHref(item: ItemRef, path: ItemRef[] = []): string | null {
  const direct = pageHref(item)
  if (direct !== null) return direct
  for (const ancestor of [...path].reverse()) {
    const href = pageHref(ancestor)
    if (href !== null) return href
  }
  return null
}

function pageHref(ref: ItemRef): string | null {
  if (ref.kind === 'goal') return `/quests/goals/${ref.id}`
  if (ref.kind === 'ambition') return `/quests/ambitions/${ref.id}`
  if (ref.kind === 'side_quest') return `/quests/side-quests/${ref.id}`
  return null
}

/** Where a task's parent lives on screen, or null for Inbox and standalone tasks. */
export function taskContextHref(task: { parent: ItemRef | null; path: ItemRef[] }): string | null {
  if (task.parent === null) return null
  return itemHref(task.parent, task.path.slice(0, -1))
}

export type Positioned = { id: number; position: number }

/**
 * Move the item at `index` one step up (-1) or down (+1) and return the position updates to
 * send, one PATCH per changed item. Siblings are renumbered 0…n-1 in the new order, so ties
 * and gaps in stored positions cannot make a move a no-op (plan D16).
 */
export function reorder(items: Positioned[], index: number, direction: -1 | 1): Positioned[] {
  const target = index + direction
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return []
  const next = [...items]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
    .map((item, position) => ({ id: item.id, position, changed: item.position !== position }))
    .filter((item) => item.changed)
    .map(({ id, position }) => ({ id, position }))
}

/**
 * Move the item at `from` to `to` (drag and drop) and return the position updates to send.
 * Like `reorder`, siblings are renumbered 0…n-1 in the new order.
 */
export function moveTo(items: Positioned[], from: number, to: number): Positioned[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return []
  const next = [...items]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
    .map((item, position) => ({ id: item.id, position, changed: item.position !== position }))
    .filter((item) => item.changed)
    .map(({ id, position }) => ({ id, position }))
}

/** "Counts 60%" for a task whose weight was set by hand; null for an even split. */
export function weightTag(task: { weight: number | null; weight_share: number | null }) {
  if (task.weight === null || task.weight_share === null) return null
  return `Counts ${shareLabel(task.weight_share)}`
}

/**
 * Spread `total` over the other tasks after one weight changed, keeping their proportions, so
 * the set still adds up to 100. Values are rounded to whole percents; the rounding drift goes
 * to the largest other task.
 */
export function rebalance(
  weights: Record<number, number>,
  changedId: number,
  value: number,
): Record<number, number> {
  const fixed = Math.min(100, Math.max(0, Math.round(value)))
  const others = Object.keys(weights)
    .map(Number)
    .filter((id) => id !== changedId)
  const next: Record<number, number> = { ...weights, [changedId]: fixed }
  if (others.length === 0) return { ...next, [changedId]: 100 }
  const rest = 100 - fixed
  const before = others.reduce((sum, id) => sum + weights[id], 0)
  for (const id of others) {
    next[id] =
      before > 0 ? Math.round((weights[id] / before) * rest) : Math.round(rest / others.length)
  }
  const drift = 100 - Object.values(next).reduce((sum, weight) => sum + weight, 0)
  if (drift !== 0) {
    const largest = others.reduce((best, id) => (next[id] > next[best] ? id : best), others[0])
    next[largest] = Math.max(0, next[largest] + drift)
  }
  return next
}

/** Even whole-percent split that adds up to 100 (the first tasks take the remainder). */
export function evenWeights(ids: number[]): Record<number, number> {
  const base = Math.floor(100 / Math.max(ids.length, 1))
  const extra = 100 - base * ids.length
  return Object.fromEntries(ids.map((id, index) => [id, base + (index < extra ? 1 : 0)]))
}

/** "3 weeks" / "5 days": whole weeks from two weeks up. */
export function spanLabel(days: number): string {
  const abs = Math.abs(days)
  if (abs >= 14) {
    const weeks = Math.round(abs / 7)
    return `${weeks} weeks`
  }
  return `${abs} ${abs === 1 ? 'day' : 'days'}`
}

/** "6 months left" style countdown for a date `days` away. */
export function timeLeftLabel(days: number): string {
  if (days < 0) return `${spanLabel(days)} past the date`
  if (days === 0) return 'Due today'
  if (days >= 60) return `${Math.round(days / 30)} months left`
  return `${spanLabel(days)} left`
}

/** The pace line under a goal's title, from the API's `pace`. */
export function paceLabel(pace: {
  state: 'ahead' | 'on_pace' | 'behind' | 'overdue'
  days: number
  days_left: number
}): string {
  if (pace.state === 'overdue') return `Overdue by ${spanLabel(pace.days)}`
  if (pace.state === 'on_pace') return 'On pace'
  return `${pace.state === 'ahead' ? 'Ahead' : 'Behind'} by ${spanLabel(pace.days)}`
}

/** One line of a goal's first steps: a milestone with its tasks, or a task on the goal. */
export type FirstStep = { title: string; tasks: string[] }

/**
 * Read the first-steps box of the new goal flow. A line that starts at the margin is a step;
 * indented lines under it (spaces, a tab, or "-") are its tasks, which makes the step a
 * milestone. A step with nothing indented under it is a task directly on the goal.
 */
export function parseFirstSteps(text: string): FirstStep[] {
  const steps: FirstStep[] = []
  for (const raw of text.split('\n')) {
    if (raw.trim() === '') continue
    const indented = /^(\s+|\s*[-•*]\s)/.test(raw)
    const title = raw.replace(/^\s*[-•*]?\s*/, '').trim()
    if (title === '') continue
    if (indented && steps.length > 0) steps[steps.length - 1].tasks.push(title)
    else steps.push({ title, tasks: [] })
  }
  return steps
}

/**
 * Read an estimate typed as "90", "1h", "1h 30m", "1.5h", or "45m" into minutes; null when it
 * cannot be read or is not above zero.
 */
export function parseEstimate(text: string): number | null {
  const value = text.trim().toLowerCase()
  if (value === '') return null
  if (/^\d+$/.test(value)) return Number(value) > 0 ? Number(value) : null
  const match = value.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?$/)
  if (match === null || (match[1] === undefined && match[2] === undefined)) return null
  const minutes = Math.round(Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0))
  return minutes > 0 ? minutes : null
}

// --- Organize / promote targets -------------------------------------------------------------

export type QuestTarget = {
  kind: ParentKind
  id: number
  title: string
  /** Ancestor titles for display ("Ambition › Goal"), empty at the top level. */
  context: string
}

/**
 * Every place a task can go, in tree order: ambitions, their goals, each goal's milestones and
 * chapters, independent goals, then side quests and their chapters. Built from the read models
 * the screens already use (archived items are not in them). Completed items still accept tasks.
 */
/**
 * Where a task can be filed: ambitions, goals, milestones, and side quests. Chapters are
 * groups inside a milestone or side quest, not places to file to; a task joins one from the
 * milestone's page.
 */
export function collectTargets(
  main: MainQuests,
  goalTrees: GoalTree[],
  sideQuestTrees: SideQuestTree[],
): QuestTarget[] {
  const trees = new Map(goalTrees.map((tree) => [tree.goal.id, tree]))
  const targets: QuestTarget[] = []

  function addGoal(goal: { id: number; title: string }, context: string[]) {
    targets.push({ kind: 'goal', id: goal.id, title: goal.title, context: context.join(' › ') })
    const tree = trees.get(goal.id)
    if (tree === undefined) return
    const goalContext = [...context, goal.title]
    for (const { milestone } of tree.milestones) {
      targets.push({
        kind: 'milestone',
        id: milestone.id,
        title: milestone.title,
        context: goalContext.join(' › '),
      })
    }
  }

  for (const section of main.ambitions) {
    const { ambition } = section
    targets.push({ kind: 'ambition', id: ambition.id, title: ambition.title, context: '' })
    for (const goal of section.goals) addGoal(goal, [ambition.title])
  }
  for (const goal of main.independent_goals) addGoal(goal, [])
  for (const tree of sideQuestTrees) {
    const { side_quest: quest } = tree
    targets.push({ kind: 'side_quest', id: quest.id, title: quest.title, context: '' })
  }
  return targets
}

/**
 * Search-as-you-type over targets: every word of the query must appear in the title, the
 * context, or the level name, ignoring case. An empty query keeps everything.
 */
export function searchTargets(
  targets: QuestTarget[],
  query: string,
  kinds?: readonly ParentKind[],
): QuestTarget[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return targets.filter((target) => {
    if (kinds !== undefined && !kinds.includes(target.kind)) return false
    const haystack =
      `${target.title} ${target.context} ${KIND_LABELS[target.kind]}`.toLocaleLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}

/** What a promoted Inbox task needs as its parent (plan §5 promote rule). */
export const PROMOTE_PARENTS: Record<
  PromoteKind,
  { kinds: readonly ParentKind[]; required: boolean }
> = {
  ambition: { kinds: [], required: false },
  goal: { kinds: ['ambition'], required: false },
  side_quest: { kinds: [], required: false },
  milestone: { kinds: ['goal'], required: true },
  chapter: { kinds: ['milestone', 'side_quest'], required: true },
}

export const PROMOTE_KINDS: readonly PromoteKind[] = ['ambition', 'goal', 'side_quest', 'milestone']

// --- Inbox count ----------------------------------------------------------------------------

/** Window event the sidebar listens to so its Inbox count follows changes made on a page. */
export const INBOX_CHANGED_EVENT = 'atlas:inbox-changed'

export function notifyInboxChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(INBOX_CHANGED_EVENT))
}

// --- Anchors -----------------------------------------------------------------------------------

/** The map's key for an item, also the anchor id the item carries on its page. */
export function questKey(ref: { kind: QuestKind; id: number }): string {
  return `${ref.kind}-${ref.id}`
}

/** The item a `#kind-id` address points at, or null for any other hash. */
export function keyFromHash(hash: string): string | null {
  const match = /^#(ambition|goal|milestone|chapter|side_quest|task)-(\d+)$/.exec(hash)
  return match === null ? null : `${match[1]}-${match[2]}`
}

// ---------------------------------------------------------------- Plan colours

/** The goal or side quest a task serves, for the Plan's session colour; null for one-offs. */
export function questRootOf(task: { path: ItemRef[] }): ItemRef | null {
  return task.path.find((ref) => ref.kind === 'goal' || ref.kind === 'side_quest') ?? null
}

/** Eight hues far enough apart to tell sessions of different goals apart in both themes. */
export const ROOT_PALETTE = [
  'oklch(0.68 0.16 35)',
  'oklch(0.65 0.15 250)',
  'oklch(0.68 0.15 150)',
  'oklch(0.66 0.17 320)',
  'oklch(0.72 0.14 85)',
  'oklch(0.64 0.13 200)',
  'oklch(0.62 0.17 285)',
  'oklch(0.66 0.16 10)',
] as const

/** A stable colour per goal or side quest: the same item always gets the same hue. */
export function rootColour(ref: ItemRef): string {
  const salt = ref.kind === 'side_quest' ? 3 : 0
  return ROOT_PALETTE[(ref.id * 5 + salt) % ROOT_PALETTE.length]
}
