import { describe, expect, it } from 'vitest'

import { chapter, milestone, sideQuest, task } from '@/components/quests/testFixtures'

import type { Ambition, GoalTree, MainQuests, QuestGoal } from './api'
import {
  collectTargets,
  countLabel,
  doneTasksLabel,
  itemHref,
  keyFromHash,
  moveTo,
  paceLabel,
  parseEstimate,
  parseFirstSteps,
  progressLabel,
  questDateLabel,
  questKey,
  rebalance,
  reorder,
  searchTargets,
  shareLabel,
  taskContextHref,
  timeLeftLabel,
  weightTag,
} from './quests'

describe('labels', () => {
  it('shows "Not broken down yet" for null progress and rounds percentages', () => {
    expect(progressLabel(null)).toBe('Not broken down yet')
    expect(progressLabel(0.18888)).toBe('19%')
    expect(progressLabel(1)).toBe('100%')
  })

  it('formats weight shares, dates, and counts in plain words', () => {
    expect(shareLabel(null)).toBeNull()
    expect(shareLabel(1 / 3)).toBe('33%')
    expect(questDateLabel('2026-11-07')).toBe('7 Nov 2026')
    expect(questDateLabel('2026-10-25T09:00:00Z')).toBe('25 Oct 2026')
    expect(countLabel(0, 'milestone')).toBe('No milestones')
    expect(countLabel(1, 'milestone')).toBe('1 milestone')
    expect(countLabel(3, 'milestone')).toBe('3 milestones')
    expect(doneTasksLabel(0, 0)).toBeNull()
    expect(doneTasksLabel(2, 7)).toBe('2 of 7 tasks done')
    expect(doneTasksLabel(1, 1)).toBe('1 of 1 task done')
  })
})

describe('links', () => {
  it('links pages directly and milestones and chapters to the nearest page above them', () => {
    expect(itemHref({ kind: 'goal', id: 4, title: 'G' })).toBe('/quests/goals/4')
    expect(itemHref({ kind: 'ambition', id: 2, title: 'A' })).toBe('/quests/ambitions/2')
    expect(itemHref({ kind: 'side_quest', id: 3, title: 'S' })).toBe('/quests/side-quests/3')
    expect(
      itemHref({ kind: 'chapter', id: 9, title: 'C' }, [
        { kind: 'ambition', id: 1, title: 'A' },
        { kind: 'goal', id: 5, title: 'G' },
        { kind: 'milestone', id: 7, title: 'M' },
      ]),
    ).toBe('/quests/goals/5')
    expect(itemHref({ kind: 'milestone', id: 7, title: 'M' })).toBeNull()
  })

  it('finds where a task lives, or nothing for Inbox tasks', () => {
    expect(taskContextHref(task(1, 'Inbox thing'))).toBeNull()
    const path = [
      { kind: 'side_quest' as const, id: 2, title: 'Taxes' },
      { kind: 'chapter' as const, id: 8, title: 'Collect' },
    ]
    expect(taskContextHref(task(1, 'Receipts', { parent: path[1], path }))).toBe(
      '/quests/side-quests/2',
    )
  })
})

describe('reorder', () => {
  it('swaps neighbours and renumbers only what changed', () => {
    const items = [
      { id: 10, position: 0 },
      { id: 11, position: 1 },
      { id: 12, position: 2 },
    ]
    expect(reorder(items, 2, -1)).toEqual([
      { id: 12, position: 1 },
      { id: 11, position: 2 },
    ])
    expect(reorder(items, 0, -1)).toEqual([])
    expect(reorder(items, 2, 1)).toEqual([])
  })

  it('still moves an item when stored positions tie', () => {
    const items = [
      { id: 1, position: 0 },
      { id: 2, position: 0 },
    ]
    expect(reorder(items, 1, -1)).toEqual([{ id: 1, position: 1 }])
  })
})

