import {
  Bookmark,
  Check,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDot,
  Compass,
  Diamond,
  Flag,
  type LucideIcon,
  Scroll,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import type { ItemRef, QuestKind, QuestStatus } from '@/lib/api'
import { itemHref, KIND_LABELS, NOT_BROKEN_DOWN, progressLabel } from '@/lib/quests'
import { cn } from '@/lib/utils'

/** Levels are told apart by icon and shape (plan §6 visual direction), and each has a tone. */
export const LEVEL_ICONS: Record<QuestKind, LucideIcon> = {
  ambition: Compass,
  goal: Flag,
  milestone: Diamond,
  chapter: Bookmark,
  side_quest: Scroll,
  task: Circle,
}

/** Each level's tone (`--level-*` in index.css): text, soft fill, ring, and solid fill. */
export const LEVEL_TONES: Record<
  QuestKind,
  { text: string; soft: string; ring: string; solid: string; stroke: string }
> = {
  ambition: {
    text: 'text-level-ambition',
    soft: 'bg-level-ambition/12',
    ring: 'ring-level-ambition/40',
    solid: 'bg-level-ambition',
    stroke: 'stroke-level-ambition',
  },
  goal: {
    text: 'text-level-goal',
    soft: 'bg-level-goal/12',
    ring: 'ring-level-goal/40',
    solid: 'bg-level-goal',
    stroke: 'stroke-level-goal',
  },
  milestone: {
    text: 'text-level-milestone',
    soft: 'bg-level-milestone/12',
    ring: 'ring-level-milestone/40',
    solid: 'bg-level-milestone',
    stroke: 'stroke-level-milestone',
  },
  chapter: {
    text: 'text-level-chapter',
    soft: 'bg-level-chapter/12',
    ring: 'ring-level-chapter/40',
    solid: 'bg-level-chapter',
    stroke: 'stroke-level-chapter',
  },
  side_quest: {
    text: 'text-level-side-quest',
    soft: 'bg-level-side-quest/12',
    ring: 'ring-level-side-quest/40',
    solid: 'bg-level-side-quest',
    stroke: 'stroke-level-side-quest',
  },
  task: {
    text: 'text-level-task',
    soft: 'bg-level-task/12',
    ring: 'ring-level-task/40',
    solid: 'bg-level-task',
    stroke: 'stroke-level-task',
  },
}

/** The level's name on a chip in its tone, with its icon: "◇ MILESTONE". */
export function LevelTag({ kind, className }: { kind: QuestKind; className?: string }) {
  const tone = LEVEL_TONES[kind]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap uppercase',
        tone.soft,
        tone.text,
        className,
      )}
    >
      <LevelIcon kind={kind} className="size-3" />
      {KIND_LABELS[kind]}
    </span>
  )
}

/**
 * The levels above an item as chips in their tones, each linking to its page: the tags that
 * say where something sits ("◎ Become a better engineer › ⚑ Land a job").
 */
export function ParentTags({ path, className }: { path: ItemRef[]; className?: string }) {
  if (path.length === 0) return null
  return (
    <ol aria-label="Belongs to" className={cn('flex flex-wrap items-center gap-1', className)}>
      {path.map((ref, index) => {
        const href = itemHref(ref, path.slice(0, index))
        const chip = (
          <>
            <LevelIcon kind={ref.kind} className="size-3" />
            <span className="sr-only">{KIND_LABELS[ref.kind]}: </span>
            <span className="max-w-48 truncate">{ref.title}</span>
          </>
        )
        const chipClass = cn(
          'inline-flex min-h-6 items-center gap-1 rounded-full px-2 text-xs ring-1 ring-inset',
          LEVEL_TONES[ref.kind].ring,
          'bg-[var(--glass-inset)] text-ink',
        )
        return (
          <li key={`${ref.kind}-${ref.id}`} className="inline-flex items-center gap-1">
            {index > 0 && <ChevronRight className="size-3 text-muted" aria-hidden />}
            {href === null ? (
              <span className={chipClass}>{chip}</span>
            ) : (
              <Link to={href} className={cn(chipClass, 'hover:bg-[var(--glass-fill-hover)]')}>
                {chip}
              </Link>
            )}
          </li>
        )
      })}
    </ol>
  )
}

export function LevelIcon({
  kind,
  className,
  label = false,
}: {
  kind: QuestKind
  className?: string
  /** Announce the level to screen readers (when the icon is the only level cue). */
  label?: boolean
}) {
  const Icon = LEVEL_ICONS[kind]
  return (
    <Icon
      className={cn('size-4 shrink-0', LEVEL_TONES[kind].text, className)}
      aria-hidden={!label}
      aria-label={label ? KIND_LABELS[kind] : undefined}
      role={label ? 'img' : undefined}
    />
  )
}

/**
 * Progress ring for cards. A null value is drawn as a dashed ring: nothing to measure yet. A
 * completed item keeps its real progress and gets a check badge, so a goal completed with open
 * tasks never reads 100%.
 */
