import { ArrowRight, Link2, Plus, SquareLibrary } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'

import { Cover } from '@/components/library/Posters'
import { TitleDialog } from '@/components/library/TitleDialog'
import { useCarriedSearch } from '@/components/library/useCarriedSearch'
import { useLibrary } from '@/components/library/useLibrary'
import { EmptyState, PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { useHeaderAdd } from '@/components/shell/useHeaderAdd'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { LibraryTitle } from '@/lib/api'
import { categoryFromPath, inCategory, shelf } from '@/lib/library'

/** Library → Shelf: what you are in the middle of, what is waiting, and what you finished last,
 * as covers. The kinds are the header's tabs. */
export function LibraryPage() {
  const [params] = useSearchParams()
  const search = useCarriedSearch()
  const { titles, topics, error, refresh } = useLibrary()
  const [link, setLink] = useState('')
  const [dialog, setDialog] = useState<{ title: LibraryTitle | null; link: string | null } | null>(
    null,
  )
  useHeaderAdd([
    {
      label: 'Title',
      icon: SquareLibrary,
      onSelect: () => setDialog({ title: null, link: null }),
    },
  ])

  // Addresses from before each category had its own page.
  const legacyCategory = categoryFromPath(params.get('cat') ?? undefined)
  if (params.get('view') === 'insights') {
    return <Navigate to={{ pathname: '/library/insights', search }} replace />
  }
  if (legacyCategory !== null) {
    return <Navigate to={{ pathname: `/library/${legacyCategory}`, search }} replace />
  }
  if (error !== null) return <PageUnavailable title="Library" message={error} />
  if (titles === null) return <PageLoading />

  function onLinkSubmit(event: FormEvent) {
    event.preventDefault()
    const cleaned = link.trim()
    if (cleaned === '') return
    setDialog({ title: null, link: cleaned })
    setLink('')
  }

  const { inProgress, wishlist, finished } = shelf(titles)
  const others = titles.filter((title) => inCategory(title, 'other')).length
  const open = (title: LibraryTitle) => setDialog({ title, link: null })

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Shelf" />
      <form onSubmit={onLinkSubmit} className="flex flex-wrap gap-2">
        <label htmlFor="add-from-link" className="sr-only">
          Add from a link
        </label>
        <div className="relative min-w-56 flex-1 sm:max-w-xl">
          <Link2
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <Input
            id="add-from-link"
            type="url"
            inputMode="url"
            className="pl-9"
            placeholder="Paste a link: YouTube, Spotify, Goodreads…"
            value={link}
            onChange={(event) => setLink(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={link.trim() === ''}>
          Add from link
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setDialog({ title: null, link: null })}
        >
          <Plus className="size-4" aria-hidden />
          Add by hand
        </Button>
      </form>

      {titles.length === 0 && (
        <EmptyState
          title="Nothing in the library yet"
          hint="Paste a link to a film, book, podcast or album to add it."
        />
      )}
      <Covers id="in-progress" title="In progress" titles={inProgress} onOpen={open} />
      <Covers id="wishlist" title="Wishlist" titles={wishlist} onOpen={open} />
      <Covers id="finished" title="Finished lately" titles={finished} onOpen={open} />

      {titles.length > 0 && (
        <nav aria-label="More of the library" className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <MoreLink to="/library/all" search={search}>
            {`Everything (${titles.length})`}
          </MoreLink>
          {others > 0 && (
            <MoreLink to="/library/other" search={search}>
              {`Other (${others})`}
            </MoreLink>
          )}
        </nav>
      )}

      <TitleDialog
        open={dialog !== null}
        onOpenChange={(next) => !next && setDialog(null)}
        title={dialog?.title ?? null}
        initialLink={dialog?.link ?? null}
        defaultKind="film"
        topics={topics}
        takenSlugs={titles.map((title) => title.slug)}
        onSaved={refresh}
      />
    </div>
  )
}

/** One row of the shelf; nothing when it is empty. */
function Covers({
  id,
  title,
  titles,
  onOpen,
}: {
  id: string
  title: string
  titles: LibraryTitle[]
  onOpen: (title: LibraryTitle) => void
}) {
  if (titles.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-xl font-semibold tracking-tight text-ink">
        {title}
      </h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]">
        {titles.map((item) => (
          <li key={item.slug}>
            <Cover title={item} onOpen={() => onOpen(item)} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function MoreLink({ to, search, children }: { to: string; search: string; children: string }) {
  return (
    <Link
      to={{ pathname: to, search }}
      className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
    >
      {children}
      <ArrowRight className="size-4" aria-hidden />
    </Link>
  )
}
