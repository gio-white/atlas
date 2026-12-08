import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

import { PageLoading, PageUnavailable } from '@/components/PageState'
import { CompletionControl } from '@/components/quests/CompletionControl'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { QuestHero, QuestPage, QuestPanel } from '@/components/quests/QuestHero'
import { QuestsFrame } from '@/components/quests/QuestsFrame'
import { QuestTree } from '@/components/quests/QuestTree'
import { LevelIcon } from '@/components/quests/QuestVisuals'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { useQuestView } from '@/components/quests/useQuestView'
import { getSideQuestTree } from '@/lib/api'
import { countLabel, doneTasksLabel, questDateLabel } from '@/lib/quests'

export function SideQuestPage() {
  const id = Number(useParams().id)
  const load = useCallback(() => getSideQuestTree(id), [id])
  const { data, error, reload } = useQuestView(load, "Couldn't load this side quest.")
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
        <QuestsFrame selected={{ kind: 'side_quest', id: quest.id }} version={data}>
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
          >
            <CompletionControl kind="side_quest" item={quest} onChanged={refresh} />
          </QuestHero>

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
        </QuestsFrame>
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
