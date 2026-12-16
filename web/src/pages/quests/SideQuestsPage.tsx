import { Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { SideQuestCard } from '@/components/quests/QuestCard'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { QuestPanel } from '@/components/quests/QuestHero'
import { LevelIcon } from '@/components/quests/QuestVisuals'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { TaskList } from '@/components/quests/TaskList'
import { useQuestView } from '@/components/quests/useQuestView'
import { Button } from '@/components/ui/button'
import { getSideQuestsView } from '@/lib/api'

export function SideQuestsPage() {
  const { data, error, reload } = useQuestView(
    getSideQuestsView,
    "Couldn't load your side quests.",
    'side-quests',
  )
  const [creating, setCreating] = useState(false)
  const [addingChapterTo, setAddingChapterTo] = useState<number | null>(null)
  const refresh = useCallback(() => void reload(), [reload])

  useEffect(() => {
    void reload()
  }, [reload])

  if (error !== null && data === null) {
    return <PageUnavailable tab title="Side quests" message={error} />
  }
  if (data === null) return <PageLoading />

  return (
    <TaskDrawerProvider onChanged={refresh}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <PageHeader
            tab
            title="Side quests"
            description="Work that matters but isn't part of a goal."
          />
          <Button
            type="button"
            className="bg-accent hover:bg-accent/90"
            onClick={() => setCreating(true)}
          >
            <Plus className="size-4" aria-hidden />
            New side quest
          </Button>
        </div>

        <section aria-labelledby="structured-side-quests" className="flex flex-col gap-3">
          <h2
            id="structured-side-quests"
            className="flex items-center gap-2 px-1 text-lg font-semibold tracking-tight text-ink"
          >
            <LevelIcon kind="side_quest" />
            Side quests
          </h2>
          {data.side_quests.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line px-4 py-4 text-sm text-muted">
              No side quests yet. Create one for bigger work with its own chapters, like a tax
              declaration or a move.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {data.side_quests.map((quest) => (
                <SideQuestCard
                  key={quest.id}
                  quest={quest}
                  onAddChapter={() => setAddingChapterTo(quest.id)}
                />
              ))}
            </div>
          )}
        </section>

        <QuestPanel
          id="standalone-tasks"
          title="Standalone tasks"
          icon={<LevelIcon kind="task" />}
          hint="One-off things that stand on their own."
        >
          <TaskList
            tasks={data.standalone_tasks}
            home="standalone"
            onChanged={refresh}
            showShare={false}
            emptyHint="No standalone tasks."
          />
        </QuestPanel>
      </div>
      {addingChapterTo !== null && (
        <QuestFormDialog
          open
          onOpenChange={(open) => !open && setAddingChapterTo(null)}
          kind="chapter"
          parent={{ kind: 'side_quest', id: addingChapterTo }}
          onSaved={refresh}
        />
      )}
      <QuestFormDialog
        open={creating}
        onOpenChange={setCreating}
        kind="side_quest"
        onSaved={refresh}
      />
    </TaskDrawerProvider>
  )
}
