import { ArrowDown, ArrowUp, ExternalLink, LayoutGrid, List, Plus, Search } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { Segmented, type SegmentedOption } from '@/components/glass/Segmented'
import { CapsuleInput, CapsuleSelect } from '@/components/library/fields'
import { CoverCard, Thumb } from '@/components/library/Posters'
import { RatingStars } from '@/components/library/RatingStars'
import type { QuickEdit } from '@/components/library/useLibrary'
import { EmptyState, PageError } from '@/components/PageState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { LibraryStatus, LibraryTitle } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'
import {
  type CategoryId,
  categoryFor,
  coverFrame,
  defaultDir,
  filterTitles,
  inCategory,
  KIND_LABEL,
  type LibraryFilter,
  type LibraryLayout,
  parseSortKey,
  parseStatus,
  readLayout,
  type SortDir,
  type SortKey,
  STATUSES,
  sortTitles,
  statusCounts,
  storeLayout,
  tagsIn,
} from '@/lib/library'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'

const LAYOUTS: SegmentedOption<LibraryLayout>[] = [
  { id: 'covers', label: 'Covers', icon: <LayoutGrid className="size-3.5" /> },
  { id: 'list', label: 'List', icon: <List className="size-3.5" /> },
]

const SORTS: { id: SortKey; label: string }[] = [
  { id: 'created_at', label: 'Newest first' },
  { id: 'finished_on', label: 'Last finished' },
  { id: 'name', label: 'By name' },
  { id: 'rating', label: 'Best rated' },
  { id: 'status', label: 'By status' },
]

/** One category's titles, as covers or as a table with status and rating edited in place, with
 * search, filters, and sorting over both. */
