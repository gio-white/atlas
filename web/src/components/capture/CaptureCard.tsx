import { CheckCheck, Keyboard, LoaderCircle, Mic, Pencil, RotateCw, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'

import { errorMessage } from '@/components/quests/useQuestView'
import { Button } from '@/components/ui/button'
import {
  approveCapture,
  type Capture,
  captureAudioUrl,
  discardCapture,
  retryCapture,
} from '@/lib/api'
import {
  captureSummary,
  isKeptRecording,
  isRunning,
  parserLabel,
  runningLabel,
} from '@/lib/capture'
import { notifyInboxChanged, questDateLabel } from '@/lib/quests'
import { elapsedLabel } from '@/lib/voice'

import { CaptureItemRow } from './CaptureItemRow'

/** One capture: what you said, and the items it became, ready to review. */
export function CaptureCard({
  capture,
  onChange,
}: {
  capture: Capture
  onChange: (capture: Capture) => void
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(capture.transcript_raw)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = isRunning(capture)
  const kept = isKeptRecording(capture)
  const spoken = capture.source === 'voice'
  const waiting = capture.items.filter((item) => item.state === 'proposed').length

  async function act(action: () => Promise<Capture>, failure: string) {
    setBusy(true)
    setError(null)
    try {
      onChange(await action())
      notifyInboxChanged()
      return true
    } catch (caught) {
      setError(errorMessage(caught, failure))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function splitAgain(event: FormEvent) {
    event.preventDefault()
    const ok = await act(
      () => retryCapture(capture.id, text.trim() === '' ? undefined : text.trim()),
      "Couldn't split it again.",
    )
    if (ok) setEditing(false)
  }

  return (
    <article
      aria-label={`Capture from ${questDateLabel(capture.occurred_on)}`}
      className="glass glass-panel relative flex flex-col gap-3 rounded-card p-4"
    >
      <header className="flex items-start gap-2">
        {editing ? (
          <form onSubmit={splitAgain} className="flex flex-1 flex-col gap-2">
            <textarea
              aria-label="What you said"
              rows={3}
              placeholder={kept ? 'Type what you said in the recording' : undefined}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={busy || (kept && text.trim() === '')}>
                {kept ? 'Split it' : 'Split again'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditing(false)
                  setText(capture.transcript_raw)
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : kept ? (
          <div className="flex flex-1 flex-col gap-2">
            <p className="inline-flex items-center gap-2 text-sm font-medium text-ink">
              <Mic className="size-4 text-voice" aria-hidden />
              Voice memo
              {capture.audio_seconds !== null && (
                <span className="text-muted tabular-nums">
                  {elapsedLabel(capture.audio_seconds * 1000)}
                </span>
              )}
            </p>
            {capture.has_audio && (
              // biome-ignore lint/a11y/useMediaCaption: your own voice memo, not yet in words
              <audio
                controls
                preload="none"
                src={captureAudioUrl(capture.id)}
                className="h-9 w-full max-w-sm"
              />
            )}
            <p className="text-sm text-muted">{capture.error}</p>
          </div>
        ) : (
          <>
            <p className="flex-1 text-sm text-ink">
              {spoken && (
                <Mic className="mr-1.5 inline size-3.5 align-[-2px] text-voice" aria-label="Said" />
              )}
              {capture.transcript_clean ?? capture.transcript_raw}
            </p>
            {!running && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Fix what you said"
                title="Fix what you said and split it again"
                onClick={() => setEditing(true)}
              >
                <Pencil className="size-4" aria-hidden />
              </Button>
            )}
          </>
        )}
      </header>

      {running && (
        <p className="inline-flex items-center gap-2 text-sm text-muted" role="status">
          <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden />
          {runningLabel(capture)}
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void act(() => discardCapture(capture.id), "Couldn't discard it.")}
          >
            <Trash2 className="size-3.5" aria-hidden />
            Discard
          </Button>
        </p>
      )}

      {kept && !editing && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void act(() => retryCapture(capture.id), "Couldn't convert it.")}
          >
            <RotateCw className="size-3.5" aria-hidden />
            Convert now
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setText('')
              setEditing(true)
            }}
          >
            <Keyboard className="size-3.5" aria-hidden />
            Type it instead
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void act(() => discardCapture(capture.id), "Couldn't discard it.")}
          >
            <Trash2 className="size-3.5" aria-hidden />
            Discard
          </Button>
        </div>
      )}

      {capture.status === 'failed' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p role="alert" className="flex-1 text-bad">
            {capture.error ?? "Couldn't split this capture."}
          </p>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void act(() => retryCapture(capture.id), "Couldn't try again.")}
          >
            <RotateCw className="size-3.5" aria-hidden />
            Try again
          </Button>
        </div>
      )}

      {capture.items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {capture.items.map((item) => (
            <CaptureItemRow key={item.id} item={item} onChange={onChange} />
          ))}
        </ul>
      )}

      {!kept && (
        <footer className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="flex-1">
            {captureSummary(capture)}
            {parserLabel(capture.parser) !== null && <> · {parserLabel(capture.parser)}</>}
          </span>
          {waiting > 1 && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void act(() => approveCapture(capture.id), "Couldn't file them.")}
            >
              <CheckCheck className="size-3.5" aria-hidden />
              Approve all
            </Button>
          )}
          {(waiting > 0 || capture.status === 'failed') && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void act(() => discardCapture(capture.id), "Couldn't discard them.")}
            >
              <Trash2 className="size-3.5" aria-hidden />
              Discard the rest
            </Button>
          )}
        </footer>
      )}
      {error !== null && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
    </article>
  )
}
