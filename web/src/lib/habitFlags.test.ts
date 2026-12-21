import { describe, expect, it } from 'vitest'

import { FLAG_LOOK, HABIT_FLAGS, priorityFirst } from './habitFlags'

const row = (slug: string, flag?: 'priority' | 'watch' | 'steady' | null) => ({
  habit: { slug, flag },
})

describe('habit flags', () => {
  it('lists Priority, Watch, Steady, each with a label and a hint', () => {
    expect(HABIT_FLAGS.map((flag) => FLAG_LOOK[flag].label)).toEqual([
      'Priority',
      'Watch',
      'Steady',
    ])
    for (const flag of HABIT_FLAGS) expect(FLAG_LOOK[flag].hint).not.toBe('')
  })

  it('puts Priority habits first and keeps every other order', () => {
    const rows = [
      row('a'),
      row('b', 'priority'),
      row('c', 'watch'),
      row('d', 'priority'),
      row('e', null),
    ]
    expect(priorityFirst(rows).map((one) => one.habit.slug)).toEqual(['b', 'd', 'a', 'c', 'e'])
  })
})
