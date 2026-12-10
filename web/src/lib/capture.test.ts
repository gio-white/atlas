import { describe, expect, it } from 'vitest'

import { capture, captureItem } from '@/components/capture/testFixtures'

import {
  captureSections,
  captureSummary,
  clockLabel,
  mergeCaptures,
  parserLabel,
  placeKindsFor,
  resultHref,
  takesPlace,
  waitingCount,
} from './capture'

describe('capture helpers', () => {
  it('sorts running and failed captures into Processing', () => {
    const running = capture({ id: 1, status: 'parsing', items: [] })
    const failed = capture({ id: 2, status: 'failed', items: [] })
    const ready = capture({ id: 3 })
    expect(captureSections([running, failed, ready])).toEqual({
      processing: [running, failed],
      review: [ready],
    })
  })

  it('counts waiting items and summarises a capture', () => {
    const mixed = capture({
      items: [captureItem(), captureItem({ id: 2, state: 'auto_filed', kind: 'note' })],
    })
    expect(waitingCount([mixed, capture()])).toBe(2)
    expect(captureSummary(mixed)).toBe('1 to review · 1 filed')
  })

  it('knows where each kind can go', () => {
    expect(placeKindsFor('goal')).toEqual(['ambition'])
    expect(takesPlace('habit_tick')).toBe(false)
    expect(takesPlace('note')).toBe(true)
  })

  it('labels times and links results', () => {
    expect(clockLabel('14:30:00')).toBe('14:30')
    expect(clockLabel(null)).toBeNull()
    expect(resultHref(captureItem({ result_kind: 'habit', result_id: 3 }))).toBe('/habits')
    expect(resultHref(captureItem({ result_kind: 'note', result_id: 3 }))).toBeNull()
    expect(resultHref(captureItem({ result_kind: 'side_quest', result_id: 4 }))).toBe(
      '/quests/side-quests/4',
    )
  })

  it('keeps captures finished during this visit until you leave', () => {
    const open = capture({ id: 2, created_at: '2026-12-10T11:00:00Z' })
    const finished = capture({ id: 1, needs_review: false })
    const stale = capture({ id: 3, created_at: '2026-12-10T09:00:00Z' })
    expect(mergeCaptures([finished, stale], [open]).map((c) => c.id)).toEqual([2, 1])
  })

  it('says who sorted a capture in plain words', () => {
    expect(parserLabel('rules')).toBe('Sorted by the built-in rules')
    expect(parserLabel('rules (could not reach the model server: refused)')).toBe(
      "The local model didn't answer, so the built-in rules sorted it",
    )
    expect(parserLabel('qwen3.5-2b (3.2 s)')).toBe('Sorted by qwen3.5-2b in 3.2 s')
    expect(parserLabel(null)).toBeNull()
  })
})
