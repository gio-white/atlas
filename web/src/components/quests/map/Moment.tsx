import { Check, X } from 'lucide-react'
import { useEffect } from 'react'

import { Glass } from '@/components/glass/Glass'
import { Button } from '@/components/ui/button'
import { lineage, type MapNode, type News } from '@/lib/questMap'
import { KIND_LABELS, progressLabel } from '@/lib/quests'

/** How long "Milestone reached" stays. An offer to finish something waits until you answer it. */
const STAY_MS = 7000

/**
 * A short card over the map when a milestone, goal, or ambition is reached, or when its last open
 * part was just finished and it can be. It lies over the map, so nothing moves.
 */
export function Moment({
  news,
  onFinish,
  onClose,
}: {
  news: News
  onFinish: (node: MapNode) => void
  onClose: () => void
}) {
  const reached = news.done.findLast((node) => node.kind !== 'task') ?? null
  const passing = reached !== null

  useEffect(() => {
    if (!passing) return
    const timer = setTimeout(onClose, STAY_MS)
    return () => clearTimeout(timer)
  }, [passing, onClose])

  const node = reached ?? news.ready
  if (node === null || node.kind === 'own') return null
  const level = KIND_LABELS[node.kind]
  const above = lineage(node)[1]
  return (
    <Glass variant="panel" radius={24} role="status" className="map-moment" data-kind={node.kind}>
      <span className="map-moment-bead" data-reached={passing || undefined}>
        <Check aria-hidden strokeWidth={3} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-accent">
          {passing ? `${level} reached` : 'Everything here is done'}
        </p>
        <p className="line-clamp-2 font-display text-base leading-snug font-semibold text-ink">
          {node.title}
        </p>
        {passing && above !== undefined && above.progress !== null && (
          <p className="truncate text-xs text-muted">
            {above.title} is at {progressLabel(above.progress)}
          </p>
        )}
      </div>
      {!passing && (
        <Button type="button" size="sm" onClick={() => onFinish(node)}>
          {node.kind === 'milestone' ? 'Mark it reached' : `Complete ${level.toLowerCase()}`}
        </Button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        className="rounded-full inline-flex size-8 shrink-0 items-center justify-center text-muted hover:bg-raised hover:text-ink"
        onClick={onClose}
      >
        <X className="size-4" aria-hidden />
      </button>
    </Glass>
  )
}