export function LibraryBrowser({
  titles,
  category,
  error,
  onOpen,
  onAdd,
  onChange,
}: {
  titles: LibraryTitle[]
  category: CategoryId
  /** A change that could not be saved. */
  error: string | null
  onOpen: (title: LibraryTitle) => void
  onAdd: () => void
  onChange: (slug: string, change: QuickEdit) => void
}) {
  const [params, setParams] = useSearchParams()
  const sortKey = parseSortKey(params.get('sort'))
  const sortDir: SortDir =
    params.get('dir') === 'asc' || params.get('dir') === 'desc'
      ? (params.get('dir') as SortDir)
      : defaultDir(sortKey)
  const wide = useMediaQuery('(min-width: 768px)')
  const [layout, setLayout] = useState<LibraryLayout>(readLayout)
  const [rest, setRest] = useState<Omit<LibraryFilter, 'status'>>({
    tag: null,
    minRating: null,
    query: '',
  })
  const status = parseStatus(params.get('status'))
  const filter = useMemo<LibraryFilter>(() => ({ ...rest, status }), [rest, status])

  const inScope = useMemo(
    () => titles.filter((title) => inCategory(title, category)),
    [titles, category],
  )
  const counts = useMemo(() => statusCounts(inScope), [inScope])
  const tags = useMemo(() => tagsIn(inScope), [inScope])
  const rows = useMemo(
    () => sortTitles(filterTitles(titles, category, filter), sortKey, sortDir),
    [titles, category, filter, sortKey, sortDir],
  )
  const showKind = categoryFor(category).kinds.length > 1

  function setAddress(changes: Record<string, string | null>) {
    const copy = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) copy.delete(key)
      else copy.set(key, value)
    }
    setParams(copy, { replace: true })
  }

  function sortBy(key: SortKey) {
    const nextDir: SortDir =
      key === sortKey ? (sortDir === 'asc' ? 'desc' : 'asc') : defaultDir(key)
    setAddress({ sort: key, dir: nextDir })
  }

  function changeLayout(next: LibraryLayout) {
    setLayout(next)
    storeLayout(next)
  }

  const statusSelect = (title: LibraryTitle) => (
    <CapsuleSelect
      small
      aria-label={`Status for ${title.name}`}
      className="w-32"
      value={title.status}
      onChange={(event) => onChange(title.slug, { status: event.target.value as LibraryStatus })}
    >
      {STATUSES.map((status) => (
        <option key={status.id} value={status.id}>
          {status.label}
        </option>
      ))}
    </CapsuleSelect>
  )
  const rating = (title: LibraryTitle) => (
    <RatingStars
      value={title.rating}
      label={`rating for ${title.name}`}
      onChange={(rating) => onChange(title.slug, { rating })}
    />
  )

  const statusOptions: SegmentedOption<LibraryStatus | 'any'>[] = [
    { id: 'any', label: 'All', badge: <Count>{inScope.length}</Count> },
    ...STATUSES.map(({ id, label }) => ({ id, label, badge: <Count>{counts[id]}</Count> })),
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <CapsuleInput
          icon={Search}
          aria-label="Search the library"
          className="min-w-0 flex-1 sm:max-w-md"
          placeholder="Search"
          value={rest.query}
          onChange={(event) => setRest({ ...rest, query: event.target.value })}
        />
        <Button type="button" className="shrink-0" onClick={onAdd}>
          <Plus className="size-4" aria-hidden />
          Add title
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* On a phone the switch scrolls sideways in its own row. */}
        <div className="-mx-4 max-w-[100vw] overflow-x-auto px-4 touch:-my-1.5 touch:py-1.5 [scrollbar-width:none] sm:mx-0 sm:max-w-full sm:px-0">
          <Segmented
            label="Status"
            size="md"
            kind="choice"
            className="max-w-none"
            options={statusOptions}
            value={status ?? 'any'}
            onChange={(next) => setAddress({ status: next === 'any' ? null : next })}
          />
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 xl:w-auto xl:flex-1">
          {tags.length > 0 && (
            <CapsuleSelect
              aria-label="Filter by tag"
              className="w-32"
              value={rest.tag ?? ''}
              onChange={(event) => setRest({ ...rest, tag: event.target.value || null })}
            >
              <option value="">All tags</option>
              {tags.map((tag) => (
                <option key={tag.slug} value={tag.slug}>
                  {tag.name}
                </option>
              ))}
            </CapsuleSelect>
          )}
          <CapsuleSelect
            aria-label="Minimum rating"
            className="w-32"
            value={rest.minRating ?? ''}
            onChange={(event) =>
              setRest({
                ...rest,
                minRating: event.target.value === '' ? null : Number(event.target.value),
              })
            }
          >
            <option value="">Any rating</option>
            {[5, 4, 3, 2].map((stars) => (
              <option key={stars} value={stars}>
                {stars === 5 ? '5 stars' : `${stars}+ stars`}
              </option>
            ))}
          </CapsuleSelect>
          {/* A wide table sorts by its headings; its room is kept, so the switch stays put. */}
          <CapsuleSelect
            aria-label="Sort"
            className={cn('w-36', layout === 'list' && wide && 'invisible')}
            value={sortKey === 'kind' ? 'created_at' : sortKey}
            onChange={(event) => setAddress({ sort: event.target.value, dir: null })}
          >
            {SORTS.map((sort) => (
              <option key={sort.id} value={sort.id}>
                {sort.label}
              </option>
            ))}
          </CapsuleSelect>
          <Segmented
            label="Layout"
            size="md"
            options={LAYOUTS}
            value={layout}
            onChange={changeLayout}
            className="ml-auto"
          />
        </div>
      </div>
      {error !== null && <PageError message={error} />}

      {rows.length === 0 ? (
        <EmptyState
          title={inScope.length === 0 ? 'Nothing here yet' : 'No titles match these filters'}
          hint={
            inScope.length === 0
              ? 'Press Add title to save something you have seen or want to see.'
              : 'Clear a filter or search for something else.'
          }
        />
      ) : layout === 'covers' ? (
        <CoverCard titles={rows} frame={coverFrame(category)} onOpen={onOpen} />
      ) : !wide ? (
        // On a phone the columns don't fit, so each title is a small card row instead.
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {rows.map((title) => (
              <li key={title.slug} className="flex flex-col gap-2 p-4">
                <NameCell title={title} onOpen={() => onOpen(title)} />
                <div className="flex items-center justify-between gap-3">
                  {statusSelect(title)}
                  {rating(title)}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[44rem] text-sm [&_tr>:first-child]:pl-5 [&_tr>:last-child]:pr-5">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <SortHeader
                  label="Title"
                  column="name"
                  sortKey={sortKey}
                  dir={sortDir}
                  onSort={sortBy}
                />
                {showKind ? (
                  <SortHeader
                    label="Kind"
                    column="kind"
                    sortKey={sortKey}
                    dir={sortDir}
                    onSort={sortBy}
                  />
                ) : null}
                <SortHeader
                  label="Status"
                  column="status"
                  sortKey={sortKey}
                  dir={sortDir}
                  onSort={sortBy}
                />
                <SortHeader
                  label="Rating"
                  column="rating"
                  sortKey={sortKey}
                  dir={sortDir}
                  onSort={sortBy}
                />
                <th className="px-3 py-3 font-medium">Tags</th>
                <SortHeader
                  label="Finished"
                  column="finished_on"
                  sortKey={sortKey}
                  dir={sortDir}
                  onSort={sortBy}
                />
                <SortHeader
                  label="Added"
                  column="created_at"
                  sortKey={sortKey}
                  dir={sortDir}
                  onSort={sortBy}
                />
              </tr>
            </thead>
            <tbody>
              {rows.map((title) => (
                <tr
                  key={title.slug}
                  className="border-b border-line/60 last:border-0 motion-safe:transition-colors hover:bg-raised/60"
                >
                  <td className="px-3 py-2">
                    <NameCell title={title} onOpen={() => onOpen(title)} />
                  </td>
                  {showKind ? (
                    <td className="px-3 py-2 text-muted">{KIND_LABEL[title.kind]}</td>
                  ) : null}
                  <td className="px-3 py-2">{statusSelect(title)}</td>
                  <td className="px-3 py-2">{rating(title)}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {title.topics.map((topic) => (
                        <button
                          key={topic.slug}
                          type="button"
                          className="cursor-pointer"
                          onClick={() => setRest({ ...rest, tag: topic.slug })}
                        >
                          <Badge className="normal-case">{topic.name}</Badge>
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-muted">
                    {title.finished_on ? shortDateLabel(title.finished_on) : '—'}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-muted">
                    {title.created_at ? shortDateLabel(title.created_at.slice(0, 10)) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}

/** A title's picture, name (opens it), link, and who made it. */
function NameCell({ title, onOpen }: { title: LibraryTitle; onOpen: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <Thumb title={title} />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="cursor-pointer truncate text-left font-medium text-ink hover:underline"
            onClick={onOpen}
          >
            {title.name}
          </button>
          {title.link ? (
            <a
              href={title.link}
              target="_blank"
              rel="noreferrer"
              className="text-muted hover:text-ink"
              aria-label={`Open ${title.name}`}
            >
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ) : null}
        </div>
        <p className="truncate text-xs text-muted">
          {[title.creator, title.progress].filter(Boolean).join(' · ')}
        </p>
      </div>
    </div>
  )
}

function Count({ children }: { children: ReactNode }) {
  return <span className="text-xs tabular-nums opacity-70">{children}</span>
}

function SortHeader({
  label,
  column,
  sortKey,
  dir,
  onSort,
}: {
  label: string
  column: SortKey
  sortKey: SortKey
  dir: SortDir
  onSort: (key: SortKey) => void
}) {
  const active = column === sortKey
  return (
    <th
      className="px-3 py-3 font-medium"
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        className={cn(
          'inline-flex cursor-pointer items-center gap-1 hover:text-ink',
          active && 'text-ink',
        )}
        onClick={() => onSort(column)}
      >
        {label}
        {active ? (
          dir === 'asc' ? (
            <ArrowUp className="size-3" aria-hidden />
          ) : (
            <ArrowDown className="size-3" aria-hidden />
          )
        ) : null}
      </button>
    </th>
  )
}
