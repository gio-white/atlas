import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

import { PageLoading, PageUnavailable } from '@/components/PageState'
import { NewTaskDialog } from '@/components/quests/AddMenu'
import { useCompletion } from '@/components/quests/CompletionControl'
import { GoalWizard } from '@/components/quests/GoalWizard'
import { GoalCard } from '@/components/quests/QuestCard'
import { QuestDetailBody } from '@/components/quests/QuestDetail'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { QuestHero, QuestPage, QuestPanel } from '@/components/quests/QuestHero'
import { LevelIcon } from '@/components/quests/QuestVisuals'
import {
  DragHandle,
  HOVER_CONTROLS,
  RowMenu,
  useDragReorder,
} from '@/components/quests/RowControls'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { savePositions, TaskList } from '@/components/quests/TaskList'
import { errorMessage, useQuestView } from '@/components/quests/useQuestView'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { type AmbitionSection, getAmbitionView, updateQuestGoal } from '@/lib/api'
import { countLabel, doneTasksLabel, type Positioned, questDateLabel, reorder } from '@/lib/quests'

export function AmbitionPage() {
  const id = Number(useParams().id)
  const load = useCallback(() => getAmbitionView(id), [id])
  const { data, error, reload } = useQuestView(
    load,
    "Couldn't load this ambition.",
    `ambition:${id}`,
  )
  const refresh = useCallback(() => void reload(), [reload])

  useEffect(() => {
    void reload()
  }, [reload])

  if (error !== null && data === null) {
    return <PageUnavailable title="Ambition" message={error} />
  }
  if (data === null || data.ambition.id !== id) return <PageLoading />

  return <AmbitionBody data={data} onChanged={refresh} />
}

function AmbitionBody({ data, onChanged }: { data: AmbitionSection; onChanged: () => void }) {
  const { ambition, goals, tasks } = data
  const [editing, setEditing] = useState(false)
  const [addingGoal, setAddingGoal] = useState(false)
  const [addingMilestoneTo, setAddingMilestoneTo] = useState<number | null>(null)
  const [addingTaskTo, setAddingTaskTo] = useState<{ id: number; title: string } | null>(null)
  const [moveError, setMoveError] = useState<string | null>(null)
  const completion = useCompletion('ambition', ambition, onChanged)

  async function commitGoals(updates: Positioned[]) {
    setMoveError(null)
    try {
      await savePositions(updates, (goalId, position) => updateQuestGoal(goalId, { position }))
    } catch (caught) {
      setMoveError(errorMessage(caught, "Couldn't reorder the goals."))
    } finally {
      onChanged()
    }
  }
  const drag = useDragReorder(goals, commitGoals)

  return (
    <TaskDrawerProvider onChanged={onChanged}>
      <QuestPage>
        <QuestHero
          kind="ambition"
          root={{ label: 'Main quests', to: '/quests' }}
          item={ambition}
          facts={[
            countLabel(ambition.goal_count, 'goal'),
            doneTasksLabel(ambition.done_tasks, ambition.total_tasks),
            ambition.target_on === null ? null : `Target ${questDateLabel(ambition.target_on)}`,
          ]}
          menu={
            <>
              <DropdownMenuItem onSelect={() => setEditing(true)}>
                <Pencil className="size-4 text-muted" aria-hidden />
                Edit ambition
              </DropdownMenuItem>
              {completion.menuItems}
            </>
          }
          why={ambition.description}
          onChanged={onChanged}
        />
        {completion.error !== null && (
          <p role="alert" className="text-sm text-bad">
            {completion.error}
          </p>
        )}

        <QuestDetailBody version={data}>
          <QuestPanel
            id="ambition-goals"
            title="Goals"
            icon={<LevelIcon kind="goal" />}
            action={
              <Button type="button" variant="outline" size="sm" onClick={() => setAddingGoal(true)}>
                <Plus className="size-3.5" aria-hidden />
                New goal
              </Button>
            }
          >
            {goals.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line px-4 py-4 text-sm text-muted">
                No goals yet. An ambition can stay a direction, or you can add goals that move it
                forward.
              </p>
            ) : (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {goals.map((goal, index) => (
                  <li
                    key={goal.id}
                    className="group/row relative min-w-0 rounded-2xl data-[drop-target]:ring-2 data-[drop-target]:ring-accent"
                    {...(goals.length > 1 ? drag.target(index) : {})}
                  >
                    <GoalCard
                      goal={goal}
                      onAddMilestone={() => setAddingMilestoneTo(goal.id)}
                      onAddTask={() => setAddingTaskTo({ id: goal.id, title: goal.title })}
                      surface="inset"
                      showPath={false}
                      actions={
                        goals.length > 1 && (
                          <div className="flex items-center">
                            <DragHandle label={`Drag ${goal.title}`} {...drag.handle(index)} />
                            <RowMenu label={`More for ${goal.title}`} className={HOVER_CONTROLS}>
                              <DropdownMenuItem
                                disabled={index === 0}
                                onSelect={() => void commitGoals(reorder(goals, index, -1))}
                              >
                                <ArrowUp className="size-4 text-muted" aria-hidden />
                                Move up
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={index === goals.length - 1}
                                onSelect={() => void commitGoals(reorder(goals, index, 1))}
                              >
                                <ArrowDown className="size-4 text-muted" aria-hidden />
                                Move down
                              </DropdownMenuItem>
                            </RowMenu>
                          </div>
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
            hint="Work that serves the ambition without a goal of its own."
          >
            <TaskList
              tasks={tasks}
              home={{ kind: 'ambition', id: ambition.id }}
              onChanged={onChanged}
            />
          </QuestPanel>
        </QuestDetailBody>
      </QuestPage>
      {completion.dialog}
      <QuestFormDialog
        open={editing}
        onOpenChange={setEditing}
        kind="ambition"
        item={ambition}
        onSaved={onChanged}
      />
      {addingMilestoneTo !== null && (
        <QuestFormDialog
          open
          onOpenChange={(open) => !open && setAddingMilestoneTo(null)}
          kind="milestone"
          parent={{ kind: 'goal', id: addingMilestoneTo }}
          onSaved={onChanged}
        />
      )}
      <NewTaskDialog
        parent={addingTaskTo === null ? null : { kind: 'goal', ...addingTaskTo }}
        onOpenChange={(open) => !open && setAddingTaskTo(null)}
        onAdded={onChanged}
      />
      <GoalWizard
        open={addingGoal}
        onOpenChange={setAddingGoal}
        ambitionId={ambition.id}
        onSaved={onChanged}
      />
    </TaskDrawerProvider>
  )
}
