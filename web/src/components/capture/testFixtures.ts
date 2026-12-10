import type { Capture, CaptureItem } from '@/lib/api'

export function captureItem(overrides: Partial<CaptureItem> = {}): CaptureItem {
  return {
    id: 1,
    capture_id: 1,
    position: 0,
    kind: 'task',
    state: 'proposed',
    title: 'Send the tax documents',
    body: null,
    span: 'send the tax documents by friday',
    when_words: 'friday',
    due_on: '2026-12-11',
    start_time: null,
    end_time: null,
    priority: null,
    target: null,
    target_label: null,
    value: null,
    place: { kind: 'side_quest', key: '1', label: 'Tax declaration', score: null },
    candidates: [
      { kind: 'side_quest', key: '1', label: 'Tax declaration', score: 0.5 },
      { kind: 'goal', key: '2', label: 'Move to Copenhagen', score: 0.2 },
    ],
    corrections: [],
    result_kind: null,
    result_id: null,
    decided_at: null,
    ...overrides,
  }
}

export function capture(overrides: Partial<Capture> = {}): Capture {
  return {
    id: 1,
    source: 'text',
    status: 'ready',
    transcript_raw: 'send the tax documents by friday',
    transcript_clean: 'Send the tax documents by friday.',
    parser: 'rules',
    error: null,
    occurred_on: '2026-12-10',
    created_at: '2026-12-10T10:00:00Z',
    needs_review: true,
    has_audio: false,
    audio_seconds: null,
    language: null,
    items: [captureItem()],
    ...overrides,
  }
}
