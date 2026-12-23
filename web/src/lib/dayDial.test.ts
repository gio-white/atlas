import { describe, expect, it } from 'vitest'

import type { QuestTask, ScheduledBlock, TimeBlock } from '@/lib/api'
import {
  currentSession,
  DIAL,
  dialPoint,
  dialSessions,
  dialTicks,
  hourAt,
  hoursInto,
  labelledStarts,
  minutesUntil,
  sessionAt,
  sessionSpan,
} from './dayDial'
import { localToUtc } from './timeBlocks'

const DAY = '2026-12-22'

function session(id: number, start: string, end: string, status = 'scheduled'): ScheduledBlock {
  return {
    block: {
      id,
      start_at: localToUtc(DAY, start),
      end_at: localToUtc(DAY, end),
      status,
    } as TimeBlock,
    task: { id, title: `Task ${id}` } as QuestTask,
  }
}

describe('the ring', () => {
  it('has midnight at the top and runs clockwise', () => {
    const middle = DIAL / 2
    const [x, y] = dialPoint(100, 0)
    expect([x, y].map(Math.round)).toEqual([middle, middle - 100])
    expect(dialPoint(100, 6).map(Math.round)).toEqual([middle + 100, middle])
    expect(hourAt(...dialPoint(90, 17.5)).hour).toBeCloseTo(17.5)
    expect(hourAt(...dialPoint(90, 17.5)).radius).toBeCloseTo(90)
  })

  it('counts an evening bedtime from before the day began', () => {
    expect(hoursInto(DAY, localToUtc('2026-12-21', '23:30'))).toBeCloseTo(-0.5)
    expect(sessionSpan(DAY, session(1, '09:00', '10:30'))).toEqual({ from: 9, to: 10.5 })
  })

  it('gives each quarter of an hour to a session, sleep, daylight or night', () => {
    const ticks = dialTicks([{ from: 9, to: 10 }], { from: -0.5, to: 6 }, { from: 7.5, to: 16.5 })
    expect(ticks).toHaveLength(96)
    const kind = (hour: number) => ticks[hour * 4].kind
    expect([0, 5.75, 6, 8, 9, 9.75, 10, 17, 23.5].map(kind)).toEqual([
      'sleep',
      'sleep',
      'night',
      'day',
      'session',
      'session',
      'day',
      'night',
      'sleep',
    ])
  })
})

describe('picking and labelling', () => {
  it('picks the session under a press, or one just beside it', () => {
    const spans = [
      { from: 9, to: 10 },
      { from: 14, to: 14.5 },
    ]
    expect(sessionAt(spans, 9.5)).toBe(0)
    expect(sessionAt(spans, 14.6)).toBe(1)
    expect(sessionAt(spans, 12)).toBeNull()
  })

  it('leaves out a label that would touch the one before it, also across midnight', () => {
    expect(labelledStarts([9, 9.5, 14])).toEqual([9, 14])
    expect(labelledStarts([0.25, 12, 23.75])).toEqual([0.25, 12])
  })
})

describe('sessions', () => {
  it('leaves out cancelled sessions and sorts the rest', () => {
    const shown = dialSessions([
      session(1, '14:00', '15:00'),
      session(2, '09:00', '10:00'),
      session(3, '11:00', '12:00', 'cancelled'),
    ])
    expect(shown.map((item) => item.block.id)).toEqual([2, 1])
  })

  it('finds the one running, then the next, then none', () => {
    const all = [session(1, '09:00', '10:00', 'completed'), session(2, '14:00', '15:00')]
    const at = (time: string) => new Date(localToUtc(DAY, time))
    expect(currentSession(all, at('09:30'))).toMatchObject({ running: false, item: all[1] })
    expect(currentSession(all, at('14:20'))).toMatchObject({ running: true, item: all[1] })
    expect(currentSession(all, at('15:30'))).toBeNull()
    expect(minutesUntil(at('13:15'), all[1].block.start_at)).toBe(45)
  })
})
