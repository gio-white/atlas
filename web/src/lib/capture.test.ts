import { describe, expect, it } from 'vitest'

import { capture, captureItem } from '@/components/capture/testFixtures'

import {
  captureSections,
  captureSummary,
  clockLabel,
  isKeptRecording,
  isRunning,
  mergeCaptures,
  parserLabel,
  placeKindsFor,
  resultHref,
  runningLabel,
  takesPlace,
  voiceOutcome,
  watchDelay,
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

  it('tells a recording on its way from one kept for later', () => {
    const fresh = capture({ status: 'recorded', source: 'voice', has_audio: true, items: [] })
    const kept = { ...fresh, error: 'No speech server is set up.' }
    expect(isRunning(fresh)).toBe(true)
    expect(isKeptRecording(fresh)).toBe(false)
    expect(isRunning(kept)).toBe(false)
    expect(isKeptRecording(kept)).toBe(true)
    expect(captureSections([kept]).processing).toEqual([kept])
    expect(runningLabel(fresh)).toBe('Turning speech into text…')
    expect(runningLabel(capture({ status: 'parsing' }))).toBe('Splitting into items…')
  })

  it('words how a voice capture ended', () => {
    expect(voiceOutcome(capture())).toEqual({ text: 'Got it: 1 to review.', tone: 'good' })
    expect(voiceOutcome(capture({ items: [] })).text).toBe('Nothing to file in that.')
    expect(voiceOutcome(capture({ status: 'recorded', error: 'down', items: [] })).tone).toBe(
      'warn',
    )
    expect(voiceOutcome(capture({ status: 'failed', error: 'boom' }))).toEqual({
      text: 'boom',
      tone: 'bad',
    })
  })

  it('counts waiting items and summarises a capture', () => {
    const mixed = capture({
      items: [captureItem(), captureItem({ id: 2, state: 'auto_filed', kind: 'note' })],
    })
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

  it('looks again often at first, then less', () => {
    expect([0, 5999, 6000, 19999, 20000].map(watchDelay)).toEqual([300, 300, 750, 750, 1500])
  })
})
