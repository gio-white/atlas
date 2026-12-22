import {
  BookOpen,
  Clapperboard,
  Disc3,
  type LucideIcon,
  Podcast,
  Sparkles,
  SquarePlay,
} from 'lucide-react'

import type { LibraryKind, LibraryTitle } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'
import { KIND_LABEL } from '@/lib/library'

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

/** A title's picture, or its kind's icon where it has none. */
function Picture({ title, icon }: { title: LibraryTitle; icon: string }) {
  if (title.image) {
    return (
      <img
        src={title.image}
        alt=""
        loading="lazy"
        decoding="async"
        className="size-full object-cover"
      />
    )
  }
  const Icon = KIND_ICON[title.kind]
  return (
    <span className="flex size-full items-center justify-center bg-raised text-muted">
      <Icon className={icon} aria-hidden />
    </span>
  )
}

export function Thumb({ title }: { title: LibraryTitle }) {
  return (
    <span className="size-10 shrink-0 overflow-hidden rounded-md">
      <Picture title={title} icon="size-4" />
    </span>
  )
}

/** A title on the shelf: its cover, with its name, who made it, and where you are in it. Opens
 * the title. */
export function Cover({ title, onOpen }: { title: LibraryTitle; onOpen: () => void }) {
  const under = [
    title.creator ?? KIND_LABEL[title.kind],
    title.status === 'done' && title.finished_on !== null
      ? shortDateLabel(title.finished_on)
      : title.progress,
  ].filter(Boolean)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full cursor-pointer flex-col gap-2 rounded-2xl text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
    >
      <span className="aspect-[4/5] block w-full overflow-hidden rounded-2xl shadow-[var(--card-shadow)] motion-safe:transition-transform motion-safe:duration-200 group-hover:-translate-y-0.5">
        <Picture title={title} icon="size-8" />
      </span>
      <span className="min-w-0 px-0.5">
        <span className="line-clamp-2 text-sm font-medium text-ink">{title.name}</span>
        <span className="block truncate text-xs text-muted">{under.join(' · ')}</span>
      </span>
    </button>
  )
}
