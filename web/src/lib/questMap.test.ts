import { describe, expect, it } from 'vitest'

import { chapter, goal, milestone, questMap, task } from '@/components/quests/testFixtures'

import type { QuestMap } from './api'
import {
  buildMap,
  type Detail,
  foldedOrNot,
  follow,
  goalInView,
  type Level,
  layoutMap,
  type MapNode,
  moreLabel,
  newsBetween,
  revealing,
  type Shown,
  shownChildren,
  spacingFor,
  tableRows,
  toggled,
  warmthOf,
  withDraft,
} from './questMap'

const at = (level: Level): Detail => ({ level, branches: new Map() })
const titles = (nodes: Shown[]) =>
  nodes.map((node) => (node.kind === 'more' ? moreLabel(node) : node.title))

function tree() {
  const { roots, byKey } = buildMap(questMap())
  const get = (key: string) => byKey.get(key) as MapNode
  return { roots, get }
}

describe('buildMap', () => {
  it('nests every level under one root per ambition, then the goals on their own', () => {
    const { roots, get } = tree()
    expect(titles(roots)).toEqual(['Better engineer', 'On their own'])
    expect(titles(roots[0].children)).toEqual(['Land a job', 'Weekly review'])
    expect(titles(get('milestone-1').children)).toEqual([
      'Read the book',
      'Write a parser',
      'Handle errors',
    ])
    expect(get('goal-1').state).toBe('doing')
    expect(get('milestone-2').state).toBe('todo')
    expect(get('goal-2').state).toBe('empty')
  })

  it('leads from a chapter to the milestone that holds it', () => {
    const { get } = tree()
    expect(get('chapter-9')).toBe(get('milestone-1'))
    expect(get('task-1')).toMatchObject({ chapter: { id: 9, title: 'Basics' } })
  })

  it('has no root for goals on their own when there are none', () => {
    expect(buildMap({ ...questMap(), independent_goals: [] }).roots).toHaveLength(1)
  })
})

describe('level of detail', () => {
  it('shows less or more of the same branches at each step', () => {
    const { get } = tree()
    const [first, step] = [get('goal-1'), get('milestone-1')]
    expect(titles(shownChildren(first, at('goals')))).toEqual(['2 milestones'])
    expect(titles(shownChildren(first, at('milestones')))).toEqual(['Learn Rust', 'Apply'])
    expect(shownChildren(step, at('milestones'))).toEqual([])
    expect(titles(shownChildren(step, at('next')))).toEqual(['Write a parser', '1 more'])
    expect(titles(shownChildren(step, at('all')))).toEqual([
      'Read the book',
      'Write a parser',
      'Handle errors',
      'Show less',
    ])
  })

  it('opens one branch on its own, and folds it back to its next task', () => {
    const { get } = tree()
    const open = toggled(get('milestone-1'), at('next'))
    expect(shownChildren(get('milestone-1'), open)).toHaveLength(4)
    expect(titles(shownChildren(get('milestone-2'), open))).toEqual(['CV'])
    const back = toggled(get('milestone-1'), open)
    expect(titles(shownChildren(get('milestone-1'), back))).toEqual(['Write a parser', '1 more'])
  })

  it('opens what is needed to show an item, and nothing when it already shows', () => {
    const { get } = tree()
    expect(revealing(get('task-2'), at('next')).branches.size).toBe(0)
    expect([...revealing(get('task-3'), at('next')).branches.keys()]).toEqual(['milestone-1'])
    expect([...revealing(get('task-3'), at('goals')).branches.keys()].sort()).toEqual([
      'goal-1',
      'milestone-1',
    ])
  })
})

