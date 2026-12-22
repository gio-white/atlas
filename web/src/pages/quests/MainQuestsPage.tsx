import { ArrowRight, Compass, Flag, Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { EmptyState, PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { CornerAdd, NewTaskDialog } from '@/components/quests/AddMenu'
import { GoalWizard } from '@/components/quests/GoalWizard'
import { GoalCard } from '@/components/quests/QuestCard'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import {
  LevelEdge,
  LevelIcon,
  QuestBar,
  QuestRing,
  StatusChip,
} from '@/components/quests/QuestVisuals'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { useQuestView } from '@/components/quests/useQuestView'
import { useHeaderAdd } from '@/components/shell/useHeaderAdd'
import { Button } from '@/components/ui/button'
import { type AmbitionSection, getMainQuests } from '@/lib/api'
import { countLabel, doneTasksLabel, progressLabel, questDateLabel } from '@/lib/quests'

type Creating =
  | { kind: 'ambition' }
  | { kind: 'goal'; ambitionId: number | null }
  | { kind: 'milestone'; goalId: number }
  | { kind: 'task'; parent: { kind: 'ambition' | 'goal'; id: number; title: string } }
  | null

/** Goal titles shown on an ambition card before "+N more". */
const GOAL_PREVIEW = 3

/**
 * Main quests is a selector: one card per ambition (open it for its goals, milestones, and
 * tasks), then the goals under no ambition.
 */
export function MainQuestsPage() {
  const { data, error, reload } = useQuestView(
    getMainQuests,
    "Couldn't load your main quests.",
    'main-quests',
  )
  const [creating, setCreating] = useState<Creating>(null)
  const refresh = useCallback(() => void reload(), [reload])
  useHeaderAdd([
    { label: 'Goal', icon: Flag, onSelect: () => setCreating({ kind: 'goal', ambitionId: null }) },
    { label: 'Ambition', icon: Compass, onSelect: () => setCreating({ kind: 'ambition' }) },
  ])

  useEffect(() => {
    void reload()
  }, [reload])

  if (error !== null && data === null) {
    return <PageUnavailable title="Main quests" message={error} />
  }
  if (data === null) return <PageLoading />

  const empty = data.ambitions.length === 0 && data.independent_goals.length === 0

  return (
    <TaskDrawerProvider onChanged={refresh}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <PageHeader
            title="Main quests"
            description="Pick an ambition to see everything that moves it forward."
          />
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreating({ kind: 'ambition' })}
            >
              <LevelIcon kind="ambition" />
              New ambition
            </Button>
            <Button type="button" onClick={() => setCreating({ kind: 'goal', ambitionId: null })}>
              <Plus className="size-4" aria-hidden />
              New goal
            </Button>
          </div>
        </div>

        {empty && (
          <EmptyState
            title="No main quests yet"
            hint="Start with an ambition, a broad direction, or go straight to a goal you want to reach."
          />
        )}

        {data.ambitions.length > 0 && (
          <section aria-labelledby="ambitions" className="flex flex-col gap-3">
            <h2
              id="ambitions"
              className="flex items-center gap-2 px-1 text-xl font-semibold tracking-tight text-ink"
            >
              <LevelIcon kind="ambition" />
              Ambitions
            </h2>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {data.ambitions.map((section) => (
                <li key={section.ambition.id} className="flex min-w-0">
                  <AmbitionCard
                    section={section}
                    onAddGoal={() => setCreating({ kind: 'goal', ambitionId: section.ambition.id })}
                    onAddTask={() =>
                      setCreating({
                        kind: 'task',
                        parent: {
                          kind: 'ambition',
                          id: section.ambition.id,
                          title: section.ambition.title,
                        },
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.independent_goals.length > 0 && (
          <section aria-labelledby="independent-goals" className="flex flex-col gap-3">
            <h2
              id="independent-goals"
              className="flex items-center gap-2 px-1 text-xl font-semibold tracking-tight text-ink"
            >
              <LevelIcon kind="goal" />
              Independent goals
              <span className="text-xs font-normal text-muted">Goals under no ambition</span>
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {data.independent_goals.map((goal) => (
                <GoalCard
                  key={goal.id}
                  goal={goal}
                  onAddMilestone={() => setCreating({ kind: 'milestone', goalId: goal.id })}
                  onAddTask={() =>
                    setCreating({
                      kind: 'task',
                      parent: { kind: 'goal', id: goal.id, title: goal.title },
                    })
                  }
                />
              ))}
            </div>
          </section>
        )}
      </div>
      <QuestFormDialog
        open={creating?.kind === 'ambition'}
        onOpenChange={(open) => !open && setCreating(null)}
        kind="ambition"
        onSaved={refresh}
      />
      <GoalWizard
        open={creating?.kind === 'goal'}
        onOpenChange={(open) => !open && setCreating(null)}
        ambitionId={creating?.kind === 'goal' ? creating.ambitionId : null}
        onSaved={refresh}
      />
      <NewTaskDialog
        parent={creating?.kind === 'task' ? creating.parent : null}
        onOpenChange={(open) => !open && setCreating(null)}
        onAdded={refresh}
      />
      {creating?.kind === 'milestone' && (
        <QuestFormDialog
          open
          onOpenChange={(open) => !open && setCreating(null)}
          kind="milestone"
          parent={{ kind: 'goal', id: creating.goalId }}
          onSaved={refresh}
        />
      )}
    </TaskDrawerProvider>
  )
}

/**
 * An ambition to pick: its ring, title, facts, and the goals under it at a glance. The whole
 * card opens the ambition; the corner Add menu adds a goal or a task to it.
 */
function AmbitionCard({
  section,
  onAddGoal,
  onAddTask,
}: {
  section: AmbitionSection
  onAddGoal: () => void
  onAddTask: () => void
}) {
  const { ambition, goals, tasks } = section
  const href = `/quests/ambitions/${ambition.id}`
  const done = doneTasksLabel(ambition.done_tasks, ambition.total_tasks)
  const completed = ambition.status === 'completed'
  const shown = goals.slice(0, GOAL_PREVIEW)
  const more = goals.length - shown.length
  return (
    <Glass
      as="article"
      variant="panel"
      radius={32}
      aria-labelledby={`ambition-${ambition.id}`}
      className="group/card relative flex w-full min-w-0 flex-col gap-4 overflow-hidden rounded-card p-5 pl-6 transition-transform duration-200 hover:-translate-y-0.5"
    >
      <LevelEdge kind="ambition" />
      <CornerAdd
        title={ambition.title}
        options={[
          { kind: 'goal', label: 'Goal', onSelect: onAddGoal },
          { kind: 'task', label: 'Task', onSelect: onAddTask },
        ]}
      />
      {ambition.status !== 'active' && (
        <div className="flex pr-8 sm:pr-20">
          <StatusChip status={ambition.status} openItems={ambition.completed_with_open_items} />
        </div>
      )}
      <div className="flex items-start gap-4 pr-8 sm:pr-20">
        <QuestRing
          kind="ambition"
          value={ambition.progress}
          completed={completed}
          openItems={ambition.completed_with_open_items}
          size={64}
        />
        <div className="min-w-0 flex-1">
          <h3
            id={`ambition-${ambition.id}`}
            className="font-display text-xl leading-snug font-semibold tracking-tight text-ink"
          >
            <Link
              to={href}
              className="after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent"
            >
              {ambition.title}
            </Link>
          </h3>
          {ambition.description !== null && (
            <p className="mt-1 line-clamp-2 text-sm text-muted">{ambition.description}</p>
          )}
          <p className="mt-1.5 text-xs text-muted">
            {[
              countLabel(ambition.goal_count, 'goal'),
              tasks.length > 0 ? countLabel(tasks.length, 'direct task') : null,
              done,
              ambition.target_on === null ? null : `Target ${questDateLabel(ambition.target_on)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>
      {goals.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line px-3 py-2.5 text-sm text-muted">
          No goals yet. What concrete outcome would move this forward?
        </p>
      ) : (
        <ul aria-label="Goals" className="flex flex-col gap-1.5">
          {shown.map((goal) => (
            <li
              key={goal.id}
              className="flex items-center gap-2 rounded-xl bg-[var(--glass-inset)] px-3 py-2 ring-1 ring-line/70 ring-inset"
            >
              <LevelIcon kind="goal" className="size-3.5" label />
              <span className="min-w-0 flex-1 truncate text-sm text-ink">{goal.title}</span>
              <QuestBar
                kind="goal"
                value={goal.progress}
                completed={goal.status === 'completed'}
                className="w-14 shrink-0"
              />
              <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted">
                {goal.progress === null ? '—' : progressLabel(goal.progress)}
              </span>
            </li>
          ))}
          {more > 0 && <li className="px-3 text-xs text-muted">+{more} more</li>}
        </ul>
      )}
      <span className="mt-auto inline-flex items-center gap-1.5 self-end text-sm font-medium text-accent">
        Open
        <ArrowRight
          className="size-4 transition-transform duration-200 group-hover/card:translate-x-0.5"
          aria-hidden
        />
      </span>
    </Glass>
  )
}
