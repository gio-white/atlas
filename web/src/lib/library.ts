import type { LibraryKind, LibraryStatus, LibraryTitle } from './api'

export const KINDS: LibraryKind[] = [
  'film',
  'series',
  'anime',
  'video',
  'book',
  'podcast',
  'music',
  'other',
]

export const KIND_LABEL: Record<LibraryKind, string> = {
  film: 'Film',
  series: 'Series',
  anime: 'Anime',
  video: 'Video',
  book: 'Book',
  podcast: 'Podcast',
  music: 'Music',
  other: 'Other',
}

export type CategoryId = 'all' | 'videos' | 'books' | 'podcasts' | 'music' | 'other'

export type Category = {
  id: CategoryId
  label: string
  kinds: LibraryKind[]
}

const CATEGORIES: Category[] = [
  { id: 'all', label: 'Everything', kinds: KINDS },
  {
    id: 'videos',
    label: 'Videos',
    kinds: ['film', 'series', 'anime', 'video'],
  },
  { id: 'books', label: 'Books', kinds: ['book'] },
  {
    id: 'podcasts',
    label: 'Podcasts',
    kinds: ['podcast'],
  },
  { id: 'music', label: 'Music', kinds: ['music'] },
  { id: 'other', label: 'Other', kinds: ['other'] },
]

/** A category id from a route segment, or null when the segment is not one. */
export function categoryFromPath(raw: string | undefined): CategoryId | null {
  return CATEGORIES.some((category) => category.id === raw) ? (raw as CategoryId) : null
}

export const STATUSES: { id: LibraryStatus; label: string }[] = [
  { id: 'queued', label: 'Wishlist' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'done', label: 'Done' },
  { id: 'dropped', label: 'Dropped' },
]

/** A status from the address (`?status=`), or null for any. */
export function parseStatus(raw: string | null): LibraryStatus | null {
  return STATUSES.find((status) => status.id === raw)?.id ?? null
}

export const STATUS_LABEL: Record<LibraryStatus, string> = {
  queued: 'Wishlist',
  in_progress: 'In progress',
  done: 'Done',
  dropped: 'Dropped',
}

const STATUS_ORDER: Record<LibraryStatus, number> = {
  in_progress: 0,
  queued: 1,
  done: 2,
  dropped: 3,
}

export function categoryFor(id: CategoryId): Category {
  return CATEGORIES.find((category) => category.id === id) ?? CATEGORIES[0]
}

export function inCategory(title: LibraryTitle, id: CategoryId): boolean {
  return categoryFor(id).kinds.includes(title.kind)
}

export type LibraryFilter = {
  status: LibraryStatus | null
  tag: string | null
  minRating: number | null
  query: string
}

export function filterTitles(
  titles: LibraryTitle[],
  category: CategoryId,
  filter: LibraryFilter,
): LibraryTitle[] {
  const query = filter.query.trim().toLowerCase()
  return titles.filter((title) => {
    if (!inCategory(title, category)) return false
    if (filter.status !== null && title.status !== filter.status) return false
    if (filter.tag !== null && !title.topics.some((topic) => topic.slug === filter.tag)) {
      return false
    }
    if (filter.minRating !== null && (title.rating ?? 0) < filter.minRating) return false
    if (query === '') return true
    return [title.name, title.creator, title.recommended_by, title.note]
      .concat(title.topics.map((topic) => topic.name))
      .some((field) => field?.toLowerCase().includes(query))
  })
}

/** How a category is laid out: its covers, or a table to compare and edit in. */
export type LibraryLayout = 'covers' | 'list'

const LAYOUT_STORAGE_KEY = 'atlas-library-layout'

/** The layout last used on this device; covers at first. */
export function readLayout(): LibraryLayout {
  try {
    return localStorage.getItem(LAYOUT_STORAGE_KEY) === 'list' ? 'list' : 'covers'
  } catch {
    return 'covers'
  }
}

export function storeLayout(layout: LibraryLayout): void {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, layout)
  } catch {
    // private mode / disabled storage
  }
}

