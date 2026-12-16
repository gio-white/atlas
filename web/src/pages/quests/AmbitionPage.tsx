import { Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

import { PageLoading, PageUnavailable } from '@/components/PageState'
import { CompletionControl } from '@/components/quests/CompletionControl'
import { GoalCard } from '@/components/quests/QuestCard'
import { QuestDetailBody, useDetailView, ViewSwitch } from '@/components/quests/QuestDetail'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { QuestHero, QuestPage, QuestPanel } from '@/components/quests/QuestHero'
import { LevelIcon } from '@/components/quests/QuestVisuals'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { MoveButtons, moveSibling, TaskList } from '@/components/quests/TaskList'
import { errorMessage, useQuestView } from '@/components/quests/useQuestView'
import { Button } from '@/components/ui/button'
import { getAmbitionView, updateQuestGoal } from '@/lib/api'
import { countLabel, doneTasksLabel, questDateLabel } from '@/lib/quests'

export function AmbitionPage() {
  const id = Number(useParams().id)
  const load = useCallback(() => getAmbitionView(id), [id])
  const { data, error, reload } = useQuestView(
    load,
    "Couldn't load this ambition.",
    `ambition:${id}`,
  )
  const [view, setView] = useDetailView()
  const [editing, setEditing] = useState(false)
  const [addingGoal, setAddingGoal] = useState(false)
  const [addingMilestoneTo, setAddingMilestoneTo] = useState<number | null>(null)
  const [moveError, setMoveError] = useState<string | null>(null)
  const refresh = useCallback(() => void reload(), [reload])

  useEffect(() => {
    void reload()
  }, [reload])

  if (error !== null && data === null) {
    return <PageUnavailable title="Ambition" message={error} />
  }
  if (data === null || data.ambition.id !== id) return <PageLoading />

  const { ambition, goals, tasks } = data
  const done = doneTasksLabel(ambition.done_tasks, ambition.total_tasks)

  async function moveGoal(index: number, direction: -1 | 1) {
    setMoveError(null)
    try {
      await moveSibling(goals, index, direction, (goalId, position) =>
        updateQuestGoal(goalId, { position }),
      )
    } catch (caught) {
      setMoveError(errorMessage(caught, "Couldn't reorder the goals."))
    } finally {
      refresh()
    }
  }

  return (
    <TaskDrawerProvider onChanged={refresh}>
      <QuestPage>
        <QuestHero
          kind="ambition"
          root={{ label: 'Main quests', to: '/quests' }}
          item={ambition}
          facts={[
            countLabel(ambition.goal_count, 'goal'),
            done,
            ambition.target_on === null ? null : `Target ${questDateLabel(ambition.target_on)}`,
          ]}
          onEdit={() => setEditing(true)}
          switcher={<ViewSwitch view={view} onChange={setView} />}
        >
          <CompletionControl kind="ambition" item={ambition} onChanged={refresh} />
        </QuestHero>

        <QuestDetailBody
          item={{ kind: 'ambition', id: ambition.id, title: ambition.title }}
          version={data}
          view={view}
        >
          <QuestPanel
            id="ambition-goals"
            title="Goals"
            icon={<LevelIcon kind="goal" />}
            action={
              <Button type="button" variant="outline" size="sm" onClick={() => setAddingGoal(true)}>
                <Plus className="size-3.5" aria-hidden />
                Add a goal
              </Button>
            }
          >
            {goals.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line px-4 py-4 text-sm text-muted">
                No goals yet. An ambition can stay a direction, or you can add goals that move it
                forward.
              </p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {goals.map((goal, index) => (
                  <li key={goal.id}>
                    <GoalCard
                      goal={goal}
                      onAddMilestone={() => setAddingMilestoneTo(goal.id)}
                      surface="inset"
                      showPath={false}
                      actions={
                        goals.length > 1 && (
                          <MoveButtons
                            label={goal.title}
                            canUp={index > 0}
                            canDown={index < goals.length - 1}
                            onMove={(direction) => void moveGoal(index, direction)}
                          />
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
            {moveError !== null && (
              <p role="alert" className="text-sm text-bad">
                {moveError}
              </p>
            )}
          </QuestPanel>

          <QuestPanel
            id="ambition-tasks"
            title="Tasks directly on this ambition"
            icon={<LevelIcon kind="task" />}
            hint="Work that serves the ambition without a goal of its own. Each counts toward the ambition like a goal does."
          >
            <TaskList
              tasks={tasks}
              home={{ kind: 'ambition', id: ambition.id }}
              onChanged={refresh}
            />
          </QuestPanel>
        </QuestDetailBody>
      </QuestPage>
      <QuestFormDialog
        open={editing}
        onOpenChange={setEditing}
        kind="ambition"
        item={ambition}
        onSaved={refresh}
      />
      {addingMilestoneTo !== null && (
        <QuestFormDialog
          open
          onOpenChange={(open) => !open && setAddingMilestoneTo(null)}
          kind="milestone"
          parent={{ kind: 'goal', id: addingMilestoneTo }}
          onSaved={refresh}
        />
      )}
      <QuestFormDialog
        open={addingGoal}
        onOpenChange={setAddingGoal}
        kind="goal"
        parent={{ kind: 'ambition', id: ambition.id }}
        onSaved={refresh}
      />
    </TaskDrawerProvider>
  )
}
