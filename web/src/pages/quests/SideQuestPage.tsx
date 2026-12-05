import { Pencil } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

import { PageLoading, PageUnavailable } from '@/components/PageState'
import { CompletionControl } from '@/components/quests/CompletionControl'
import { SplitLayout } from '@/components/quests/Panel'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { QuestTimePanel } from '@/components/quests/QuestTimePanel'
import { QuestTree } from '@/components/quests/QuestTree'
import { LevelIcon, QuestBreadcrumb, QuestRing, StatusChip } from '@/components/quests/QuestVisuals'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { useQuestView } from '@/components/quests/useQuestView'
import { Button } from '@/components/ui/button'
import { getSideQuestTime, getSideQuestTree } from '@/lib/api'
import { countLabel, doneTasksLabel, questDateLabel } from '@/lib/quests'

export function SideQuestPage() {
  const id = Number(useParams().id)
  const load = useCallback(() => getSideQuestTree(id), [id])
  const { data, error, reload } = useQuestView(load, "Couldn't load this side quest.")
  const [editing, setEditing] = useState(false)
  const [version, setVersion] = useState(0)
  const loadTime = useCallback(() => getSideQuestTime(id), [id])
  const refresh = useCallback(() => {
    void reload()
    setVersion((value) => value + 1)
  }, [reload])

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
      <div className="flex flex-col gap-6">
        <QuestBreadcrumb
          root={{ label: 'Side quests', to: '/quests/side-quests' }}
          path={[]}
          current={quest.title}
        />
        <header className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] sm:gap-4 sm:p-5">
          <QuestRing value={quest.progress} completed={quest.status === 'completed'} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-medium text-accent">
              <LevelIcon kind="side_quest" className="size-3.5" />
              Side quest
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">{quest.title}</h1>
            {quest.description !== null && (
              <p className="mt-1 text-sm text-muted">{quest.description}</p>
            )}
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <StatusChip status={quest.status} openItems={quest.completed_with_open_items} />
              {quest.due_on !== null && <span>Due {questDateLabel(quest.due_on)}</span>}
              {quest.chapter_count > 0 && <span>{countLabel(quest.chapter_count, 'chapter')}</span>}
              {done !== null && <span>{done}</span>}
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil className="size-3.5" aria-hidden />
            <span className="sr-only sm:not-sr-only">Edit</span>
          </Button>
        </header>

        <CompletionControl kind="side_quest" item={quest} onChanged={refresh} />

        <SplitLayout
          aside={
            <QuestTimePanel
              load={loadTime}
              version={version}
              nextAction={quest.next_action}
              onChanged={refresh}
            />
          }
          main={
            <section
              aria-label="Chapters and tasks"
              className="rounded-2xl border border-line bg-surface p-3 shadow-[var(--shadow-card)]"
            >
              <QuestTree
                parent={{ kind: 'side_quest', id: quest.id, title: quest.title }}
                chapters={chapters}
                tasks={tasks}
                onChanged={refresh}
              />
            </section>
          }
        />
      </div>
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
