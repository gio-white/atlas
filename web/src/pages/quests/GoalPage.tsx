import { ArrowDown, ArrowUp, ChevronDown, Diamond, Pencil, Percent, Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { PageLoading, PageUnavailable } from '@/components/PageState'
import { useCompletion } from '@/components/quests/CompletionControl'
import { QuestDetailBody } from '@/components/quests/QuestDetail'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { QuestHero, QuestPage, QuestPanel } from '@/components/quests/QuestHero'
import { QuestTree } from '@/components/quests/QuestTree'
import { LevelIcon, QuestBar, StatusChip } from '@/components/quests/QuestVisuals'
import {
  DragHandle,
  HOVER_CONTROLS,
  RowMenu,
  useDragReorder,
} from '@/components/quests/RowControls'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { savePositions, TaskList } from '@/components/quests/TaskList'
import { TaskWeightsDialog } from '@/components/quests/TaskWeightsDialog'
import { errorMessage, useQuestView } from '@/components/quests/useQuestView'
import { useHeaderTitle } from '@/components/shell/useHeaderTitle'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { type GoalTree, getGoalTree, type MilestoneTree, updateMilestone } from '@/lib/api'
import {
  countLabel,
  doneTasksLabel,
  itemHref,
  type Positioned,
  progressLabel,
  questDateLabel,
  reorder,
} from '@/lib/quests'
import { cn } from '@/lib/utils'

export function GoalPage() {
  const id = Number(useParams().id)
  const load = useCallback(() => getGoalTree(id), [id])
  const { data, error, reload } = useQuestView(load, "Couldn't load this goal.", `goal:${id}`)
  const [editing, setEditing] = useState(false)
  const [addingMilestone, setAddingMilestone] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const [moveError, setMoveError] = useState<string | null>(null)
  const refresh = useCallback(() => void reload(), [reload])
  const { hash } = useLocation()

  useEffect(() => {
    void reload()
  }, [reload])

  // Completed milestones start folded; open ones start expanded.
  const completedIds = data?.milestones
    .filter((tree) => tree.milestone.status === 'completed')
    .map((tree) => tree.milestone.id)
    .join(',')
  useEffect(() => {
    setCollapsed(new Set((completedIds ?? '').split(',').filter(Boolean).map(Number)))
  }, [completedIds])

  // A linked item may sit in a folded milestone: open them all.
  useEffect(() => {
    if (hash !== '') setCollapsed(new Set())
  }, [hash])

  async function commitMilestones(updates: Positioned[]) {
    setMoveError(null)
    try {
      await savePositions(updates, (milestoneId, position) =>
        updateMilestone(milestoneId, { position }),
      )
    } catch (caught) {
      setMoveError(errorMessage(caught, "Couldn't reorder the milestones."))
    } finally {
      refresh()
    }
  }
  const milestoneRows = (data?.milestones ?? []).map((tree) => tree.milestone)
  const drag = useDragReorder(milestoneRows, commitMilestones)

  // The header leads back up: "Quests › Become a better software engineer ›".
  const above = data?.goal.path.at(-1)
  useHeaderTitle(
    above === undefined
      ? null
      : {
          title: above.title,
          parent: { label: 'Quests', to: '/quests' },
          to: itemHref(above) ?? '/quests',
        },
  )

  if (error !== null && data === null) {
    return <PageUnavailable title="Goal" message={error} />
  }
  if (data === null || data.goal.id !== id) return <PageLoading />

  const { goal, milestones, tasks } = data

  function toggle(milestoneId: number) {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(milestoneId)) next.delete(milestoneId)
      else next.add(milestoneId)
      return next
    })
  }

  return (
    <TaskDrawerProvider onChanged={refresh}>
      <QuestPage>
        <GoalHead data={data} onEdit={() => setEditing(true)} onChanged={refresh} />

        <QuestDetailBody version={data}>
          <QuestPanel id="quest-map" title="Milestones" icon={<LevelIcon kind="milestone" />}>
            <ol className="relative flex flex-col gap-4 pl-9 sm:pl-10" aria-label="Milestones">
              <span
                aria-hidden
                className="absolute top-3 bottom-3 left-[15px] w-px border-l-2 border-dashed border-level-milestone/40"
              />
              {milestones.map((tree, index) => (
                <MilestoneNode
                  key={tree.milestone.id}
                  tree={tree}
                  expanded={!collapsed.has(tree.milestone.id)}
                  onToggle={() => toggle(tree.milestone.id)}
                  onChanged={refresh}
                  drag={
                    milestones.length > 1
                      ? { handle: drag.handle(index), target: drag.target(index) }
                      : undefined
                  }
                  onMove={
                    milestones.length > 1
                      ? (dir) => void commitMilestones(reorder(milestoneRows, index, dir))
                      : undefined
                  }
                  canMoveUp={index > 0}
                  canMoveDown={index < milestones.length - 1}
                />
              ))}
              <li className="relative">
                <span
                  aria-hidden
                  className="squircle absolute top-1 -left-9 inline-flex size-8 items-center justify-center border-2 border-dashed border-line text-muted sm:-left-10"
                >
                  <Plus className="size-3.5" />
                </span>
                <button
                  type="button"
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm text-muted hover:bg-[var(--glass-fill-hover)] hover:text-ink"
                  onClick={() => setAddingMilestone(true)}
                >
                  <Diamond className="size-3.5 text-level-milestone" aria-hidden />
                  {milestones.length === 0 ? 'Add the first milestone' : 'Add a milestone'}
                </button>
              </li>
            </ol>
            {moveError !== null && (
              <p role="alert" className="text-sm text-bad">
                {moveError}
              </p>
            )}
          </QuestPanel>

          <QuestPanel
            id="goal-tasks"
            title="Tasks directly on this goal"
            icon={<LevelIcon kind="task" />}
            hint="Work that moves the goal without a milestone."
          >
            <TaskList tasks={tasks} home={{ kind: 'goal', id: goal.id }} onChanged={refresh} />
          </QuestPanel>
        </QuestDetailBody>
      </QuestPage>
      <QuestFormDialog
        open={editing}
        onOpenChange={setEditing}
        kind="goal"
        item={goal}
        onSaved={refresh}
      />
      <QuestFormDialog
        open={addingMilestone}
        onOpenChange={setAddingMilestone}
        kind="milestone"
        parent={{ kind: 'goal', id: goal.id }}
        onSaved={refresh}
      />
    </TaskDrawerProvider>
  )
}

