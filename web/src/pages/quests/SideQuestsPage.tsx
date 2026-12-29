import { Plus, Scroll } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { NewTaskDialog } from '@/components/quests/AddMenu'
import { SideQuestCard } from '@/components/quests/QuestCard'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { QuestPanel } from '@/components/quests/QuestHero'
import { LevelIcon } from '@/components/quests/QuestVisuals'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { TaskList } from '@/components/quests/TaskList'
import { useQuestView } from '@/components/quests/useQuestView'
import { useHeaderAdd } from '@/components/shell/useHeaderAdd'
import { Button } from '@/components/ui/button'
import { Leaving } from '@/components/ui/leaving'
import { getSideQuestsView } from '@/lib/api'

export function SideQuestsPage() {
  const { data, error, reload } = useQuestView(
    getSideQuestsView,
    "Couldn't load your side quests.",
    'side-quests',
  )
  const [creating, setCreating] = useState(false)
  useHeaderAdd([{ label: 'Side quest', icon: Scroll, onSelect: () => setCreating(true) }])
  const [addingChapterTo, setAddingChapterTo] = useState<number | null>(null)
  const [addingTaskTo, setAddingTaskTo] = useState<{ id: number; title: string } | null>(null)
  const refresh = useCallback(() => void reload(), [reload])

  useEffect(() => {
    void reload()
  }, [reload])

  if (error !== null && data === null) {
    return <PageUnavailable title="Side quests" message={error} />
  }
  if (data === null) return <PageLoading />

  return (
    <TaskDrawerProvider onChanged={refresh}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <PageHeader
            title="Side quests"
            description="Work that matters but isn't part of a goal."
          />
          <Button type="button" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden />
            New side quest
          </Button>
        </div>

        <section aria-labelledby="structured-side-quests" className="flex flex-col gap-3">
          <h2
            id="structured-side-quests"
            className="flex items-center gap-2 px-1 text-xl font-semibold tracking-tight text-ink"
          >
            <LevelIcon kind="side_quest" />
            Side quests
          </h2>
          {data.side_quests.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line px-4 py-4 text-sm text-muted">
              No side quests yet. Create one for bigger work outside your goals, like a tax
              declaration or a move.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {data.side_quests.map((quest) => (
                <SideQuestCard
                  key={quest.id}
                  quest={quest}
                  onAddTask={() => setAddingTaskTo({ id: quest.id, title: quest.title })}
                  onAddChapter={() => setAddingChapterTo(quest.id)}
                />
              ))}
            </div>
          )}
        </section>

        <QuestPanel
          id="standalone-tasks"
          title="One-off tasks"
          icon={<LevelIcon kind="task" />}
          hint="Single things to do that belong to nothing else."
        >
          <TaskList
            tasks={data.standalone_tasks}
            home="standalone"
            onChanged={refresh}
            emptyHint="No one-off tasks."
          />
        </QuestPanel>
      </div>
      <Leaving>
        {addingChapterTo !== null && (
          <QuestFormDialog
            open
            onOpenChange={(open) => !open && setAddingChapterTo(null)}
            kind="chapter"
            parent={{ kind: 'side_quest', id: addingChapterTo }}
            onSaved={refresh}
          />
        )}
      </Leaving>
      <NewTaskDialog
        parent={addingTaskTo === null ? null : { kind: 'side_quest', ...addingTaskTo }}
        onOpenChange={(open) => !open && setAddingTaskTo(null)}
        onAdded={refresh}
      />
      <QuestFormDialog
        open={creating}
        onOpenChange={setCreating}
        kind="side_quest"
        onSaved={refresh}
      />
    </TaskDrawerProvider>
  )
}
