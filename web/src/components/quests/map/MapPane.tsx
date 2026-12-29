import { ArrowDown, ArrowUp, CircleCheck, Pencil, Percent, Plus, X } from 'lucide-react'
import { type FormEvent, type ReactNode, useState } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  type Ambition,
  type AmbitionTree,
  createMilestone,
  type GoalTree,
  type MilestoneTree,
  type QuestGoal,
  type QuestMap,
  type QuestMilestone,
  type QuestTask,
  updateMilestone,
  updateQuestGoal,
} from '@/lib/api'
import { lineage, type MapNode } from '@/lib/questMap'
import {
  countLabel,
  KIND_LABELS,
  paceLabel,
  questDateLabel,
  quietLabel,
  reorder,
  timeLeftLabel,
} from '@/lib/quests'
import { utcToLocal } from '@/lib/timeBlocks'

import { useCompletion } from '../CompletionControl'
import { QuestFormDialog } from '../QuestFormDialog'
import { QuestTree } from '../QuestTree'
import { LevelTag, QuestRing, StatusChip } from '../QuestVisuals'
import { DragHandle, HOVER_CONTROLS, RowMenu, useDragReorder } from '../RowControls'
import { StartTask } from '../StartTask'
import { sessionsSection, useOpenTask } from '../TaskDrawer'
import { TaskEditor } from '../TaskEditor'
import { savePositions, TaskCheck, TaskList } from '../TaskList'
import { TaskWeightsDialog } from '../TaskWeightsDialog'
import { errorMessage } from '../useQuestView'
import { NodeRing, PACE_TONES } from './MapParts'

type PaneProps = {
  map: QuestMap
  onSelect: (node: MapNode) => void
  onChanged: () => void
  onNewGoal: (ambitionId: number | null) => void
}

/**
 * The details of the item chosen on the map or in the table, with everything you can do to it:
 * tick, edit, add, reorder, move, archive, complete. Nothing on the map moves when it opens.
 */
export function MapPane({
  node,
  onClose,
  ...props
}: PaneProps & { node: MapNode; onClose: (() => void) | null }) {
  const close = onClose !== null && (
    <button
      type="button"
      aria-label="Close details"
      className="rounded-full inline-flex size-9 shrink-0 items-center justify-center text-muted hover:bg-raised hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      onClick={onClose}
    >
      <X className="size-4" aria-hidden />
    </button>
  )
  // The key gives every item its own open dialogs, drafts, and errors.
  if (node.kind === 'own') return <OwnPane key={node.key} node={node} close={close} {...props} />
  if (node.kind === 'task') return <TaskPane key={node.key} node={node} close={close} {...props} />
  return <ContainerPane key={node.key} node={node} close={close} {...props} />
}

type PartProps = PaneProps & { node: MapNode; close: ReactNode }

/** The items above this one, each a way back up. */
function Trail({ node, onSelect }: { node: MapNode; onSelect: (node: MapNode) => void }) {
  const above = lineage(node).slice(1).reverse()
  if (above.length === 0) return null
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
      {above.map((item, index) => (
        <span key={item.key} className="inline-flex min-w-0 items-center gap-1.5">
          {index > 0 && <span aria-hidden>›</span>}
          <button
            type="button"
            className="min-w-0 truncate rounded underline-offset-2 hover:text-ink hover:underline"
            onClick={() => onSelect(item)}
          >
            {item.title}
          </button>
        </span>
      ))}
    </p>
  )
}

const percent = (value: number) => Math.round(value * 100)

