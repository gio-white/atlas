import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { CaptureBox } from '@/components/capture/CaptureBox'
import { CaptureCard } from '@/components/capture/CaptureCard'
import { UnlinkedNotes } from '@/components/capture/UnlinkedNotes'
import { PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { InboxItem, type InboxOutcome } from '@/components/quests/InboxItem'
import { TaskDrawerProvider } from '@/components/quests/TaskDrawer'
import { errorMessage, useQuestView } from '@/components/quests/useQuestView'
import { Button } from '@/components/ui/button'
import {
  type Capture,
  convertWaitingRecordings,
  getInbox,
  listCaptures,
  listNotes,
  type Note,
} from '@/lib/api'
import {
  captureSections,
  isKeptRecording,
  isRunning,
  mergeCaptures,
  watchDelay,
} from '@/lib/capture'
import { INBOX_CHANGED_EVENT, itemHref, KIND_LABELS, notifyInboxChanged } from '@/lib/quests'

type Notice = { text: string; href?: string; link?: string }

function noticeFor(outcome: InboxOutcome): Notice | null {
  if (outcome.kind === 'organized') return { text: `Sorted into ${outcome.where}.` }
  if (outcome.kind === 'standalone') {
    return { text: 'Now a one-off task.', href: '/quests/side-quests', link: 'See one-off tasks' }
  }
  if (outcome.kind === 'promoted') {
    const { result } = outcome
    const href = itemHref(result) ?? undefined
    return {
      text: `Turned into a ${KIND_LABELS[result.kind].toLowerCase()}: ${result.title}.`,
      href,
      link: href === undefined ? undefined : 'Open it',
    }
  }
  if (outcome.kind === 'archived') return { text: 'Archived.' }
  return null
}

export function InboxPage() {
  const { data, error, reload } = useQuestView(getInbox, "Couldn't load your Inbox.", 'inbox')
  const [captures, setCaptures] = useState<Capture[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [captureError, setCaptureError] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  // Counts the looks at a running capture, so each one schedules the next.
  const [looks, setLooks] = useState(0)
  const watchStarted = useRef(0)

  const loadCaptures = useCallback(async () => {
    try {
      const [nextCaptures, nextNotes] = await Promise.all([
        listCaptures(),
        listNotes({ linked: false }),
      ])
      setCaptures((current) => mergeCaptures(current, nextCaptures))
      setNotes(nextNotes)
      setCaptureError(null)
    } catch (caught) {
      setCaptureError(errorMessage(caught, "Couldn't load your captures."))
    }
  }, [])

  const refresh = useCallback(() => {
    void reload()
    void loadCaptures()
  }, [reload, loadCaptures])

  useEffect(() => {
    refresh()
    // Anything captured or sorted elsewhere shows up without leaving the page.
    window.addEventListener(INBOX_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(INBOX_CHANGED_EVENT, refresh)
  }, [refresh])

  const running = captures.some(isRunning)
  useEffect(() => {
    if (running) watchStarted.current = Date.now()
  }, [running])
  // biome-ignore lint/correctness/useExhaustiveDependencies: each look schedules the next one
  useEffect(() => {
    if (!running) return
    const timer = window.setTimeout(
      () => void loadCaptures().then(() => setLooks((count) => count + 1)),
      watchDelay(Date.now() - watchStarted.current),
    )
    return () => window.clearTimeout(timer)
  }, [running, looks, loadCaptures])

  function replaceCapture(next: Capture) {
    setCaptures((current) => {
      const found = current.some((capture) => capture.id === next.id)
      if (!found) return [next, ...current]
      return current.map((capture) => (capture.id === next.id ? next : capture))
    })
    void reload()
    void listNotes({ linked: false }).then(setNotes, () => undefined)
  }

  if (error !== null && data === null) {
    return <PageUnavailable title="Inbox" message={error} />
  }

  const { processing, review } = captureSections(captures)

  return (
    <TaskDrawerProvider onChanged={refresh}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
        <PageHeader
          title="Inbox"
          description="Tell Atlas anything. File each item into a goal or side quest, or keep it as a one-off task."
        />
        <CaptureBox
          onCaptured={(capture) => {
            setNotice(null)
            replaceCapture(capture)
            notifyInboxChanged()
          }}
        />

        <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted">
          {captureError ??
            (notice !== null && (
              <>
                {notice.text}
                {notice.href !== undefined && (
                  <>
                    {' '}
                    <Link to={notice.href} className="text-accent hover:underline">
                      {notice.link}
                    </Link>
                  </>
                )}
              </>
            ))}
        </p>

        {processing.length > 0 && (
          <section aria-labelledby="inbox-processing" className="flex flex-col gap-2">
            <div className="flex min-h-8 items-center justify-between gap-2">
              <h2 id="inbox-processing" className="text-xs font-medium text-muted">
                Processing
              </h2>
              {processing.filter(isKeptRecording).length > 1 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void convertWaitingRecordings().then(
                      () => loadCaptures(),
                      () => setCaptureError("Couldn't convert the recordings."),
                    )
                  }
                >
                  Convert all {processing.filter(isKeptRecording).length}
                </Button>
              )}
            </div>
            {processing.map((capture) => (
              <CaptureCard key={capture.id} capture={capture} onChange={replaceCapture} />
            ))}
          </section>
        )}

        {review.length > 0 && (
          <section aria-labelledby="inbox-review" className="flex flex-col gap-2">
            <h2 id="inbox-review" className="text-xs font-medium text-muted">
              To review
            </h2>
            {review.map((capture) => (
              <CaptureCard key={capture.id} capture={capture} onChange={replaceCapture} />
            ))}
          </section>
        )}

        {data === null ? (
          <PageLoading />
        ) : data.tasks.length === 0 ? (
          captures.length === 0 &&
          notes.length === 0 && (
            <div className="glass glass-panel relative rounded-card px-4 py-8 text-center">
              <p className="font-medium text-ink">Inbox zero</p>
              <p className="mt-1 text-sm text-muted">
                Everything is sorted. What you capture above lands here first.
              </p>
            </div>
          )
        ) : (
          <section aria-labelledby="inbox-items" className="flex flex-col gap-2">
            <h2 id="inbox-items" className="text-xs font-medium text-muted">
              {data.count === 1 ? '1 task to file' : `${data.count} tasks to file`}
            </h2>
            <ul className="flex flex-col gap-2">
              {data.tasks.map((task) => (
                <InboxItem
                  key={task.id}
                  task={task}
                  onDone={(outcome) => {
                    const next = noticeFor(outcome)
                    if (next !== null) setNotice(next)
                    void reload()
                  }}
                />
              ))}
            </ul>
          </section>
        )}

        <UnlinkedNotes notes={notes} onChange={refresh} />
      </div>
    </TaskDrawerProvider>
  )
}
