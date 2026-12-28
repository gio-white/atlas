import { CornerDownLeft } from 'lucide-react'
import { type FormEvent, type KeyboardEvent, useState } from 'react'

import { errorMessage } from '@/components/quests/useQuestView'
import { Button } from '@/components/ui/button'
import { type Capture, createCapture } from '@/lib/api'

/** The typed way into capture: write anything, Atlas splits it into items for review. */
export function CaptureBox({ onCaptured }: { onCaptured: (capture: Capture) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    const trimmed = text.trim()
    if (trimmed === '' || busy) return
    setBusy(true)
    setError(null)
    try {
      const capture = await createCapture(trimmed)
      setText('')
      if (capture !== null) onCaptured(capture)
    } catch (caught) {
      setError(errorMessage(caught, "Couldn't capture that. Try again."))
    } finally {
      setBusy(false)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void submit()
    }
  }

  return (
    <form
      onSubmit={submit}
      className="glass glass-panel relative flex flex-col gap-2 rounded-card p-3"
    >
      <label htmlFor="capture-text" className="sr-only">
        Tell Atlas
      </label>
      <textarea
        id="capture-text"
        rows={3}
        placeholder="Tell Atlas anything: tasks, ideas, what you did today. It splits it for you."
        className="w-full resize-none rounded-xl bg-transparent px-2 py-1 text-base text-ink placeholder:text-muted focus-visible:outline-none"
        value={text}
        readOnly={busy}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-xs text-muted touch:invisible">
          <CornerDownLeft className="size-3" aria-hidden />
          Ctrl + Enter to capture
        </span>
        <Button type="submit" size="sm" disabled={busy || text.trim() === ''}>
          Capture
        </Button>
      </div>
      {error !== null && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
    </form>
  )
}