function GoalHead({
  data,
  onEdit,
  onChanged,
}: {
  data: GoalTree
  onEdit: () => void
  onChanged: () => void
}) {
  const { goal } = data
  const completion = useCompletion('goal', goal, onChanged)
  return (
    <>
      <QuestHero
        kind="goal"
        item={goal}
        facts={[
          goal.due_on === null ? null : `Due ${questDateLabel(goal.due_on)}`,
          countLabel(goal.milestone_count, 'milestone'),
          doneTasksLabel(goal.done_tasks, goal.total_tasks),
        ]}
        menu={
          <>
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil className="size-4 text-muted" aria-hidden />
              Edit goal
            </DropdownMenuItem>
            {completion.menuItems}
          </>
        }
        why={goal.description}
        doneMeans={goal.success_description}
        pace={goal.pace}
        onChanged={onChanged}
      />
      {completion.error !== null && (
        <p role="alert" className="text-sm text-bad">
          {completion.error}
        </p>
      )}
      {completion.dialog}
    </>
  )
}

type RowDrag = {
  handle: ReturnType<ReturnType<typeof useDragReorder>['handle']>
  target: ReturnType<ReturnType<typeof useDragReorder>['target']>
}

function MilestoneNode({
  tree,
  expanded,
  onToggle,
  onChanged,
  drag,
  onMove,
  canMoveUp,
  canMoveDown,
}: {
  tree: MilestoneTree
  expanded: boolean
  onToggle: () => void
  onChanged: () => void
  drag?: RowDrag
  onMove?: (direction: -1 | 1) => void
  canMoveUp: boolean
  canMoveDown: boolean
}) {
  const { milestone, chapters, tasks } = tree
  const [editing, setEditing] = useState(false)
  const [weighting, setWeighting] = useState(false)
  const completion = useCompletion('milestone', milestone, onChanged)
  const completed = milestone.status === 'completed'
  const allTasks = [...chapters.flatMap((group) => group.tasks), ...tasks].filter(
    (task) => task.archived_at === null,
  )
  const bodyId = `milestone-${milestone.id}-body`
  return (
    <li
      id={`milestone-${milestone.id}`}
      className="relative scroll-mt-24 data-[drop-target]:before:absolute data-[drop-target]:before:inset-x-0 data-[drop-target]:before:-top-2 data-[drop-target]:before:h-0.5 data-[drop-target]:before:rounded-full data-[drop-target]:before:bg-accent"
      data-testid="milestone"
      {...drag?.target}
    >
      <span
        aria-hidden
        className={cn(
          'absolute top-3 -left-9 inline-flex size-8 items-center justify-center sm:-left-10',
          completed ? 'text-done' : 'text-level-milestone',
        )}
      >
        <Diamond className="absolute size-7 fill-surface stroke-none" aria-hidden />
        <Diamond
          className={cn('relative size-7', completed ? 'fill-done/25' : 'fill-level-milestone/15')}
          strokeWidth={2}
        />
      </span>
      <Glass variant="panel" radius={32} className="relative overflow-hidden rounded-card">
        <div className="group/row flex items-start gap-1 p-3">
          {drag !== undefined && (
            <span className="mt-2">
              <DragHandle label={`Drag ${milestone.title}`} {...drag.handle} />
            </span>
          )}
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={bodyId}
            className="flex min-h-10 min-w-0 flex-1 items-start gap-2 rounded-lg text-left"
            onClick={onToggle}
          >
            <ChevronDown
              className={cn(
                'mt-1 size-4 shrink-0 text-muted motion-safe:transition-transform',
                !expanded && '-rotate-90',
              )}
              aria-hidden
            />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold tracking-tight text-ink">{milestone.title}</span>
              <span className="mt-0.5 block text-xs text-muted">
                {[
                  milestone.total_tasks === 0
                    ? 'No tasks yet'
                    : doneTasksLabel(milestone.done_tasks, milestone.total_tasks),
                  milestone.due_on === null ? null : `Due ${questDateLabel(milestone.due_on)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-1">
            {milestone.status !== 'active' && (
              <StatusChip
                status={milestone.status}
                openItems={milestone.completed_with_open_items}
              />
            )}
            <RowMenu label={`More for ${milestone.title}`} className={HOVER_CONTROLS}>
              <DropdownMenuItem onSelect={() => setEditing(true)}>
                <Pencil className="size-4 text-muted" aria-hidden />
                Edit milestone
              </DropdownMenuItem>
              {allTasks.length > 1 && (
                <DropdownMenuItem onSelect={() => setWeighting(true)}>
                  <Percent className="size-4 text-muted" aria-hidden />
                  How each task counts…
                </DropdownMenuItem>
              )}
              {onMove !== undefined && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={!canMoveUp} onSelect={() => onMove(-1)}>
                    <ArrowUp className="size-4 text-muted" aria-hidden />
                    Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!canMoveDown} onSelect={() => onMove(1)}>
                    <ArrowDown className="size-4 text-muted" aria-hidden />
                    Move down
                  </DropdownMenuItem>
                </>
              )}
              {completion.menuItems !== null && (
                <>
                  <DropdownMenuSeparator />
                  {completion.menuItems}
                </>
              )}
            </RowMenu>
          </div>
        </div>
        {milestone.progress !== null && (
          <div className="flex items-center gap-2 px-3 pb-3">
            <QuestBar
              kind="milestone"
              value={milestone.progress}
              completed={completed}
              className="flex-1"
            />
            <span className="w-10 text-right text-xs tabular-nums text-muted">
              {progressLabel(milestone.progress)}
            </span>
          </div>
        )}
        {completion.error !== null && (
          <p role="alert" className="px-3 pb-2 text-sm text-bad">
            {completion.error}
          </p>
        )}
        {expanded && (
          <div id={bodyId} className="flex flex-col gap-3 border-t border-line/70 p-2 sm:p-3">
            <QuestTree
              parent={{ kind: 'milestone', id: milestone.id, title: milestone.title }}
              chapters={chapters}
              tasks={tasks}
              onChanged={onChanged}
            />
          </div>
        )}
      </Glass>
      {completion.dialog}
      <QuestFormDialog
        open={editing}
        onOpenChange={setEditing}
        kind="milestone"
        item={milestone}
        onSaved={onChanged}
      />
      <TaskWeightsDialog
        open={weighting}
        onOpenChange={setWeighting}
        parent={{ kind: 'milestone', id: milestone.id, title: milestone.title }}
        tasks={allTasks}
        onSaved={onChanged}
      />
    </li>
  )
}
