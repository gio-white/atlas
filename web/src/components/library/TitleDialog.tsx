import { Sparkles } from 'lucide-react'
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'

import { RatingStars } from '@/components/library/RatingStars'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  ApiError,
  createLibraryTitle,
  deleteLibraryTitle,
  type LibraryKind,
  type LibraryStatus,
  type LibraryTitle,
  type LibraryTopic,
  lookupLibraryLink,
  updateLibraryTitle,
  uploadLibraryImage,
} from '@/lib/api'
import { KIND_LABEL, KINDS, parseTags, STATUSES, uniqueTitleSlug } from '@/lib/library'
import { isValidSlug } from '@/lib/slug'
import { cn } from '@/lib/utils'

/**
 * Adds a title when `title` is null, otherwise edits or deletes it. A pasted link is looked
 * up to prefill name, kind, creator, and poster; `initialLink` does that on open.
 */
export function TitleDialog({
  open,
  onOpenChange,
  title,
  initialLink = null,
  defaultKind,
  topics,
  titles,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: LibraryTitle | null
  initialLink?: string | null
  defaultKind: LibraryKind
  topics: LibraryTopic[]
  /** Everything in the library, to spot a link or a name already there. */
  titles: LibraryTitle[]
  onSaved: () => Promise<void>
}) {
  const editing = title !== null
  const initialPoster = title?.image?.startsWith('http') ? title.image : ''
  const [name, setName] = useState('')
  const [kind, setKind] = useState<LibraryKind>(defaultKind)
  const [status, setStatus] = useState<LibraryStatus>('queued')
  const [rating, setRating] = useState<number | null>(null)
  const [creator, setCreator] = useState('')
  const [recommendedBy, setRecommendedBy] = useState('')
  const [progress, setProgress] = useState('')
  const [startedOn, setStartedOn] = useState('')
  const [finishedOn, setFinishedOn] = useState('')
  const [link, setLink] = useState('')
  const [note, setNote] = useState('')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [newTags, setNewTags] = useState('')
  const [posterUrl, setPosterUrl] = useState('')
  const [posterFile, setPosterFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [lookupNote, setLookupNote] = useState<string | null>(null)
  const lookupRun = useRef(0)

  async function runLookup(url: string) {
    const cleaned = url.trim()
    if (!/^https?:\/\/\S+$/.test(cleaned)) {
      setLookupNote('Paste a full link, starting with https://.')
      return
    }
    const run = ++lookupRun.current
    setLookingUp(true)
    setLookupNote(null)
    try {
      const found = await lookupLibraryLink(cleaned)
      if (run !== lookupRun.current) return
      // A new title takes everything found; an existing one only fills blanks.
      const fill = (current: string, next: string | null) =>
        next !== null && (!editing || current.trim() === '') ? next : current
      setLink(found.link)
      setName((current) => fill(current, found.name))
      setCreator((current) => fill(current, found.creator))
      if (!posterFile) setPosterUrl((current) => fill(current, found.image_url))
      if (found.kind !== null && !editing) setKind(found.kind)
      if (found.existing !== null && found.existing !== title?.slug) {
        const saved = titles.find((item) => item.slug === found.existing)
        setLookupNote(`Already in your library${saved ? `: ${saved.name}` : ''}.`)
      } else if (found.name === null) {
        setLookupNote('Nothing found at that link. Fill it in by hand.')
      }
    } catch (caught) {
      if (run !== lookupRun.current) return
      setLookupNote(
        caught instanceof ApiError
          ? `Couldn’t look that up: ${caught.message}`
          : 'Couldn’t look that up.',
      )
    } finally {
      if (run === lookupRun.current) setLookingUp(false)
    }
  }

  // runLookup reads the current form state; listing it would re-run the reset on every render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the dialog opens
  useEffect(() => {
    if (!open) return
    setName(title?.name ?? '')
    setKind(title?.kind ?? defaultKind)
    setStatus(title?.status ?? 'queued')
    setRating(title?.rating ?? null)
    setCreator(title?.creator ?? '')
    setRecommendedBy(title?.recommended_by ?? '')
    setProgress(title?.progress ?? '')
    setStartedOn(title?.started_on ?? '')
    setFinishedOn(title?.finished_on ?? '')
    setLink(title?.link ?? '')
    setNote(title?.note ?? '')
    setSelectedTags(title?.topics.map((topic) => topic.slug) ?? [])
    setNewTags('')
    setPosterUrl(title?.image?.startsWith('http') ? title.image : '')
    setPosterFile(null)
    setError(null)
    setPending(false)
    setConfirmDelete(false)
    setLookingUp(false)
    setLookupNote(null)
    lookupRun.current += 1
    if (title === null && initialLink) {
      setLink(initialLink)
      void runLookup(initialLink)
    }
  }, [open, title, defaultKind, initialLink])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const cleaned = name.trim()
    if (cleaned === '') {
      setError('Give it a title.')
      return
    }
    const fields = {
      name: cleaned,
      kind,
      status,
      rating,
      creator: creator.trim() || null,
      recommended_by: recommendedBy.trim() || null,
      progress: progress.trim() || null,
      started_on: startedOn || null,
      finished_on: finishedOn || null,
      link: link.trim() || null,
      note: note.trim() || null,
      topics: [...new Set([...selectedTags, ...parseTags(newTags)])],
    }
    setError(null)
    setPending(true)
    try {
      let saved: LibraryTitle
      if (title === null) {
        const slug = uniqueTitleSlug(
          cleaned,
          kind,
          titles.map((item) => item.slug),
        )
        if (!isValidSlug(slug)) {
          setError('The title needs at least one letter or number.')
          setPending(false)
          return
        }
        saved = await createLibraryTitle({
          slug,
          ...fields,
          image_url: posterFile ? null : posterUrl.trim() || null,
        })
      } else {
        const posterChanged = posterUrl.trim() !== initialPoster
        saved = await updateLibraryTitle(title.slug, {
          ...fields,
          ...(posterChanged && !posterFile ? { image_url: posterUrl.trim() || null } : {}),
        })
      }
      if (posterFile) await uploadLibraryImage(saved.slug, posterFile)
      onOpenChange(false)
      await onSaved()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t save the title.')
    } finally {
      setPending(false)
    }
  }

  async function onDelete() {
    if (title === null) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setPending(true)
    try {
      await deleteLibraryTitle(title.slug)
      onOpenChange(false)
      await onSaved()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t delete the title.')
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit title' : 'Add to the library'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Its link, dates, tags, notes, and cover.'
              : 'Something you have seen, are into, or want to get to.'}
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={onSubmit}>
          <Field id="title-link" label="Link" wide>
            <div className="flex gap-2">
              <Input
                id="title-link"
                type="url"
                value={link}
                placeholder="Paste a link to fill the rest in: YouTube, Spotify, Goodreads…"
                onChange={(event) => setLink(event.target.value)}
                onPaste={(event) => {
                  const pasted = event.clipboardData.getData('text').trim()
                  if (!editing && /^https?:\/\//.test(pasted)) {
                    event.preventDefault()
                    setLink(pasted)
                    void runLookup(pasted)
                  }
                }}
              />
              <Button
                type="button"
                variant="secondary"
                className="shrink-0 whitespace-nowrap"
                disabled={lookingUp || link.trim() === ''}
                onClick={() => void runLookup(link)}
              >
                <Sparkles className="size-4" aria-hidden />
                {lookingUp ? 'Looking up…' : 'Look up'}
              </Button>
            </div>
            {lookupNote !== null ? (
              <p className="text-xs text-warn" role="status">
                {lookupNote}
              </p>
            ) : null}
          </Field>
          <Field id="title-name" label="Title" wide>
            <Input
              id="title-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              autoFocus={!initialLink}
            />
          </Field>
          <Field id="title-kind" label="Kind">
            <Select
              id="title-kind"
              value={kind}
              onChange={(event) => setKind(event.target.value as LibraryKind)}
            >
              {KINDS.map((item) => (
                <option key={item} value={item}>
                  {KIND_LABEL[item]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="title-status" label="Status">
            <Select
              id="title-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as LibraryStatus)}
            >
              {STATUSES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="title-creator" label="Creator">
            <Input
              id="title-creator"
              value={creator}
              placeholder="Director, author, artist, host"
              onChange={(event) => setCreator(event.target.value)}
            />
          </Field>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">Rating</span>
            <div className="flex h-9 items-center">
              <RatingStars value={rating} onChange={setRating} label="rating" />
            </div>
          </div>
          <Field id="title-started" label="Started">
            <Input
              id="title-started"
              type="date"
              value={startedOn}
              onChange={(event) => setStartedOn(event.target.value)}
            />
          </Field>
          <Field id="title-finished" label="Finished">
            <Input
              id="title-finished"
              type="date"
              value={finishedOn}
              onChange={(event) => setFinishedOn(event.target.value)}
            />
          </Field>
          <Field id="title-recommended" label="Recommended by">
            <Input
              id="title-recommended"
              value={recommendedBy}
              onChange={(event) => setRecommendedBy(event.target.value)}
            />
          </Field>
          <Field id="title-progress" label="Bookmark">
            <Input
              id="title-progress"
              value={progress}
              placeholder="S2E5, p. 120, 34:10"
              onChange={(event) => setProgress(event.target.value)}
            />
          </Field>
          <fieldset className="flex flex-col gap-2 sm:col-span-2">
            <legend className="text-xs font-medium text-muted">Tags</legend>
            {topics.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {topics.map((topic) => {
                  const checked = selectedTags.includes(topic.slug)
                  return (
                    <label
                      key={topic.slug}
                      className={cn(
                        'inline-flex min-h-8 cursor-pointer items-center rounded-full px-3 text-xs has-focus-visible:ring-2 has-focus-visible:ring-accent motion-safe:transition-colors',
                        checked
                          ? 'bg-accent/20 text-ink'
                          : 'bg-[var(--quiet-fill)] text-muted hover:text-ink',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={checked}
                        onChange={() =>
                          setSelectedTags((current) =>
                            checked
                              ? current.filter((slug) => slug !== topic.slug)
                              : [...current, topic.slug],
                          )
                        }
                      />
                      {topic.name}
                    </label>
                  )
                })}
              </div>
            ) : null}
            <Input
              aria-label="New tags"
              value={newTags}
              placeholder="New tags, comma separated: sci-fi, comfort watch"
              onChange={(event) => setNewTags(event.target.value)}
            />
          </fieldset>
          <Field id="title-note" label="Notes" wide>
            <textarea
              id="title-note"
              rows={3}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              placeholder="What stuck with you, quotes, why you want to see it"
            />
          </Field>
          <Field id="title-image-url" label="Cover link">
            <div className="flex items-center gap-2">
              {/^https?:\/\//.test(posterUrl.trim()) ? (
                <img
                  src={posterUrl.trim()}
                  alt=""
                  className="size-9 shrink-0 rounded-md border border-line object-cover"
                />
              ) : null}
              <Input
                id="title-image-url"
                value={posterUrl}
                placeholder="https://"
                onChange={(event) => setPosterUrl(event.target.value)}
              />
            </div>
          </Field>
          <Field id="title-image-file" label="Or upload a cover">
            <Input
              id="title-image-file"
              type="file"
              className="cursor-pointer py-1 pl-1 text-muted file:mr-3 file:h-full file:cursor-pointer file:rounded-full file:border-0 file:bg-[var(--quiet-fill)] file:px-3 file:text-xs file:font-medium file:text-ink"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(event) => setPosterFile(event.target.files?.[0] ?? null)}
            />
          </Field>
          {error !== null ? (
            <p className="text-sm text-bad sm:col-span-2" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
            {editing ? (
              <Button type="button" variant="destructive" disabled={pending} onClick={onDelete}>
                {confirmDelete ? 'Click again to delete' : 'Delete'}
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={pending}>
              {editing ? 'Save' : 'Add title'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Field({
  id,
  label,
  wide = false,
  children,
}: {
  id: string
  label: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div className={cn('flex flex-col gap-1', wide && 'sm:col-span-2')}>
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  )
}