/** The kinds whose pictures are square or wide: whole on a tall cover, they need a backing. */
const NOT_TALL: LibraryKind[] = ['video', 'podcast', 'music']

export function isTall(kind: LibraryKind): boolean {
  return !NOT_TALL.includes(kind)
}

/** Podcasts and music have square covers, so a page of only those uses square frames. */
export function coverFrame(id: CategoryId): 'tall' | 'square' {
  return id === 'podcasts' || id === 'music' ? 'square' : 'tall'
}

export type SortKey = 'name' | 'kind' | 'status' | 'rating' | 'finished_on' | 'created_at'
export type SortDir = 'asc' | 'desc'

const SORT_KEYS: SortKey[] = ['name', 'kind', 'status', 'rating', 'finished_on', 'created_at']

export function parseSortKey(raw: string | null): SortKey {
  return SORT_KEYS.includes(raw as SortKey) ? (raw as SortKey) : 'created_at'
}

export function defaultDir(key: SortKey): SortDir {
  return key === 'name' || key === 'kind' || key === 'status' ? 'asc' : 'desc'
}

function sortValue(title: LibraryTitle, key: SortKey): string | number | null {
  switch (key) {
    case 'name':
      return title.name.toLowerCase()
    case 'kind':
      return KIND_LABEL[title.kind]
    case 'status':
      return STATUS_ORDER[title.status]
    case 'rating':
      return title.rating
    case 'finished_on':
      return title.finished_on
    case 'created_at':
      return title.created_at
  }
}

/** Sorts by one column; empty values always sink to the bottom, ties fall back to name. */
export function sortTitles(titles: LibraryTitle[], key: SortKey, dir: SortDir): LibraryTitle[] {
  const sign = dir === 'asc' ? 1 : -1
  return [...titles].sort((a, b) => {
    const left = sortValue(a, key)
    const right = sortValue(b, key)
    if (left === null && right !== null) return 1
    if (right === null && left !== null) return -1
    if (left !== null && right !== null && left !== right) {
      return (left < right ? -1 : 1) * sign
    }
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  })
}

export function statusCounts(titles: LibraryTitle[]): Record<LibraryStatus, number> {
  const counts: Record<LibraryStatus, number> = {
    queued: 0,
    in_progress: 0,
    done: 0,
    dropped: 0,
  }
  for (const title of titles) counts[title.status] += 1
  return counts
}

export function tagsIn(titles: LibraryTitle[]): { slug: string; name: string }[] {
  const tags = new Map<string, string>()
  for (const title of titles) {
    for (const topic of title.topics) tags.set(topic.slug, topic.name)
  }
  return [...tags.entries()]
    .map(([slug, name]) => ({ slug, name }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** A slug for a new title that does not collide with one already in the library. */
export function uniqueTitleSlug(name: string, kind: LibraryKind, taken: Iterable<string>): string {
  const used = new Set(taken)
  const base = slugify(name)
  if (base === '' || !used.has(base)) return base
  const withKind = `${base}-${kind}`
  if (!used.has(withKind)) return withKind
  let index = 2
  while (used.has(`${withKind}-${index}`)) index += 1
  return `${withKind}-${index}`
}

/** Splits a free-typed tag field ("sci-fi, Space opera") into tag slugs. */
export function parseTags(text: string): string[] {
  const slugs = text
    .split(',')
    .map(slugify)
    .filter((slug) => slug !== '')
  return [...new Set(slugs)]
}

/** How many titles the shelf shows of the wishlist and of the finished ones. */
const SHELF_LIMIT = 12

/** The Library's front page: everything in progress, the newest of the wishlist, and the titles
 * finished last, with how many titles are wished for and done in all. */
export function shelf(titles: LibraryTitle[]) {
  const by = (status: LibraryStatus, key: SortKey) =>
    sortTitles(
      titles.filter((title) => title.status === status),
      key,
      'desc',
    )
  return {
    inProgress: by('in_progress', 'created_at'),
    wishlist: by('queued', 'created_at').slice(0, SHELF_LIMIT),
    finished: by('done', 'finished_on').slice(0, SHELF_LIMIT),
    counts: statusCounts(titles),
  }
}
