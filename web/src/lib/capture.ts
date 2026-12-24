// Display helpers for capture review in the Inbox (docs/domain/capture.md#screens).
// The API splits, dates, and ranks; these helpers only label, group, and link what it sent.

import type {
  Capture,
  CaptureItem,
  CaptureItemKind,
  CaptureItemState,
  ItemRef,
  PlaceKind,
} from './api'
import { itemHref } from './quests'

export const ITEM_KIND_LABELS: Record<CaptureItemKind, string> = {
  task: 'Task',
  note: 'Note',
  habit_tick: 'Habit done',
  metric_value: 'Value',
  goal: 'Goal',
  side_quest: 'Side quest',
  ambition: 'Ambition',
  complete_task: 'Task done',
}

/** The kinds you can switch an item to by hand. Ticks, values, and completions need
 * something to act on, so they only come from the parser. */
export const SWITCHABLE_KINDS: readonly CaptureItemKind[] = [
  'task',
  'note',
  'goal',
  'side_quest',
  'ambition',
]

export const PLACE_KIND_LABELS: Record<PlaceKind, string> = {
  ambition: 'Ambition',
  goal: 'Goal',
  milestone: 'Milestone',
  chapter: 'Chapter',
  side_quest: 'Side quest',
  task: 'Task',
  habit: 'Habit',
}

/** What each kind can go under; mirrors `check_place` in server/src/captures/filing.rs. */
const PLACES: Partial<Record<CaptureItemKind, readonly PlaceKind[]>> = {
  task: ['ambition', 'goal', 'milestone', 'chapter', 'side_quest'],
  note: ['ambition', 'goal', 'milestone', 'chapter', 'side_quest', 'task', 'habit'],
  goal: ['ambition'],
}

export function placeKindsFor(kind: CaptureItemKind): readonly PlaceKind[] {
  return PLACES[kind] ?? []
}

export function takesPlace(kind: CaptureItemKind): boolean {
  return placeKindsFor(kind).length > 0
}

/**
 * A recording kept for later: the speech server was not set up or not reachable, so it waits
 * (with the reason) until you convert it or type it instead. It is not running.
 */
export function isKeptRecording(capture: Capture): boolean {
  return capture.status === 'recorded' && capture.error !== null
}

/** Still moving through the pipeline on its own; the Inbox looks again until it stops. */
export function isRunning(capture: Capture): boolean {
  if (capture.status === 'recorded') return capture.error === null
  return capture.status === 'transcribing' || capture.status === 'parsing'
}

/**
 * How long to wait before looking at a running capture again: often at first, when most are
 * done within seconds, then less and less.
 */
export function watchDelay(waitedMs: number): number {
  if (waitedMs < 6000) return 300
  if (waitedMs < 20000) return 750
  return 1500
}

/** What a running capture is doing, for its card and the voice panel. */
export function runningLabel(capture: Capture): string {
  return capture.status === 'parsing' ? 'Splitting into items…' : 'Turning speech into text…'
}

/** How a voice capture ended, for the toast once it stops running. */
export function voiceOutcome(capture: Capture): { text: string; tone: 'good' | 'warn' | 'bad' } {
  if (isKeptRecording(capture)) {
    return { text: 'Recording kept to turn into text later.', tone: 'warn' }
  }
  if (capture.status === 'failed') {
    return { text: capture.error ?? "Couldn't split what you said.", tone: 'bad' }
  }
  const summary = captureSummary(capture)
  return { text: summary === '' ? 'Nothing to file in that.' : `Got it: ${summary}.`, tone: 'good' }
}

/** Captures still being split, kept recordings, and failed ones go to Processing; the rest wait
 * in To review. */
export function captureSections(captures: Capture[]): {
  processing: Capture[]
  review: Capture[]
} {
  const processing = captures.filter(
    (capture) => isRunning(capture) || isKeptRecording(capture) || capture.status === 'failed',
  )
  const review = captures.filter((capture) => !processing.includes(capture))
  return { processing, review }
}

export const STATE_LABELS: Record<Exclude<CaptureItemState, 'proposed'>, string> = {
  auto_filed: 'Filed',
  approved: 'Filed',
  discarded: 'Discarded',
}

/** "14:30" from the API's "14:30:00". */
export function clockLabel(value: string | null): string | null {
  return value === null ? null : value.slice(0, 5)
}

/** The page that shows what an approved item became, when it has one. */
export function resultHref(item: CaptureItem): string | null {
  if (item.result_kind === 'habit') return '/habits'
  if (item.result_id === null || item.result_kind === null) return null
  if (item.result_kind === 'entry') return '/entries'
  if (item.result_kind === 'note') return null
  const kinds = ['ambition', 'goal', 'side_quest'] as const
  const kind = kinds.find((k) => k === item.result_kind)
  if (kind === undefined) return null
  const ref: ItemRef = { kind, id: item.result_id, title: item.title }
  return itemHref(ref)
}

/** "Waiting 3 · Filed 2": how one capture stands. */
export function captureSummary(capture: Capture): string {
  const waiting = capture.items.filter((item) => item.state === 'proposed').length
  const filed = capture.items.filter(
    (item) => item.state === 'approved' || item.state === 'auto_filed',
  ).length
  const parts: string[] = []
  if (waiting > 0) parts.push(`${waiting} to review`)
  if (filed > 0) parts.push(`${filed} filed`)
  return parts.join(' · ')
}

/**
 * The server lists only captures that still need you. Keep the ones you finished during this
 * visit on screen (with their "Filed" lines) until you leave, newest first.
 */
export function mergeCaptures(current: Capture[], incoming: Capture[]): Capture[] {
  const ids = new Set(incoming.map((capture) => capture.id))
  const finished = current.filter((capture) => !ids.has(capture.id) && !capture.needs_review)
  return [...incoming, ...finished].sort(
    (a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id,
  )
}

/** Who sorted a capture, in plain words: the local model (with its time) or the built-in rules. */
export function parserLabel(parser: string | null): string | null {
  if (parser === null || parser === '') return null
  if (parser === 'rules') return 'Sorted by the built-in rules'
  if (parser.startsWith('rules (')) {
    return "The local model didn't answer, so the built-in rules sorted it"
  }
  const match = /^(.*) \((\d+(?:\.\d+)?) s\)$/.exec(parser)
  if (match === null) return `Sorted by ${parser}`
  return `Sorted by ${match[1]} in ${match[2]} s`
}
