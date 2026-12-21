import { Pencil, Percent } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

import { PageLoading, PageUnavailable } from '@/components/PageState'
import { useCompletion } from '@/components/quests/CompletionControl'
import { QuestDetailBody } from '@/components/quests/QuestDetail'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { QuestHero, QuestPage, QuestPanel } from '@/components/quests/QuestHero'
import { QuestTree } from '@/components/quests/QuestTree'
import { LevelIcon } from '@/components/quests/QuestVisuals'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { TaskWeightsDialog } from '@/components/quests/TaskWeightsDialog'
import { useQuestView } from '@/components/quests/useQuestView'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { getSideQuestTree, type SideQuestTree } from '@/lib/api'
import { doneTasksLabel, questDateLabel } from '@/lib/quests'

export function SideQuestPage() {
  const id = Number(useParams().id)
  const load = useCallback(() => getSideQuestTree(id), [id])
  const { data, error, reload } = useQuestView(
    load,
    "Couldn't load this side quest.",
    `side-quest:${id}`,
  )
  const refresh = useCallback(() => void reload(), [reload])

  useEffect(() => {
    void reload()
  }, [reload])

  if (error !== null && data === null) {
    return <PageUnavailable title="Side quest" message={error} />
  }
  if (data === null || data.side_quest.id !== id) return <PageLoading />

  return <SideQuestBody data={data} onChanged={refresh} />
}

function SideQuestBody({ data, onChanged }: { data: SideQuestTree; onChanged: () => void }) {
  const { side_quest: quest, chapters, tasks } = data
  const [editing, setEditing] = useState(false)
  const [weighting, setWeighting] = useState(false)
  const completion = useCompletion('side_quest', quest, onChanged)
  const allTasks = [...chapters.flatMap((group) => group.tasks), ...tasks].filter(
    (task) => task.archived_at === null,
  )

  return (
    <TaskDrawerProvider onChanged={onChanged}>
      <QuestPage>
        <QuestHero
          kind="side_quest"
          root={{ label: 'Side quests', to: '/quests/side-quests' }}
          item={quest}
          facts={[
            quest.due_on === null ? null : `Due ${questDateLabel(quest.due_on)}`,
            doneTasksLabel(quest.done_tasks, quest.total_tasks),
          ]}
          menu={
            <>
              <DropdownMenuItem onSelect={() => setEditing(true)}>
                <Pencil className="size-4 text-muted" aria-hidden />
                Edit side quest
              </DropdownMenuItem>
              {allTasks.length > 1 && (
                <DropdownMenuItem onSelect={() => setWeighting(true)}>
                  <Percent className="size-4 text-muted" aria-hidden />
                  How each task counts…
                </DropdownMenuItem>
              )}
              {completion.menuItems}
            </>
          }
          why={quest.description}
          pace={quest.pace}
          onChanged={onChanged}
        />
        {completion.error !== null && (
          <p role="alert" className="text-sm text-bad">
            {completion.error}
          </p>
        )}

        <QuestDetailBody version={data}>
          <QuestPanel id="side-quest-work" title="Tasks" icon={<LevelIcon kind="task" />}>
            <QuestTree
              parent={{ kind: 'side_quest', id: quest.id, title: quest.title }}
              chapters={chapters}
              tasks={tasks}
              onChanged={onChanged}
            />
          </QuestPanel>
        </QuestDetailBody>
      </QuestPage>
      {completion.dialog}
      <QuestFormDialog
        open={editing}
        onOpenChange={setEditing}
        kind="side_quest"
        item={quest}
        onSaved={onChanged}
      />
      <TaskWeightsDialog
        open={weighting}
        onOpenChange={setWeighting}
        parent={{ kind: 'side_quest', id: quest.id, title: quest.title }}
        tasks={allTasks}
        onSaved={onChanged}
      />
    </TaskDrawerProvider>
  )
}
