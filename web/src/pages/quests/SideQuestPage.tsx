import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

import { PageLoading, PageUnavailable } from '@/components/PageState'
import { CompletionControl } from '@/components/quests/CompletionControl'
import { QuestDetailBody, useDetailView, ViewSwitch } from '@/components/quests/QuestDetail'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { QuestHero, QuestPage, QuestPanel } from '@/components/quests/QuestHero'
import { QuestTree } from '@/components/quests/QuestTree'
import { LevelIcon } from '@/components/quests/QuestVisuals'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { useQuestView } from '@/components/quests/useQuestView'
import { getSideQuestTree } from '@/lib/api'
import { countLabel, doneTasksLabel, questDateLabel } from '@/lib/quests'

export function SideQuestPage() {
  const id = Number(useParams().id)
  const load = useCallback(() => getSideQuestTree(id), [id])
  const { data, error, reload } = useQuestView(
    load,
    "Couldn't load this side quest.",
    `side-quest:${id}`,
  )
  const [view, setView] = useDetailView()
  const [editing, setEditing] = useState(false)
  const refresh = useCallback(() => void reload(), [reload])

  useEffect(() => {
    void reload()
  }, [reload])

  if (error !== null && data === null) {
    return <PageUnavailable title="Side quest" message={error} />
  }
  if (data === null || data.side_quest.id !== id) return <PageLoading />

  const { side_quest: quest, chapters, tasks } = data
  const done = doneTasksLabel(quest.done_tasks, quest.total_tasks)

  return (
    <TaskDrawerProvider onChanged={refresh}>
      <QuestPage>
        <QuestHero
          kind="side_quest"
          root={{ label: 'Side quests', to: '/quests/side-quests' }}
          item={quest}
          facts={[
            quest.due_on === null ? null : `Due ${questDateLabel(quest.due_on)}`,
            quest.chapter_count > 0 ? countLabel(quest.chapter_count, 'chapter') : null,
            done,
          ]}
          onEdit={() => setEditing(true)}
          switcher={<ViewSwitch view={view} onChange={setView} />}
        >
          <CompletionControl kind="side_quest" item={quest} onChanged={refresh} />
        </QuestHero>

        <QuestDetailBody
          item={{ kind: 'side_quest', id: quest.id, title: quest.title }}
          version={data}
          view={view}
        >
          <QuestPanel
            id="side-quest-work"
            title="Chapters and tasks"
            icon={<LevelIcon kind="chapter" />}
          >
            <QuestTree
              parent={{ kind: 'side_quest', id: quest.id, title: quest.title }}
              chapters={chapters}
              tasks={tasks}
              onChanged={refresh}
            />
          </QuestPanel>
        </QuestDetailBody>
      </QuestPage>
      <QuestFormDialog
        open={editing}
        onOpenChange={setEditing}
        kind="side_quest"
        item={quest}
        onSaved={refresh}
      />
    </TaskDrawerProvider>
  )
}
