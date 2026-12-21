import { Archive, ArrowDown, ArrowUp, Bookmark, Pencil, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'

import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import type { ChapterTree, QuestTask } from '@/lib/api'
import { createChapter, createQuestTask, updateChapter } from '@/lib/api'
import { doneTasksLabel, type Positioned, reorder } from '@/lib/quests'
import { cn } from '@/lib/utils'

import { QuestFormDialog } from './QuestFormDialog'
import { QuestBar } from './QuestVisuals'
import { DragHandle, HOVER_CONTROLS, RowMenu, useDragReorder } from './RowControls'
import { savePositions, type TaskDestination, TaskList } from './TaskList'
import { errorMessage } from './useQuestView'

type Parent = { kind: 'milestone' | 'side_quest'; id: number; title: string }

/**
 * A chapter is a group of tasks inside a milestone or side quest: a heading with its tasks, a
 * done count and a thin bar. It is not a level of its own: no tag, no share, no state chip,
 * and its tasks count straight toward the milestone.
 */
function ChapterGroup({
  tree,
  destinations,
  onChanged,
  onMove,
  canMoveUp,
  canMoveDown,
  drag,
}: {
  tree: ChapterTree
  destinations: TaskDestination[]
  onChanged: () => void
  onMove?: (direction: -1 | 1) => void
  canMoveUp: boolean
  canMoveDown: boolean
  drag?: { handle: ReturnType<ReturnType<typeof useDragReorder>['handle']>; target: object }
}) {
  const { chapter, tasks } = tree
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const done = doneTasksLabel(chapter.done_tasks, chapter.total_tasks)
  return (
    <section
      id={`chapter-${chapter.id}`}
      aria-label={`Chapter: ${chapter.title}`}
      {...drag?.target}
      className="group/chapter relative scroll-mt-24 rounded-xl data-[drop-target]:ring-2 data-[drop-target]:ring-accent/60"
      data-testid="chapter"
    >
      <header className="group/row flex items-center gap-1 pr-1 pl-1">
        {drag !== undefined && <DragHandle label={`Reorder ${chapter.title}`} {...drag.handle} />}
        <h4 className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-sm font-semibold text-ink">
          <Bookmark className="size-3.5 shrink-0 text-level-chapter" aria-hidden />
          <span className="min-w-0 break-words">{chapter.title}</span>
        </h4>
        {done !== null && <span className="text-xs tabular-nums text-muted">{done}</span>}
        <RowMenu label={`More for ${chapter.title}`} className={HOVER_CONTROLS}>
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil className="size-4 text-muted" aria-hidden />
            Rename
          </DropdownMenuItem>
          {onMove !== undefined && canMoveUp && (
            <DropdownMenuItem onSelect={() => onMove(-1)}>
              <ArrowUp className="size-4 text-muted" aria-hidden />
              Move up
            </DropdownMenuItem>
          )}
          {onMove !== undefined && canMoveDown && (
            <DropdownMenuItem onSelect={() => onMove(1)}>
              <ArrowDown className="size-4 text-muted" aria-hidden />
              Move down
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={async () => {
              setError(null)
              try {
                await updateChapter(chapter.id, { archived: true })
                onChanged()
              } catch (caught) {
                setError(errorMessage(caught, "Couldn't archive the chapter."))
              }
            }}
          >
            <Archive className="size-4 text-muted" aria-hidden />
            Archive chapter
          </DropdownMenuItem>
        </RowMenu>
      </header>
      {chapter.total_tasks > 0 && (
        <QuestBar
          kind="chapter"
          value={chapter.progress}
          completed={chapter.state === 'completed'}
          className="mx-2 mb-1"
        />
      )}
      <div className="border-l border-level-chapter/30 pl-2 ml-3">
        <TaskList
          tasks={tasks}
          onChanged={onChanged}
          destinations={destinations}
          emptyHint="No tasks in this chapter yet."
          compact
        />
      </div>
      {error !== null && (
        <p role="alert" className="px-2 text-sm text-bad">
          {error}
        </p>
      )}
      <QuestFormDialog
        open={editing}
        onOpenChange={setEditing}
        kind="chapter"
        item={chapter}
        onSaved={onChanged}
      />
    </section>
  )
}

/**
 * The inside of a milestone or a side quest: its chapters (groups of tasks), then the tasks
 * directly on it, and one quick-add line at the end for a task or, starting with "#", a chapter.
 */
export function QuestTree({
  parent,
  chapters,
  tasks,
  onChanged,
}: {
  parent: Parent
  chapters: ChapterTree[]
  tasks: QuestTask[]
  onChanged: () => void
}) {
  const [error, setError] = useState<string | null>(null)

  async function commitChapters(updates: Positioned[]) {
    setError(null)
    try {
      await savePositions(updates, (id, position) => updateChapter(id, { position }))
    } catch (caught) {
      setError(errorMessage(caught, "Couldn't reorder the chapters."))
    } finally {
      onChanged()
    }
  }
  const drag = useDragReorder(
    chapters.map((tree) => tree.chapter),
    commitChapters,
  )

  const rootPlace: TaskDestination = {
    label: `Move out of the chapter`,
    kind: parent.kind,
    id: parent.id,
  }
  function placesFor(chapterId: number | null): TaskDestination[] {
    const others = chapters
      .filter((tree) => tree.chapter.id !== chapterId)
      .map((tree) => ({
        label: `Move to ${tree.chapter.title}`,
        kind: 'chapter' as const,
        id: tree.chapter.id,
      }))
    return chapterId === null ? others : [...others, rootPlace]
  }

  return (
    <div className="flex flex-col gap-2">
      {chapters.length === 0 && tasks.length === 0 && (
        <p className="px-2 text-sm text-muted">Nothing here yet. Add the first task below.</p>
      )}
      {chapters.map((tree, index) => (
        <ChapterGroup
          key={tree.chapter.id}
          tree={tree}
          destinations={placesFor(tree.chapter.id)}
          onChanged={onChanged}
          drag={
            chapters.length > 1
              ? { handle: drag.handle(index), target: drag.target(index) }
              : undefined
          }
          onMove={
            chapters.length > 1
              ? (dir) =>
                  void commitChapters(
                    reorder(
                      chapters.map((item) => item.chapter),
                      index,
                      dir,
                    ),
                  )
              : undefined
          }
          canMoveUp={index > 0}
          canMoveDown={index < chapters.length - 1}
        />
      ))}
      {error !== null && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      {tasks.length > 0 && (
        <div className="flex flex-col">
          {chapters.length > 0 && (
            <h4 className="px-2 pt-1 text-xs font-medium text-muted">Other tasks</h4>
          )}
          <TaskList tasks={tasks} onChanged={onChanged} destinations={placesFor(null)} compact />
        </div>
      )}
      <QuickAdd parent={parent} chapters={chapters} onAdded={onChanged} />
    </div>
  )
}

/**
 * One add line per milestone or side quest. Text adds a task, into the chapter picked beside it
 * when there are chapters; text starting with "#" adds a chapter.
 */
function QuickAdd({
  parent,
  chapters,
  onAdded,
}: {
  parent: Parent
  chapters: ChapterTree[]
  onAdded: () => void
}) {
  const [title, setTitle] = useState('')
  const [into, setInto] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const chapterMode = title.trimStart().startsWith('#')
  const label = parent.kind === 'milestone' ? 'this milestone' : 'this side quest'

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const text = title.trim().replace(/^#\s*/, '')
    if (text === '') return
    setBusy(true)
    setError(null)
    try {
      if (chapterMode) {
        await createChapter({
          title: text,
          ...(parent.kind === 'milestone'
            ? { milestone_id: parent.id }
            : { side_quest_id: parent.id }),
        })
      } else if (into !== '' && chapters.some((tree) => String(tree.chapter.id) === into)) {
        await createQuestTask({ title: text, parent_kind: 'chapter', parent_id: Number(into) })
      } else {
        await createQuestTask({ title: text, parent_kind: parent.kind, parent_id: parent.id })
      }
      setTitle('')
      onAdded()
    } catch (caught) {
      setError(
        errorMessage(caught, chapterMode ? "Couldn't add the chapter." : "Couldn't add the task."),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-1" onSubmit={onSubmit}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-1 sm:flex-nowrap">
        {chapterMode ? (
          <Bookmark className="ml-2 size-4 shrink-0 text-level-chapter" aria-hidden />
        ) : (
          <Plus className="ml-2 size-4 shrink-0 text-muted" aria-hidden />
        )}
        <Input
          aria-label={`Add to ${label}`}
          placeholder="Add a task… (# for a chapter)"
          value={title}
          readOnly={busy}
          className="h-10 min-w-0 flex-1 border-transparent bg-transparent shadow-none hover:bg-raised/50 focus-visible:bg-raised/50"
          onChange={(event) => setTitle(event.target.value)}
        />
        {chapters.length > 0 && (
          <select
            aria-label="Add into"
            value={into}
            disabled={chapterMode}
            onChange={(event) => setInto(event.target.value)}
            className={cn(
              'h-9 shrink-0 truncate rounded-lg border max-sm:ml-8 max-sm:basis-[calc(100%-2.5rem)] sm:max-w-40 border-line bg-surface px-2 text-xs text-ink disabled:opacity-40',
            )}
          >
            <option value="">Other tasks</option>
            {chapters.map((tree) => (
              <option key={tree.chapter.id} value={tree.chapter.id}>
                {tree.chapter.title}
              </option>
            ))}
          </select>
        )}
      </div>
      {error !== null && (
        <p role="alert" className="px-2 text-sm text-bad">
          {error}
        </p>
      )}
    </form>
  )
}