/** What finishing this item adds to each item above it, as short bars that share one scale. */
function WhatItAdds({ node }: { node: MapNode }) {
  const adds = node.above.filter((entry) => entry.adds > 0)
  if (adds.length === 0) return null
  return (
    <section aria-label="What finishing this adds" className="rounded-2xl bg-accent/10 px-4 py-3">
      <h4 className="text-xs font-medium text-accent">What finishing this adds</h4>
      <ul className="mt-1 flex flex-col gap-1.5">
        {adds.map(({ item, adds: added }) => (
          <li key={`${item.kind}-${item.id}`} className="text-sm text-ink">
            <span className="font-medium tabular-nums">
              {percent(added) === 0 ? 'Under 1%' : `+${percent(added)}%`}
            </span>{' '}
            to the {KIND_LABELS[item.kind].toLowerCase()}
            <span
              aria-hidden
              className="mt-0.5 block h-1 rounded-full bg-accent"
              style={{ width: `${Math.max(2, percent(added))}%` }}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Say({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="text-xs font-medium text-muted">{title}</h4>
      <p className="mt-0.5 text-sm break-words whitespace-pre-line text-ink">{children}</p>
    </div>
  )
}

function TaskPane({ node, close, map, onChanged, onSelect }: PartProps) {
  const chapter = node.kind === 'task' ? node.chapter : null
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <LevelTag kind="task" />
        {close}
      </div>
      <div className="flex flex-col gap-1">
        <Trail node={node} onSelect={onSelect} />
        <h3 className="font-display text-xl leading-snug font-semibold break-words text-ink">
          {node.title}
        </h3>
        {chapter !== null && <p className="text-xs text-muted">Chapter: {chapter.title}</p>}
      </div>
      <TaskEditor
        taskId={node.id}
        version={map}
        onChanged={onChanged}
        extraSection={sessionsSection}
      >
        {node.kind === 'task' && node.item !== null && (
          <StartTask task={node.item} onChanged={onChanged} />
        )}
        <WhatItAdds node={node} />
      </TaskEditor>
    </>
  )
}

/** The stored tree of an item, as the API sent it, for the lists that edit it. */
function treeOf(map: QuestMap, node: MapNode) {
  const goals = [...map.ambitions.flatMap((tree) => tree.goals), ...map.independent_goals]
  return {
    ambition: map.ambitions.find((tree) => node.key === `ambition-${tree.ambition.id}`),
    goal: goals.find((tree) => node.key === `goal-${tree.goal.id}`),
    milestone: goals
      .flatMap((tree) => tree.milestones)
      .find((tree) => node.key === `milestone-${tree.milestone.id}`),
  }
}

function ContainerPane({ node, ...props }: PartProps) {
  const { ambition, goal, milestone } = treeOf(props.map, node)
  if (ambition !== undefined) {
    return (
      <Container
        kind="ambition"
        item={ambition.ambition}
        node={node}
        facts={[
          fact('Goals', String(ambition.ambition.goal_count)),
          tasksFact(ambition.ambition),
          ambition.ambition.target_on === null
            ? null
            : fact('Target', questDateLabel(ambition.ambition.target_on)),
        ]}
        {...props}
      >
        <AmbitionChildren tree={ambition} node={node} {...props} />
      </Container>
    )
  }
  if (goal !== undefined) {
    const activity = node.kind === 'goal' ? node.activity : null
    return (
      <Container
        kind="goal"
        item={goal.goal}
        node={node}
        facts={[
          tasksFact(goal.goal),
          ...dateFacts(goal.goal),
          activity === null
            ? null
            : fact(
                'Last worked on',
                activity.last_worked_on === null ? 'Not started' : quietLabel(activity.quiet_days),
              ),
        ]}
        doneMeans={goal.goal.success_description}
        siblings={siblingsOf(props.map, goal.goal)}
        {...props}
      >
        <GoalChildren tree={goal} node={node} {...props} />
      </Container>
    )
  }
  if (milestone !== undefined) {
    const siblings = treeOf(props.map, node.parent ?? node).goal?.milestones ?? []
    return (
      <Container
        kind="milestone"
        item={milestone.milestone}
        node={node}
        facts={[
          tasksFact(milestone.milestone),
          ...dateFacts(milestone.milestone),
          milestone.milestone.completed_at === null
            ? null
            : fact('Reached', questDateLabel(utcToLocal(milestone.milestone.completed_at).date)),
        ]}
        tasks={liveTasks(milestone)}
        siblings={siblings.map((tree) => tree.milestone)}
        {...props}
      >
        <QuestTree
          parent={{
            kind: 'milestone',
            id: milestone.milestone.id,
            title: milestone.milestone.title,
          }}
          chapters={milestone.chapters}
          tasks={milestone.tasks}
          onChanged={props.onChanged}
        />
      </Container>
    )
  }
  return null
}

const liveTasks = (tree: MilestoneTree) => [
  ...tree.chapters.flatMap((group) => group.tasks),
  ...tree.tasks,
]

/** The goals `goal` is ordered among: its ambition's, or the ones on their own. */
function siblingsOf(map: QuestMap, goal: QuestGoal): QuestGoal[] {
  const tree = map.ambitions.find((item) => item.ambition.id === goal.ambition_id)
  return (tree?.goals ?? map.independent_goals).map((item) => item.goal)
}

type Fact = { label: string; value: ReactNode }
const fact = (label: string, value: ReactNode): Fact => ({ label, value })

function tasksFact(item: { done_tasks: number; total_tasks: number }): Fact | null {
  return item.total_tasks === 0
    ? null
    : fact('Tasks done', `${item.done_tasks} of ${item.total_tasks}`)
}

function dateFacts(item: QuestGoal | QuestMilestone): (Fact | null)[] {
  return [
    item.due_on === null ? null : fact('Due', questDateLabel(item.due_on)),
    item.pace === null
      ? null
      : fact(
          'Pace',
          <>
            <span className={PACE_TONES[item.pace.state]}>{paceLabel(item.pace)}</span>
            {item.pace.state !== 'overdue' && (
              <span className="block text-xs font-normal text-muted">
                {timeLeftLabel(item.pace.days_left)}
              </span>
            )}
          </>,
        ),
  ]
}

/** What the pane of an ambition, goal, or milestone has in common; its children come below. */
function Container({
  kind,
  item,
  node,
  close,
  facts,
  doneMeans = null,
  tasks = [],
  siblings = [],
  onSelect,
  onChanged,
  children,
}: PartProps & {
  kind: 'ambition' | 'goal' | 'milestone'
  item: Ambition | QuestGoal | QuestMilestone
  facts: (Fact | null)[]
  doneMeans?: string | null
  /** A milestone's tasks, for "How each task counts". */
  tasks?: QuestTask[]
  /** The items it is ordered among, itself included. */
  siblings?: (QuestGoal | QuestMilestone)[]
  children: ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const [weighing, setWeighing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const completion = useCompletion(kind, item, onChanged)
  const level = KIND_LABELS[kind].toLowerCase()
  const shown = facts.filter((entry) => entry !== null)
  const index = siblings.findIndex((sibling) => sibling.id === item.id)
  const next = item.status === 'completed' ? null : item.next_action

  async function move(direction: -1 | 1) {
    setError(null)
    try {
      await savePositions(reorder(siblings, index, direction), (id, position) =>
        kind === 'goal' ? updateQuestGoal(id, { position }) : updateMilestone(id, { position }),
      )
    } catch (caught) {
      setError(errorMessage(caught, `Couldn't move the ${level}.`))
    } finally {
      onChanged()
    }
  }

  return (
    <>
      <div className="flex items-center gap-1">
        <LevelTag kind={kind} />
        <span className="flex-1" />
        <RowMenu label={`More for ${item.title}`}>
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil className="size-4 text-muted" aria-hidden />
            Edit {level}
          </DropdownMenuItem>
          {tasks.length > 1 && (
            <DropdownMenuItem onSelect={() => setWeighing(true)}>
              <Percent className="size-4 text-muted" aria-hidden />
              How each task counts…
            </DropdownMenuItem>
          )}
          {siblings.length > 1 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={index <= 0} onSelect={() => void move(-1)}>
                <ArrowUp className="size-4 text-muted" aria-hidden />
                Move up
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={index === siblings.length - 1}
                onSelect={() => void move(1)}
              >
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
        {close}
      </div>

      <div className="flex flex-col gap-3">
        <Trail node={node} onSelect={onSelect} />
        <div className="flex items-center gap-4">
          <QuestRing
            kind={kind}
            value={item.progress}
            completed={item.status === 'completed'}
            openItems={item.completed_with_open_items}
            size={64}
          />
          <h3 className="min-w-0 flex-1 font-display text-xl leading-snug font-semibold break-words text-ink">
            {item.title}
          </h3>
        </div>
        {item.status !== 'active' && (
          <div className="flex">
            <StatusChip
              status={item.status}
              openItems={item.completed_with_open_items}
              openCount={item.open_children.length}
            />
          </div>
        )}
      </div>

      {(error ?? completion.error) !== null && (
        <p role="alert" className="text-sm text-bad">
          {error ?? completion.error}
        </p>
      )}

      {item.eligible && item.status === 'active' && (
        <Button
          type="button"
          size="lg"
          disabled={completion.busy}
          onClick={() => completion.complete(false)}
        >
          <CircleCheck className="size-4" aria-hidden />
          {kind === 'milestone' ? 'Mark milestone reached' : `Complete ${level}`}
        </Button>
      )}

      {next !== null && <NextStep task={next} onChanged={onChanged} />}

      {shown.length > 0 && (
        <dl className="grid grid-cols-2 gap-2">
          {shown.map(({ label, value }) => (
            <div
              key={label}
              className="rounded-2xl bg-[var(--glass-inset)] px-3 py-2 last:odd:col-span-2"
            >
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="text-sm font-medium text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <WhatItAdds node={node} />
      {item.description !== null && (
        <Say title={kind === 'milestone' ? 'Notes' : 'Why it matters'}>{item.description}</Say>
      )}
      {doneMeans !== null && <Say title="Done means">{doneMeans}</Say>}

      {children}

      {completion.dialog}
      <QuestFormDialog
        open={editing}
        onOpenChange={setEditing}
        kind={kind}
        item={item}
        onSaved={onChanged}
      />
      {kind === 'milestone' && (
        <TaskWeightsDialog
          open={weighing}
          onOpenChange={setWeighing}
          parent={{ kind: 'milestone', id: item.id, title: item.title }}
          tasks={tasks}
          onSaved={onChanged}
        />
      )}
    </>
  )
}

function NextStep({ task, onChanged }: { task: QuestTask; onChanged: () => void }) {
  const openTask = useOpenTask()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-[var(--glass-inset)] p-1.5">
      <div className="flex items-center gap-1">
        <TaskCheck task={task} onChanged={onChanged} onError={setError} />
        <button
          type="button"
          className="min-w-0 flex-1 py-1 text-left"
          onClick={() => openTask(task.id)}
        >
          <span className="block text-xs font-medium text-accent">Next step</span>
          <span className="block text-sm break-words text-ink">{task.title}</span>
        </button>
      </div>
      <StartTask task={task} onChanged={onChanged} />
      {error !== null && (
        <p role="alert" className="px-3 text-sm text-bad">
          {error}
        </p>
      )}
    </div>
  )
}

function Heading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-2">
      <h4 className="text-base font-semibold text-ink">{children}</h4>
      {action}
    </div>
  )
}

function NewGoalButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick}>
      <Plus className="size-3.5" aria-hidden />
      New goal
    </Button>
  )
}

/** Goals or milestones in order: open one, drag it, or move it from its menu. */
function ChildList({
  label,
  nodes,
  save,
  onSelect,
  onChanged,
}: {
  label: string
  nodes: MapNode[]
  save: (id: number, position: number) => Promise<unknown>
  onSelect: (node: MapNode) => void
  onChanged: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const rows = nodes.map((node) => ({
    id: node.id,
    position: node.item !== null ? node.item.position : 0,
  }))
  async function commit(updates: typeof rows) {
    setError(null)
    try {
      await savePositions(updates, save)
    } catch (caught) {
      setError(errorMessage(caught, "Couldn't change the order."))
    } finally {
      onChanged()
    }
  }
  const drag = useDragReorder(rows, commit)
  const many = nodes.length > 1
  return (
    <>
      <ul aria-label={label} className="flex flex-col">
        {nodes.map((node, index) => (
          <li
            key={node.key}
            {...(many ? drag.target(index) : {})}
            className="group/row relative flex min-h-11 items-center gap-1 rounded-xl motion-safe:transition-colors hover:bg-raised/60 data-[drop-target]:ring-2 data-[drop-target]:ring-accent/60"
          >
            {many && <DragHandle label={`Drag ${node.title}`} {...drag.handle(index)} />}
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-1 text-left text-sm text-ink"
              onClick={() => onSelect(node)}
            >
              <span className="map-mini" data-kind={node.kind} data-state={node.state}>
                <NodeRing value={node.progress} stroke={16} />
              </span>
              <span className="min-w-0 flex-1 break-words">{node.title}</span>
              <span className="text-xs text-muted tabular-nums">
                {node.progress === null ? 'No tasks yet' : `${percent(node.progress)}%`}
              </span>
            </button>
            {many && (
              <RowMenu label={`More for ${node.title}`} className={HOVER_CONTROLS}>
                <DropdownMenuItem
                  disabled={index === 0}
                  onSelect={() => void commit(reorder(rows, index, -1))}
                >
                  <ArrowUp className="size-4 text-muted" aria-hidden />
                  Move up
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={index === nodes.length - 1}
                  onSelect={() => void commit(reorder(rows, index, 1))}
                >
                  <ArrowDown className="size-4 text-muted" aria-hidden />
                  Move down
                </DropdownMenuItem>
              </RowMenu>
            )}
          </li>
        ))}
      </ul>
      {error !== null && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
    </>
  )
}

const saveGoal = (id: number, position: number) => updateQuestGoal(id, { position })
const saveMilestone = (id: number, position: number) => updateMilestone(id, { position })

function AmbitionChildren({
  tree,
  node,
  onSelect,
  onChanged,
  onNewGoal,
}: Omit<PartProps, 'close'> & { tree: AmbitionTree }) {
  const goals = node.children.filter((child) => child.kind === 'goal')
  return (
    <>
      <section className="flex flex-col gap-1">
        <Heading action={<NewGoalButton onClick={() => onNewGoal(tree.ambition.id)} />}>
          Goals
        </Heading>
        {goals.length === 0 && (
          <p className="text-sm text-muted">
            No goals yet. What concrete outcome would move this forward?
          </p>
        )}
        <ChildList
          label="Goals"
          nodes={goals}
          save={saveGoal}
          onSelect={onSelect}
          onChanged={onChanged}
        />
      </section>
      <section className="flex flex-col gap-1">
        <Heading>Loose tasks</Heading>
        <TaskList
          tasks={tree.tasks}
          home={{ kind: 'ambition', id: tree.ambition.id }}
          onChanged={onChanged}
          compact
        />
      </section>
    </>
  )
}

function GoalChildren({
  tree,
  node,
  onSelect,
  onChanged,
}: Omit<PartProps, 'close'> & { tree: GoalTree }) {
  return (
    <>
      <section className="flex flex-col gap-1">
        <Heading>Milestones</Heading>
        <ChildList
          label="Milestones"
          nodes={node.children.filter((child) => child.kind === 'milestone')}
          save={saveMilestone}
          onSelect={onSelect}
          onChanged={onChanged}
        />
        <AddMilestone goalId={tree.goal.id} onAdded={onChanged} />
      </section>
      <section className="flex flex-col gap-1">
        <Heading>Loose tasks</Heading>
        <TaskList
          tasks={tree.tasks}
          home={{ kind: 'goal', id: tree.goal.id }}
          onChanged={onChanged}
          compact
        />
      </section>
    </>
  )
}

function AddMilestone({ goalId, onAdded }: { goalId: number; onAdded: () => void }) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add(event: FormEvent) {
    event.preventDefault()
    const text = title.trim()
    if (text === '') return
    setBusy(true)
    setError(null)
    try {
      await createMilestone({ title: text, goal_id: goalId })
      setTitle('')
      onAdded()
    } catch (caught) {
      setError(errorMessage(caught, "Couldn't add the milestone."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="mt-1 flex flex-col gap-1" onSubmit={add}>
      <div className="flex items-center gap-2">
        <Input
          aria-label="New milestone title"
          placeholder="Add a milestone"
          value={title}
          readOnly={busy}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Button
          type="submit"
          variant="outline"
          size="icon"
          aria-label="Add milestone"
          disabled={busy || title.trim() === ''}
          className="shrink-0"
        >
          <Plus className="size-4" aria-hidden />
        </Button>
      </div>
      {error !== null && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
    </form>
  )
}

function OwnPane({ node, close, onSelect, onChanged, onNewGoal }: PartProps) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-xl font-semibold text-ink">{node.title}</h3>
          <p className="text-sm text-muted">
            {countLabel(node.children.length, 'goal')} that belong to no ambition. Edit a goal to
            put it under one.
          </p>
        </div>
        {close}
      </div>
      <section className="flex flex-col gap-1">
        <Heading action={<NewGoalButton onClick={() => onNewGoal(null)} />}>Goals</Heading>
        <ChildList
          label="Goals"
          nodes={node.children}
          save={saveGoal}
          onSelect={onSelect}
          onChanged={onChanged}
        />
      </section>
    </>
  )
}
