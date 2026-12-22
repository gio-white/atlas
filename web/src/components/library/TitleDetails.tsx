import { ExternalLink, Pencil } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'

import { Segmented } from '@/components/glass/Segmented'
import { CoverPicture } from '@/components/library/Posters'
import { RatingStars } from '@/components/library/RatingStars'
import type { QuickEdit } from '@/components/library/useLibrary'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { LibraryTitle } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'
import { isTall, KIND_LABEL, STATUSES } from '@/lib/library'

/**
 * A title's window: its cover, what you noted, and the three things that change often (status,
 * rating, bookmark), saved as you change them. The rest is behind Edit.
 */
export function TitleDetails({
  title,
  error,
  onOpenChange,
  onEdit,
  onChange,
}: {
  /** The title to show; null closes the window. */
  title: LibraryTitle | null
  error: string | null
  onOpenChange: (open: boolean) => void
  onEdit: (title: LibraryTitle) => void
  onChange: (slug: string, change: QuickEdit) => void
}) {
  return (
    <Dialog open={title !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto p-4">
        {title !== null && (
          <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-5 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-x-6">
            <div className="sm:row-span-2">
              <CoverPicture title={title} frame={isTall(title.kind) ? 'tall' : 'square'} />
            </div>
            <DialogHeader className="self-start pt-1 pr-10">
              <DialogDescription className="text-xs">
                {[KIND_LABEL[title.kind], title.creator].filter(Boolean).join(' · ')}
              </DialogDescription>
              <DialogTitle className="text-balance break-words">{title.name}</DialogTitle>
            </DialogHeader>
            <div className="col-span-2 flex min-w-0 flex-col gap-4 sm:col-span-1 sm:col-start-2">
              <Row label="Status">
                <Segmented
                  label="Status"
                  kind="choice"
                  fill
                  options={STATUSES}
                  value={title.status}
                  onChange={(status) => onChange(title.slug, { status })}
                  className="[&>button]:px-1"
                />
              </Row>
              <div className="grid grid-cols-2 gap-4">
                <Row label="Rating">
                  <div className="-ml-0.5 flex h-9 items-center">
                    <RatingStars
                      value={title.rating}
                      label={`rating for ${title.name}`}
                      large
                      onChange={(rating) => onChange(title.slug, { rating })}
                    />
                  </div>
                </Row>
                <Bookmark
                  key={title.slug}
                  saved={title.progress}
                  onSave={(progress) => onChange(title.slug, { progress })}
                />
              </div>
              <Facts title={title} />
              {title.note && (
                <Row label="Notes">
                  <p className="text-sm break-words whitespace-pre-wrap text-ink">{title.note}</p>
                </Row>
              )}
              {title.topics.length > 0 && (
                <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
                  {title.topics.map((topic) => (
                    <li key={topic.slug}>
                      <Badge className="normal-case">{topic.name}</Badge>
                    </li>
                  ))}
                </ul>
              )}
              {error !== null && (
                <p className="text-sm text-bad" role="alert">
                  {error}
                </p>
              )}
              <div className="mt-auto flex flex-wrap justify-end gap-2 pt-1">
                {title.link && (
                  <Button asChild variant="secondary">
                    <a href={title.link} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-4" aria-hidden />
                      Open link
                    </a>
                  </Button>
                )}
                <Button type="button" variant="secondary" onClick={() => onEdit(title)}>
                  <Pencil className="size-4" aria-hidden />
                  Edit
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
    </div>
  )
}

/** When you started and finished, and who told you about it, on one line. */
function Facts({ title }: { title: LibraryTitle }) {
  const facts = [
    title.started_on && `Started ${shortDateLabel(title.started_on)}`,
    title.status === 'done' && title.finished_on && `Finished ${shortDateLabel(title.finished_on)}`,
    title.recommended_by && `Recommended by ${title.recommended_by}`,
  ].filter(Boolean)
  // The line keeps its place: marking a title done adds a date and must not move the rest.
  return <p className="min-h-4 text-xs text-muted">{facts.join(' · ')}</p>
}

/** Where you are in it, saved on Enter or when you leave the box. */
function Bookmark({
  saved,
  onSave,
}: {
  saved: string | null
  onSave: (next: string | null) => void
}) {
  const [text, setText] = useState(saved ?? '')
  useEffect(() => setText(saved ?? ''), [saved])

  function save() {
    const next = text.trim() || null
    if (next !== saved) onSave(next)
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <label htmlFor="title-bookmark" className="text-xs font-medium text-muted">
        Bookmark
      </label>
      <Input
        id="title-bookmark"
        value={text}
        placeholder="S2E5, p. 120"
        enterKeyHint="done"
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
      />
    </form>
  )
}
