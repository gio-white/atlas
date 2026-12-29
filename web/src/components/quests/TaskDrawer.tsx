import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'
import { useKept } from '@/components/ui/leaving'

import type { TaskStatus } from '@/lib/api'
import { cn } from '@/lib/utils'

import { TaskEditor, type TaskSection } from './TaskEditor'
import { TaskStatusIcon } from './TaskList'
import { TaskTimeBlocks } from './time/TaskTimeBlocks'

/**
 * The drawer's default sessions section: a task's time blocks with planned effort. The drawer
 * hides it for Inbox tasks: they are scheduled once organized, like the time-block picker.
 */
export const sessionsSection: TaskSection = (task, onChanged) => (
  <TaskTimeBlocks taskId={task.id} onChanged={onChanged} />
)

type DrawerContext = { openTask: (id: number) => void }

const TaskDrawerContext = createContext<DrawerContext>({ openTask: () => {} })

/** Sends every "open this task" under it to `onOpen` (the ambition map shows tasks in its pane). */
export function OpenTaskProvider({
  onOpen,
  children,
}: {
  onOpen: (id: number) => void
  children: ReactNode
}) {
  const value = useMemo(() => ({ openTask: onOpen }), [onOpen])
  return <TaskDrawerContext.Provider value={value}>{children}</TaskDrawerContext.Provider>
}

/** Open the task drawer from any task row under a `TaskDrawerProvider`. */
export function useOpenTask(): (id: number) => void {
  return useContext(TaskDrawerContext).openTask
}

/**
 * Hosts one task drawer for a screen. `onChanged` runs after every change made in the drawer
 * so the screen can reload its read model.
 */
export function TaskDrawerProvider({
  onChanged,
  extraSection,
  children,
}: {
  onChanged: () => void
  extraSection?: TaskSection
  children: ReactNode
}) {
  const [taskId, setTaskId] = useState<number | null>(null)
  const value = useMemo(() => ({ openTask: setTaskId }), [])
  return (
    <TaskDrawerContext.Provider value={value}>
      {children}
      <TaskDrawer
        taskId={taskId}
        onClose={() => setTaskId(null)}
        onChanged={onChanged}
        extraSection={extraSection ?? sessionsSection}
      />
    </TaskDrawerContext.Provider>
  )
}

function TaskDrawer({
  taskId,
  onClose,
  onChanged,
  extraSection,
}: {
  taskId: number | null
  onClose: () => void
  onChanged: () => void
  extraSection: TaskSection
}) {
  // The task stays in the drawer while it slides away.
  const shownId = useKept(taskId !== null, taskId)
  return (
    <DialogPrimitive.Root open={taskId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="window-shade fixed inset-0 z-50 bg-black/40" />
        <DialogPrimitive.Content
          className="drawer-pop fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col overflow-y-auto border-l border-line bg-surface shadow-[var(--shadow-card)] sm:rounded-l-2xl"
          aria-describedby={undefined}
        >
          {shownId !== null && (
            <DrawerBody
              key={shownId}
              taskId={shownId}
              onClose={onClose}
              onChanged={onChanged}
              extraSection={extraSection}
            />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function DrawerBody({
  taskId,
  onClose,
  onChanged,
  extraSection,
}: {
  taskId: number
  onClose: () => void
  onChanged: () => void
  extraSection: TaskSection
}) {
  const [task, setTask] = useState<{ status: TaskStatus; title: string } | null>(null)
  return (
    <>
      <div className="flex items-start gap-3 border-b border-line px-5 py-4">
        <TaskStatusIcon
          status={task?.status ?? 'todo'}
          className={cn(
            'mt-1 size-5 shrink-0',
            task?.status === 'completed'
              ? 'text-done'
              : task?.status === 'in_progress'
                ? 'text-accent'
                : 'text-muted',
          )}
        />
        <DialogPrimitive.Title className="min-w-0 flex-1 text-xl font-semibold tracking-tight text-ink">
          {task?.title ?? 'Task'}
        </DialogPrimitive.Title>
        <DialogPrimitive.Close
          className="-mt-2 -mr-2 inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-ink"
          aria-label="Close"
        >
          <X className="size-4" aria-hidden />
        </DialogPrimitive.Close>
      </div>
      <div className="flex flex-col gap-4 px-5 py-5">
        <TaskEditor
          taskId={taskId}
          onChanged={onChanged}
          onLoaded={setTask}
          onLeave={onClose}
          extraSection={extraSection}
        />
      </div>
    </>
  )
}
