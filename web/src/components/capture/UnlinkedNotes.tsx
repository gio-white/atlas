import { Link2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { OrganizePicker } from '@/components/quests/OrganizePicker'
import { errorMessage } from '@/components/quests/useQuestView'
import { Button } from '@/components/ui/button'
import { Leaving } from '@/components/ui/leaving'
import { deleteNote, type Note, updateNote } from '@/lib/api'
import { questDateLabel } from '@/lib/quests'

/** Notes with no home yet. Link one to a quest item, or leave it as a loose thought. */
export function UnlinkedNotes({ notes, onChange }: { notes: Note[]; onChange: () => void }) {
  const [linking, setLinking] = useState<Note | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function act(action: () => Promise<unknown>, failure: string) {
    setError(null)
    try {
      await action()
      onChange()
    } catch (caught) {
      setError(errorMessage(caught, failure))
    }
  }

  if (notes.length === 0) return null
  return (
    <section aria-labelledby="unlinked-notes" className="flex flex-col gap-2">
      <h2 id="unlinked-notes" className="text-xs font-medium text-muted">
        Unlinked notes
      </h2>
      <ul className="flex flex-col gap-2">
        {notes.map((note) => (
          <li
            key={note.id}
            className="glass glass-panel relative flex items-start gap-2 rounded-card px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink">{note.text}</p>
              <p className="text-xs text-muted">{questDateLabel(note.occurred_on)}</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Link "${note.text}"`}
              title="Link to a quest item"
              onClick={() => setLinking(note)}
            >
              <Link2 className="size-4" aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete "${note.text}"`}
              title="Delete"
              onClick={() => void act(() => deleteNote(note.id), "Couldn't delete the note.")}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      {error !== null && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      <Leaving>
        {linking !== null && (
          <OrganizePicker
            open
            onOpenChange={(open) => {
              if (!open) setLinking(null)
            }}
            title="Link this note"
            description={linking.text}
            onPick={async (target) => {
              const note = linking
              setLinking(null)
              await act(
                () => updateNote(note.id, { link_kind: target.kind, link_id: target.id }),
                "Couldn't link the note.",
              )
            }}
          />
        )}
      </Leaving>
    </section>
  )
}