export function QuestRing({
  value,
  completed = false,
  openItems = false,
  size = 56,
  kind,
}: {
  value: number | null
  completed?: boolean
  /** Completed by hand with items still open: the badge says so. */
  openItems?: boolean
  size?: number
  /** Draw the progress in this level's tone; the accent without one. */
  kind?: QuestKind
}) {
  const radius = 20
  const circumference = 2 * Math.PI * radius
  const fraction = value === null ? 0 : Math.min(1, Math.max(0, value))
  const label = completed
    ? `Completed${value === null ? '' : `, ${progressLabel(value)} of its tasks done`}`
    : value === null
      ? NOT_BROKEN_DOWN
      : `${progressLabel(value)} done`
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg
        viewBox="0 0 48 48"
        width={size}
        height={size}
        className="-rotate-90"
        role="img"
        aria-label={label}
      >
        <circle
          cx="24"
          cy="24"
          r={radius}
          fill="none"
          strokeWidth="4"
          className="stroke-raised"
          strokeDasharray={value === null ? '3 4' : undefined}
        />
        {value !== null && (
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - fraction)}
            className={cn(
              'motion-safe:transition-[stroke-dashoffset] motion-safe:duration-300 motion-safe:ease-soft',
              completed
                ? 'stroke-good'
                : kind === undefined
                  ? 'stroke-accent'
                  : LEVEL_TONES[kind].stroke,
            )}
          />
        )}
      </svg>
      <span
        className="absolute inset-0 flex items-center justify-center text-xs font-semibold tabular-nums text-ink"
        aria-hidden
      >
        {value === null ? '—' : progressLabel(value)}
      </span>
      {completed && (
        <span
          aria-hidden
          title={openItems ? 'Completed with open items' : 'Completed'}
          className="absolute -right-0.5 -bottom-0.5 inline-flex size-[38%] max-h-6 max-w-6 min-h-4 min-w-4 items-center justify-center rounded-full bg-good text-white ring-2 ring-[var(--color-surface)]"
        >
          <Check className="size-[70%]" strokeWidth={3} />
        </span>
      )}
    </div>
  )
}

/** Thin progress bar for rows. */
export function QuestBar({
  value,
  completed = false,
  className,
  kind,
}: {
  value: number | null
  completed?: boolean
  className?: string
  /** Fill in this level's tone; the accent without one. */
  kind?: QuestKind
}) {
  const pct = value === null ? 0 : Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div
      className={cn('h-1 overflow-hidden rounded-full bg-raised', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : pct}
      aria-valuetext={progressLabel(value)}
    >
      <div
        className={cn(
          'h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-soft',
          completed ? 'bg-good' : kind === undefined ? 'bg-accent' : LEVEL_TONES[kind].solid,
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

/** Status chip for containers, with the override note when completed with open items. */
export function StatusChip({
  status,
  openItems = false,
  openCount,
}: {
  status: QuestStatus
  openItems?: boolean
  /** How many items are still open, for "Done · 2 items left open". */
  openCount?: number
}) {
  if (status === 'archived') return <Chip tone="muted">Archived</Chip>
  if (status === 'completed') {
    const left =
      openCount === undefined || openCount === 0
        ? 'open items'
        : `${openCount} ${openCount === 1 ? 'item' : 'items'} left open`
    return (
      <Chip tone="good">
        <CircleCheck className="size-3" aria-hidden />
        {openItems ? `Done · ${left}` : 'Done'}
      </Chip>
    )
  }
  return (
    <Chip tone="accent">
      <CircleDot className="size-3" aria-hidden />
      Active
    </Chip>
  )
}

export function Chip({
  tone = 'muted',
  children,
  className,
}: {
  tone?: 'muted' | 'accent' | 'good' | 'warn'
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        tone === 'muted' && 'bg-raised text-muted',
        tone === 'accent' && 'bg-accent/12 text-accent',
        tone === 'good' && 'bg-good/12 text-good',
        tone === 'warn' && 'bg-warn/15 text-warn',
        className,
      )}
    >
      {children}
    </span>
  )
}

/**
 * Where you are: the root tab, then the levels above as chips in their tones (`ParentTags`),
 * then the item itself. Each step links to its page.
 */
export function QuestBreadcrumb({
  root,
  path,
  current,
}: {
  root: { label: string; to: string }
  path: ItemRef[]
  current: string
}) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-muted">
      <ol className="flex flex-wrap items-center gap-1">
        <li>
          <Link to={root.to} className="rounded-full px-1 hover:text-ink">
            {root.label}
          </Link>
        </li>
        {path.length > 0 && (
          <li className="inline-flex items-center gap-1">
            <ChevronRight className="size-3.5" aria-hidden />
            <ParentTags path={path} />
          </li>
        )}
        <li aria-current="page" className="inline-flex items-center gap-1 font-medium text-ink">
          <ChevronRight className="size-3.5 text-muted" aria-hidden />
          <span className="max-w-64 truncate">{current}</span>
        </li>
      </ol>
    </nav>
  )
}
