// Builders for quest read models in component tests. Values mirror what the API sends.
import type {
  Ambition,
  Chapter,
  QuestGoal,
  QuestMap,
  QuestMilestone,
  QuestTask,
  SideQuest,
} from '@/lib/api'

const STAMP = '2026-11-01T09:00:00Z'

export function task(id: number, title: string, overrides: Partial<QuestTask> = {}): QuestTask {
  return {
    id,
    title,
    description: null,
    status: 'todo',
    priority: 'normal',
    estimate_minutes: null,
    due_on: null,
    weight: null,
    weight_share: null,
    position: id,
    parent: null,
    path: [],
    inbox: false,
    standalone: false,
    organized_at: STAMP,
    started_at: null,
    completed_at: null,
    archived_at: null,
    created_at: STAMP,
    updated_at: STAMP,
    planned_minutes: 0,
    block_count: 0,
    ...overrides,
  }
}

const STATE = {
  position: 0,
  archived_at: null,
  created_at: STAMP,
  updated_at: STAMP,
  path: [],
  description: null,
  planned_minutes: 0,
  eligible: false,
  open_children: [],
  next_action: null,
}

export function chapter(id: number, title: string, overrides: Partial<Chapter> = {}): Chapter {
  return {
    ...STATE,
    id,
    title,
    milestone_id: 1,
    side_quest_id: null,
    weight: null,
    weight_share: 0.5,
    state: 'not_started',
    task_count: 0,
    progress: 0,
    done_tasks: 0,
    total_tasks: 0,
    ...overrides,
  }
}

export function milestone(
  id: number,
  title: string,
  overrides: Partial<QuestMilestone> = {},
): QuestMilestone {
  return {
    ...STATE,
    id,
    title,
    goal_id: 1,
    due_on: null,
    pace: null,
    weight: null,
    weight_share: 1,
    chapter_count: 0,
    task_count: 0,
    progress: 0,
    done_tasks: 0,
    total_tasks: 0,
    status: 'active',
    completed_at: null,
    completed_with_open_items: false,
    ...overrides,
  }
}

export function sideQuest(
  id: number,
  title: string,
  overrides: Partial<SideQuest> = {},
): SideQuest {
  return {
    ...STATE,
    id,
    title,
    due_on: null,
    pace: null,
    chapter_count: 0,
    task_count: 0,
    progress: null,
    done_tasks: 0,
    total_tasks: 0,
    status: 'active',
    completed_at: null,
    completed_with_open_items: false,
    ...overrides,
  }
}

export function goal(id: number, title: string, overrides: Partial<QuestGoal> = {}): QuestGoal {
  return {
    ...STATE,
    id,
    title,
    ambition_id: null,
    success_description: null,
    due_on: null,
    pace: null,
    weight: null,
    weight_share: null,
    milestone_count: 0,
    task_count: 0,
    progress: null,
    done_tasks: 0,
    total_tasks: 0,
    status: 'active',
    completed_at: null,
    completed_with_open_items: false,
    ...overrides,
  }
}

export function ambition(id: number, title: string, overrides: Partial<Ambition> = {}): Ambition {
  return {
    ...STATE,
    id,
    title,
    target_on: null,
    weight: null,
    goal_count: 0,
    task_count: 0,
    progress: null,
    done_tasks: 0,
    total_tasks: 0,
    status: 'active',
    completed_at: null,
    completed_with_open_items: false,
    ...overrides,
  }
}

/**
 * One ambition with a goal whose first milestone has a chapter and three tasks (one done, one in
 * progress and next, one to do), a second milestone, and a loose task; and one goal on its own.
 */
export function questMap(): QuestMap {
  const next = task(2, 'Write a parser', { status: 'in_progress' })
  const counts = { progress: 1 / 3, done_tasks: 1, total_tasks: 3, next_action: next }
  const top = { kind: 'ambition' as const, id: 1, title: 'Better engineer' }
  const over = { kind: 'goal' as const, id: 1, title: 'Land a job' }
  return {
    ambitions: [
      {
        ambition: ambition(1, top.title, { ...counts, goal_count: 1 }),
        goals: [
          {
            goal: goal(1, over.title, { ...counts, ambition_id: 1, milestone_count: 2 }),
            milestones: [
              {
                milestone: milestone(1, 'Learn Rust', counts),
                chapters: [
                  {
                    chapter: chapter(9, 'Basics'),
                    tasks: [task(1, 'Read the book', { status: 'completed' }), next],
                  },
                ],
                tasks: [task(3, 'Handle errors')],
              },
              {
                milestone: milestone(2, 'Apply', { total_tasks: 1, next_action: task(4, 'CV') }),
                chapters: [],
                tasks: [task(4, 'CV')],
              },
            ],
            tasks: [],
          },
        ],
        tasks: [task(5, 'Weekly review')],
      },
    ],
    independent_goals: [{ goal: goal(2, 'Run far'), milestones: [], tasks: [] }],
    items: {
      'goal-1': {
        above: [{ item: top, share: 0.5, adds: 0.3 }],
        activity: { last_worked_on: null, quiet_days: 2, warmth: null },
      },
      'milestone-1': {
        above: [
          { item: over, share: 0.5, adds: 0.33 },
          { item: top, share: 0.25, adds: 0.17 },
        ],
        activity: null,
      },
    },
  }
}