describe('organize targets', () => {
  const ambition = { id: 1, title: 'Grow as an engineer' } as Ambition
  const goal = { id: 5, title: 'Move to Copenhagen' } as QuestGoal
  const solo = { id: 6, title: 'Run a half marathon' } as QuestGoal
  const main: MainQuests = {
    ambitions: [{ ambition, goals: [goal], tasks: [] }],
    independent_goals: [solo],
  }
  const goalTree: GoalTree = {
    goal,
    milestones: [
      {
        milestone: milestone(7, 'Learn Rust'),
        chapters: [{ chapter: chapter(9, 'Async'), tasks: [] }],
        tasks: [],
      },
    ],
    tasks: [],
  }
  const sideTree = {
    side_quest: sideQuest(3, 'Tax declaration'),
    chapters: [{ chapter: chapter(4, 'Collect documents'), tasks: [] }],
    tasks: [],
  }
  const targets = collectTargets(main, [goalTree], [sideTree])

  it('lists every place to file to in tree order with its context, chapters left out', () => {
    expect(targets.map((t) => `${t.kind}:${t.title}:${t.context}`)).toEqual([
      'ambition:Grow as an engineer:',
      'goal:Move to Copenhagen:Grow as an engineer',
      'milestone:Learn Rust:Grow as an engineer › Move to Copenhagen',
      'goal:Run a half marathon:',
      'side_quest:Tax declaration:',
    ])
  })

  it('matches every word against title, context, and level, ignoring case', () => {
    expect(searchTargets(targets, 'rust').map((t) => t.id)).toEqual([7])
    expect(searchTargets(targets, 'copenhagen rust').map((t) => t.id)).toEqual([7])
    expect(searchTargets(targets, 'SIDE tax').map((t) => t.id)).toEqual([3])
    expect(searchTargets(targets, '')).toHaveLength(targets.length)
    expect(searchTargets(targets, '', ['goal']).map((t) => t.id)).toEqual([5, 6])
  })
})

describe('anchors', () => {
  it('reads only #kind-id addresses as a selection', () => {
    expect(keyFromHash('#milestone-7')).toBe('milestone-7')
    expect(keyFromHash('#side_quest-3')).toBe('side_quest-3')
    expect(keyFromHash('#top')).toBeNull()
    expect(keyFromHash('')).toBeNull()
    expect(questKey({ kind: 'goal', id: 5 })).toBe('goal-5')
  })
})

describe('drag to reorder', () => {
  it('moves one item to a new place and renumbers what changed', () => {
    const items = [
      { id: 1, position: 0 },
      { id: 2, position: 1 },
      { id: 3, position: 2 },
    ]
    expect(moveTo(items, 0, 2)).toEqual([
      { id: 2, position: 0 },
      { id: 3, position: 1 },
      { id: 1, position: 2 },
    ])
    expect(moveTo(items, 1, 1)).toEqual([])
  })
})

describe('task weights', () => {
  it('shows a share only where a weight was set by hand', () => {
    expect(weightTag({ weight: null, weight_share: 0.5 })).toBeNull()
    expect(weightTag({ weight: 60, weight_share: 0.6 })).toBe('Counts 60%')
  })

  it('keeps the total at 100 when one weight changes', () => {
    expect(rebalance({ 1: 50, 2: 25, 3: 25 }, 1, 80)).toEqual({ 1: 80, 2: 10, 3: 10 })
    expect(rebalance({ 1: 34, 2: 33, 3: 33 }, 2, 0)).toEqual({ 1: 51, 2: 0, 3: 49 })
    const total = (weights: Record<number, number>) =>
      Object.values(weights).reduce((sum, value) => sum + value, 0)
    expect(total(rebalance({ 1: 33, 2: 33, 3: 34 }, 3, 51))).toBe(100)
  })
})

describe('pace', () => {
  it('says whether a goal keeps up with its date', () => {
    expect(paceLabel({ state: 'on_pace', days: 0, days_left: 200 })).toBe('On pace')
    expect(paceLabel({ state: 'behind', days: 23, days_left: 200 })).toBe('Behind by 3 weeks')
    expect(paceLabel({ state: 'ahead', days: 5, days_left: 20 })).toBe('Ahead by 5 days')
    expect(paceLabel({ state: 'overdue', days: 1, days_left: -1 })).toBe('Overdue by 1 day')
    expect(timeLeftLabel(200)).toBe('7 months left')
    expect(timeLeftLabel(10)).toBe('10 days left')
    expect(timeLeftLabel(0)).toBe('Due today')
  })
})

describe('new goal first steps', () => {
  it('reads steps, with indented lines as tasks of a milestone', () => {
    expect(
      parseFirstSteps('Learn Rust\n  Read the book\n- Build a CLI\nAsk Sam\n\nApply\n\tUpdate CV'),
    ).toEqual([
      { title: 'Learn Rust', tasks: ['Read the book', 'Build a CLI'] },
      { title: 'Ask Sam', tasks: [] },
      { title: 'Apply', tasks: ['Update CV'] },
    ])
    expect(parseFirstSteps('  orphan task')).toEqual([{ title: 'orphan task', tasks: [] }])
  })
})

describe('estimates', () => {
  it('reads minutes, hours, and both', () => {
    expect(parseEstimate('90')).toBe(90)
    expect(parseEstimate('1h 30m')).toBe(90)
    expect(parseEstimate('1.5h')).toBe(90)
    expect(parseEstimate('45m')).toBe(45)
    expect(parseEstimate('soon')).toBeNull()
    expect(parseEstimate('0')).toBeNull()
  })
})