describe('newsBetween', () => {
  /** The map with the second milestone's only task done, and the milestone reached or not. */
  function finished(status: 'active' | 'completed') {
    const map = questMap()
    const step = map.ambitions[0].goals[0].milestones[1]
    step.tasks = [task(4, 'CV', { status: 'completed' })]
    step.milestone = { ...step.milestone, eligible: true, progress: 1, status }
    return buildMap(map)
  }

  it('says what was finished and what now can be', () => {
    const news = newsBetween(buildMap(questMap()), finished('active'))
    expect(news?.done.map((node) => node.key)).toEqual(['task-4'])
    expect(news?.ready?.key).toBe('milestone-2')
  })

  it('says when a milestone is reached, and offers nothing twice', () => {
    const news = newsBetween(finished('active'), finished('completed'))
    expect(news?.done.map((node) => node.key)).toEqual(['milestone-2'])
    expect(news?.ready).toBeNull()
  })

  it('has nothing to say when nothing was finished, or something was reopened', () => {
    expect(newsBetween(finished('active'), finished('active'))).toBeNull()
    expect(newsBetween(finished('completed'), buildMap(questMap()))).toBeNull()
  })

  it('leaves out what is new on the map', () => {
    const before = questMap()
    before.ambitions[0].goals[0].milestones.pop()
    expect(newsBetween(buildMap(before), finished('completed'))).toBeNull()
  })
})

describe('warmthOf', () => {
  it('is the goal’s, down to its tasks, and nothing outside a goal', () => {
    const map = questMap()
    map.items['goal-1'].activity = { last_worked_on: null, quiet_days: 30, warmth: 'cold' }
    const { byKey } = buildMap(map)
    expect(warmthOf(byKey.get('task-2') as MapNode)).toBe('cold')
    expect(warmthOf(byKey.get('task-5') as MapNode)).toBeNull()
  })
})

describe('withDraft', () => {
  it('adds the goal being written after the goals and leaves the map alone', () => {
    const { roots } = tree()
    const drawn = withDraft(roots[0], {
      title: '',
      ambitionId: 1,
      steps: [{ title: 'Find a flat', tasks: ['Set a budget'] }],
    })
    expect(titles(drawn.children)).toEqual(['Land a job', 'New goal', 'Weekly review'])
    expect(titles(shownChildren(drawn.children[1], at('goals')))).toEqual(['Find a flat'])
    expect(roots[0].children).toHaveLength(2)
  })
})

/** 10 goals of 6 milestones of 7 tasks: far more than one screen. */
function big(): MapNode {
  const map: QuestMap = questMap()
  let id = 100
  map.ambitions[0].goals = Array.from({ length: 10 }, (_, g) => ({
    goal: goal(g + 1, `Goal ${g + 1}`, { total_tasks: 42 }),
    tasks: [],
    milestones: Array.from({ length: 6 }, (_, m) => {
      const own = g * 10 + m + 1
      const tasks = Array.from({ length: 7 }, () => task(id++, 'Task'))
      return {
        milestone: milestone(own, `Milestone ${own}`, { total_tasks: 7, next_action: tasks[0] }),
        chapters: [{ chapter: chapter(own, 'Chapter'), tasks: tasks.slice(0, 2) }],
        tasks: tasks.slice(2),
      }
    }),
  }))
  return buildMap(map).roots[0]
}

describe('spacingFor', () => {
  const zooms = [0.5, 0.7, 0.8, 1, 1.4, 2]
  const width = (zoom: number) => {
    const spacing = spacingFor(1000, zoom)
    return layoutMap(big(), at('next'), spacing).width * spacing.scale
  }

  it('fills the room at zoom 1, and grows with the zoom', () => {
    expect(Math.abs(width(1) - 1000)).toBeLessThan(20)
    const widths = zooms.map(width)
    expect(widths).toEqual([...widths].sort((a, b) => a - b))
  })

  it('turns zoom into room more than into size, so words stay readable', () => {
    const [far, , , normal, , near] = zooms.map((zoom) => spacingFor(1000, zoom))
    expect(far.scale).toBeGreaterThanOrEqual(0.8)
    expect(near.scale).toBeLessThan(1.4)
    expect(near.column.task).toBeGreaterThan(normal.column.task * 1.4)
    expect(near.after.goal).toBeGreaterThan(normal.after.goal * 1.4)
    expect(far.compact).toBe(true)
    expect(normal.compact).toBe(false)
  })

  it('never lets a branch touch the next one', () => {
    for (const zoom of zooms) {
      const layout = layoutMap(big(), at('next'), spacingFor(1000, zoom))
      const goals = layout.nodes.filter((node) => node.kind === 'goal')
      for (const [index, node] of goals.slice(1).entries()) {
        const above = layout.branches.get(goals[index].key)
        const own = layout.branches.get(node.key)
        expect(own?.top).toBeGreaterThan(above?.bottom ?? Number.POSITIVE_INFINITY)
      }
    }
  })
})

