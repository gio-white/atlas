import {
  BookOpen,
  Clapperboard,
  Disc3,
  type LucideIcon,
  Podcast,
  Sparkles,
  SquarePlay,
  Star,
} from 'lucide-react'
import type { ReactNode } from 'react'

import { Card } from '@/components/ui/card'
import type { LibraryKind, LibraryTitle } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'
import { isTall, KIND_LABEL, STATUS_LABEL } from '@/lib/library'
import { cn } from '@/lib/utils'

const KIND_ICON: Record<LibraryKind, LucideIcon> = {
  film: Clapperboard,
  series: Clapperboard,
  anime: Clapperboard,
  video: SquarePlay,
  book: BookOpen,
  podcast: Podcast,
  music: Disc3,
  other: Sparkles,
}

type Frame = 'tall' | 'square'

/** A title's picture, or its kind's icon where it has none. In a tall frame a square or wide
 * picture is shown whole, over a blurred copy of itself. */
function Picture({
  title,
  icon,
  frame = 'square',
}: {
  title: LibraryTitle
  icon: string
  frame?: Frame
}) {
  if (title.image) {
    const whole = frame === 'tall' && !isTall(title.kind)
    return (
      <>
        {whole && (
          <img
            src={title.image}
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full scale-125 object-cover opacity-60 blur-xl"
          />
        )}
        <img
          src={title.image}
          alt=""
          loading="lazy"
          decoding="async"
          className={cn('relative size-full', whole ? 'object-contain' : 'object-cover')}
        />
      </>
    )
  }
  const Icon = KIND_ICON[title.kind]
  return (
    <span className="no-cover flex size-full items-center justify-center text-[var(--pill-ink)]">
      <Icon className={icon} strokeWidth={1.5} aria-hidden />
    </span>
  )
}

/** The small picture of a list row. */
export function Thumb({ title }: { title: LibraryTitle }) {
  return (
    <span className="relative block size-10 shrink-0 overflow-hidden rounded-lg">
      <Picture title={title} icon="size-4" />
    </span>
  )
}

/** A title's picture at its full shape, as wide as its box. */
export function CoverPicture({
  title,
  frame = 'tall',
  className,
}: {
  title: LibraryTitle
  frame?: Frame
  className?: string
}) {
  return (
    <span
      className={cn(
        'relative isolate block w-full overflow-hidden rounded-2xl shadow-[var(--card-shadow)]',
        frame === 'square' ? 'aspect-square' : 'aspect-[2/3]',
        className,
      )}
    >
      <Picture title={title} icon="size-8" frame={frame} />
    </span>
  )
}

/** Where you are with a title: your bookmark, the day you finished it and its rating, or its
 * status. */
function Standing({ title }: { title: LibraryTitle }) {
  if (title.status === 'done') {
    return (
      <span className="flex items-center gap-1.5">
        {title.finished_on === null ? STATUS_LABEL.done : shortDateLabel(title.finished_on)}
        {title.rating !== null && (
          <span className="inline-flex items-center gap-0.5 text-accent">
            <Star className="size-3 fill-current" aria-hidden />
            <span className="sr-only">Rated </span>
            {title.rating}
          </span>
        )}
      </span>
    )
  }
  if (title.status === 'in_progress' && title.progress) {
    return <span className="block truncate text-accent">{title.progress}</span>
  }
  return <span className="block truncate">{STATUS_LABEL[title.status]}</span>
}

/** A title as its cover, with its name, who made it, and where you are with it. Opens the title. */
function Cover({
  title,
  frame,
  standing,
  onOpen,
}: {
  title: LibraryTitle
  frame: Frame
  standing: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={title.name}
      className="group flex w-full cursor-pointer flex-col gap-2 rounded-2xl text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
    >
      <CoverPicture
        title={title}
        frame={frame}
        className="motion-safe:transition-transform group-hover:-translate-y-0.5"
      />
      <span className="block w-full min-w-0 px-0.5">
        <span className="line-clamp-2 text-sm font-medium text-ink sm:line-clamp-1">
          {title.name}
        </span>
        <span className="block truncate text-xs text-muted">
          {title.creator ?? KIND_LABEL[title.kind]}
        </span>
        {standing && (
          <span className="block text-xs text-muted tabular-nums">
            <Standing title={title} />
          </span>
        )}
      </span>
    </button>
  )
}

/** Covers on one glass card, under a heading when they have one. */
export function CoverCard({
  id,
  heading,
  action,
  titles,
  frame = 'tall',
  standing = true,
  onOpen,
}: {
  id?: string
  heading?: string
  /** Beside the heading: a link to all of them. */
  action?: ReactNode
  titles: LibraryTitle[]
  frame?: Frame
  /** Leave out the last line where every title would say the same. */
  standing?: boolean
  onOpen: (title: LibraryTitle) => void
}) {
  return (
    <Card className="p-4">
      <section aria-labelledby={heading === undefined ? undefined : id}>
        {heading !== undefined && (
          <div className="mb-3 flex min-h-8 items-center justify-between gap-3 pl-1">
            <h2 id={id} className="text-base font-semibold tracking-tight text-ink">
              {heading}
            </h2>
            {action}
          </div>
        )}
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] sm:gap-x-4">
          {titles.map((title) => (
            <li key={title.slug} className="min-w-0">
              <Cover title={title} frame={frame} standing={standing} onOpen={() => onOpen(title)} />
            </li>
          ))}
        </ul>
      </section>
    </Card>
  )
}

/** Something you are in the middle of: its cover beside its name, with your bookmark large. */
export function ProgressCard({ title, onOpen }: { title: LibraryTitle; onOpen: () => void }) {
  return (
    <Card className="p-0">
      <button
        type="button"
        onClick={onOpen}
        className="group flex w-full cursor-pointer items-stretch gap-4 rounded-card p-4 text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      >
        <span className="block w-24 shrink-0">
          <CoverPicture
            title={title}
            className="motion-safe:transition-transform group-hover:-translate-y-0.5"
          />
        </span>
        <span className="flex min-w-0 flex-1 flex-col py-1">
          <span className="text-xs text-muted">{KIND_LABEL[title.kind]}</span>
          <span className="line-clamp-2 font-display text-base font-semibold text-ink">
            {title.name}
          </span>
          <span className="truncate text-xs text-muted">{title.creator}</span>
          <span className="mt-auto truncate font-display text-xl font-semibold text-accent tabular-nums">
            {title.progress ?? ''}
          </span>
          <span className="truncate text-xs text-muted">
            {title.started_on === null
              ? 'In progress'
              : `Started ${shortDateLabel(title.started_on)}`}
          </span>
        </span>
      </button>
    </Card>
  )
}
