import { ArrowRight, Link2, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'

import { CapsuleInput } from '@/components/library/fields'
import { CoverCard, ProgressCard } from '@/components/library/Posters'
import { useCarriedSearch } from '@/components/library/useCarriedSearch'
import { useLibrary } from '@/components/library/useLibrary'
import { useTitleWindows } from '@/components/library/useTitleWindows'
import { EmptyState, PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { Button } from '@/components/ui/button'
import type { LibraryStatus } from '@/lib/api'
import { categoryFromPath, inCategory, shelf } from '@/lib/library'

/** Library → Shelf: what you are in the middle of, large, then what is waiting and what you
 * finished last, as covers. The kinds are the header's tabs. */
export function LibraryPage() {
  const [params] = useSearchParams()
  const search = useCarriedSearch()
  const library = useLibrary()
  const [link, setLink] = useState('')
  const { open, add, windows } = useTitleWindows(library)
  const { titles, error } = library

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
    add(cleaned)
    setLink('')
  }

  const { inProgress, wishlist, finished, counts } = shelf(titles)
  const others = titles.filter((title) => inCategory(title, 'other')).length
  const all = (status: LibraryStatus) => {
    const next = new URLSearchParams(search)
    next.set('status', status)
    return (
      <MoreLink to="/library/all" search={`?${next}`}>
        {`See all ${counts[status]}`}
      </MoreLink>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Shelf" />
      <div className="flex items-center justify-between gap-3">
        <form onSubmit={onLinkSubmit} className="relative min-w-0 flex-1 sm:max-w-md">
          <CapsuleInput
            icon={Link2}
            aria-label="Add from a link"
            type="url"
            inputMode="url"
            placeholder="Paste a link to add it"
            value={link}
            onChange={(event) => setLink(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="ghost"
            disabled={link.trim() === ''}
            className="absolute top-0.5 right-0.5 px-2.5 disabled:opacity-0"
            aria-label="Look up this link"
          >
            <ArrowRight className="size-4" aria-hidden />
          </Button>
        </form>
        <Button type="button" className="shrink-0" onClick={() => add()}>
          <Plus className="size-4" aria-hidden />
          Add title
        </Button>
      </div>

      {titles.length === 0 && (
        <EmptyState
          title="Nothing in the library yet"
          hint="Paste a link to a film, book, podcast or album to add it."
        />
      )}
      {inProgress.length > 0 && (
        <section aria-labelledby="in-progress" className="flex flex-col gap-3">
          <h2 id="in-progress" className="text-xl font-semibold tracking-tight text-ink">
            In progress
          </h2>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {inProgress.map((title) => (
              <li key={title.slug} className="min-w-0">
                <ProgressCard title={title} onOpen={() => open(title)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {wishlist.length > 0 && (
        <CoverCard
          id="wishlist"
          heading="Wishlist"
          action={all('queued')}
          titles={wishlist}
          standing={false}
          onOpen={open}
        />
      )}
      {finished.length > 0 && (
        <CoverCard
          id="finished"
          heading="Finished lately"
          action={all('done')}
          titles={finished}
          onOpen={open}
        />
      )}

      {titles.length > 0 && (
        <nav aria-label="More of the library" className="-ml-2 flex flex-wrap gap-2">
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
      {windows}
    </div>
  )
}

function MoreLink({ to, search, children }: { to: string; search: string; children: string }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <Link to={{ pathname: to, search }}>
        {children}
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </Button>
  )
}