describe('layoutMap', () => {
  it('stacks branches without touching, at every level of detail', () => {
    for (const level of ['goals', 'milestones', 'next', 'all'] as const) {
      const layout = layoutMap(big(), at(level), spacingFor(900, 1))
      for (const kind of ['goal', 'milestone']) {
        const branches = layout.nodes
          .filter((node) => node.kind === kind)
          .map((node) => layout.branches.get(node.key))
        for (const [index, branch] of branches.entries()) {
          if (branch === undefined) throw new Error('a branch has no place')
          expect(branch.bottom - branch.top).toBeGreaterThanOrEqual(branch.card)
          const before = branches[index - 1]
          if (before !== undefined) expect(branch.top).toBeGreaterThanOrEqual(before.bottom)
        }
      }
      expect(layout.places.size).toBe(layout.nodes.length)
    }
  })

  it('keeps every column in its place whatever is open', () => {
    const root = big()
    const some = layoutMap(root, at('next'), spacingFor(900, 1))
    const all = layoutMap(root, at('all'), spacingFor(900, 1))
    for (const key of ['ambition-1', 'goal-3', 'milestone-21'])
      expect(all.places.get(key)?.x).toBe(some.places.get(key)?.x)
    expect(all.width).toBe(some.width)
  })

  it('says which goal you are in, from the first at the top to the last at the end', () => {
    const layout = layoutMap(big(), at('all'), spacingFor(900, 1))
    expect(goalInView(layout, { top: 0, bottom: 700 }, 0)).toBe('goal-1')
    const end = { top: layout.height - 700, bottom: layout.height }
    expect(goalInView(layout, end, 1)).toBe('goal-10')
  })
})

describe('follow', () => {
  const long = { top: 1000, bottom: 4000, card: 80 }

  it('keeps the card of a long branch centred until its last step goes by', () => {
    expect(follow(long, 1500, 2200)).toBe(1850)
    expect(follow(long, 2500, 3200)).toBe(2850)
    // The branch ends, so its card stops there and leaves with it.
    expect(follow(long, 3700, 4400)).toBe(3960)
    // And it has not started yet.
    expect(follow(long, 0, 700)).toBe(1040)
  })

  it('moves without a jump as you scroll', () => {
    let before = follow(long, 0, 700)
    for (let top = 5; top < 4500; top += 5) {
      const now = follow(long, top, top + 700)
      expect(Math.abs(now - before)).toBeLessThanOrEqual(10)
      before = now
    }
  })

  it('leaves the card of a short branch in the middle of it', () => {
    expect(follow({ top: 100, bottom: 220, card: 80 }, 0, 700)).toBe(160)
  })
})

describe('tableRows', () => {
  const rows = (level: Level, query = '', closed: string[] = []) =>
    tableRows(tree().roots, at(level), new Set(closed), query).map(
      ({ node, depth }) => `${depth} ${node.kind === 'more' ? moreLabel(node) : node.title}`,
    )

  it('lists the levels nested, at the same detail as the map', () => {
    expect(rows('next')).toEqual([
      '0 Better engineer',
      '1 Land a job',
      '2 Learn Rust',
      '3 Write a parser',
      '3 1 more',
      '2 Apply',
      '3 CV',
      '1 Weekly review',
      '0 On their own',
      '1 Run far',
    ])
    expect(rows('all', '', ['ambition-1', 'own'])).toEqual(['0 Better engineer', '0 On their own'])
  })

  it('finds any item with the ones above it, whatever is folded', () => {
    expect(rows('goals', 'errors HANDLE')).toEqual([
      '0 Better engineer',
      '1 Land a job',
      '2 Learn Rust',
      '3 Handle errors',
    ])
    expect(rows('all', 'nothing like this')).toEqual([])
  })

  it('folds a milestone all the way, unlike the map', () => {
    const { get } = tree()
    const folded = foldedOrNot(get('milestone-1'), at('next'))
    expect(shownChildren(get('milestone-1'), folded)).toEqual([])
  })
})
