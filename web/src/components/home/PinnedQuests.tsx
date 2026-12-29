import { ArrowDown, ArrowUp, GripVertical, Map as MapIcon, Target } from 'lucide-react'
import { Reorder, useDragControls, useReducedMotion } from 'motion/react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { type PinnedGoals, pinGoals, type QuestGoal } from '@/lib/api'
import { MAX_PINNED } from '@/lib/pinnedQuests'
import { cn } from '@/lib/utils'

import { GoalLine } from './GoalLine'
import { BlockEmpty, HomeBlock } from './HomeBlock'

/**
 * Home's Quests: the goals you pinned (up to three), a line each with everything at once: how far it
 * is, when it is done at this pace, the road to its date, the hours of six weeks, and the next step
 * (`GoalLine`). **Prioritise** picks and orders the pins.
 */
export function PinnedQuests({
  quests,
  asOf,
  search,
  onChanged,
}: {
  quests: PinnedGoals | null
  asOf: string
  search: string
  onChanged: () => Promise<void> | void
}) {
  const [sorting, setSorting] = useState(false)
  const pinned = quests?.pinned ?? []

  return (
    <HomeBlock
      id="quests"
      title="Quests"
      icon={Target}
      to="/quests"
      control={
        pinned.length > 0 && (
          <>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-pressed={sorting}
              onClick={() => setSorting((on) => !on)}
            >
              {/* Both words keep their room, so the button never changes width. */}
              <span className="grid">
                <span className={cn('col-start-1 row-start-1', sorting && 'invisible')}>
                  Prioritise
                </span>
                <span className={cn('col-start-1 row-start-1', !sorting && 'invisible')}>
                  Ready
                </span>
              </span>
            </Button>
            <Button asChild size="sm" variant="secondary" className="max-sm:hidden">
              <Link to={{ pathname: '/quests', search }}>
                <MapIcon className="size-3.5" aria-hidden />
                Open the map
              </Link>
            </Button>
          </>
        )
      }
      search={search}
      unavailable={quests === null}
    >
      {quests === null ? null : pinned.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <BlockEmpty>No goals yet.</BlockEmpty>
          <Button asChild size="sm" variant="outline">
            <Link to={{ pathname: '/quests', search }}>Add a goal</Link>
          </Button>
        </div>
      ) : sorting ? (
        <Prioritise quests={quests} onChanged={onChanged} />
      ) : (
        <div className="@container flex flex-1 flex-col">
          <ol aria-label="Pinned goals" className="grid flex-1 gap-2">
            {pinned.map((item) => (
              <GoalLine
                key={item.goal.id}
                pinned={item}
                asOf={asOf}
                search={search}
                onChanged={onChanged}
              />
            ))}
          </ol>
        </div>
      )}
    </HomeBlock>
  )
}

/** Which goals are on Home, and in which order. Each change is saved as you make it. */
export function Prioritise({
  quests,
  onChanged,
}: {
  quests: PinnedGoals
  onChanged: () => Promise<void> | void
}) {
  // What you last chose shows at once; the server's answer follows.
  const [pins, setPins] = useState<QuestGoal[]>(() => quests.pinned.map((item) => item.goal))
  const [failed, setFailed] = useState(false)
  const all = [...quests.pinned.map((item) => item.goal), ...quests.others]
  const rest = all.filter((goal) => !pins.some((pin) => pin.id === goal.id))

  async function save(next: QuestGoal[]) {
    const before = pins
    setPins(next)
    setFailed(false)
    try {
      await pinGoals(next.map((goal) => goal.id))
      await onChanged()
    } catch {
      setPins(before)
      setFailed(true)
    }
  }
  const swap = (from: number, to: number) => {
    const next = [...pins]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    void save(next)
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Up to three goals show on Home, the first one on top. Drag them or use the arrows.
      </p>
      <Reorder.Group
        axis="y"
        values={pins}
        onReorder={setPins}
        className="flex flex-col gap-2"
        aria-label="Pinned goals"
      >
        {pins.map((goal, index) => (
          <PinRow
            key={goal.id}
            goal={goal}
            index={index}
            count={pins.length}
            onMove={swap}
            onDropped={() => void save(pins)}
            onUnpin={() => void save(pins.filter((pin) => pin.id !== goal.id))}
          />
        ))}
      </Reorder.Group>
      {rest.length > 0 && (
        <ul aria-label="Other goals" className="flex flex-col gap-1">
          {rest.map((goal) => (
            <li key={goal.id} className="flex min-h-11 items-center gap-3 pr-2 pl-4">
              <span className="min-w-0 flex-1 truncate text-sm text-muted">{goal.title}</span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={pins.length >= MAX_PINNED}
                aria-label={`Pin ${goal.title}`}
                title={pins.length >= MAX_PINNED ? 'Unpin one first' : undefined}
                onClick={() => void save([...pins, goal])}
              >
                Pin
              </Button>
            </li>
          ))}
        </ul>
      )}
      {failed && (
        <p role="alert" className="text-sm text-bad">
          Couldn’t save the order. Try again.
        </p>
      )}
    </div>
  )
}

const ARROW =
  'rounded-full flex size-9 shrink-0 items-center justify-center text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-30'

function PinRow({
  goal,
  index,
  count,
  onMove,
  onDropped,
  onUnpin,
}: {
  goal: QuestGoal
  index: number
  count: number
  onMove: (from: number, to: number) => void
  onDropped: () => void
  onUnpin: () => void
}) {
  const controls = useDragControls()
  const reduced = useReducedMotion() === true
  return (
    <Reorder.Item
      value={goal}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDropped}
      whileDrag={reduced ? undefined : { scale: 1.02 }}
      transition={reduced ? { duration: 0 } : undefined}
      className="quest-pin-row"
    >
      <span
        aria-hidden
        title="Drag to reorder"
        onPointerDown={(event) => controls.start(event)}
        className="flex h-11 w-6 cursor-grab touch-none items-center justify-center text-muted active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </span>
      <span className="quest-rank">{index + 1}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{goal.title}</span>
      <button
        type="button"
        className={ARROW}
        disabled={index === 0}
        aria-label={`Move ${goal.title} up`}
        onClick={() => onMove(index, index - 1)}
      >
        <ArrowUp className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        className={ARROW}
        disabled={index === count - 1}
        aria-label={`Move ${goal.title} down`}
        onClick={() => onMove(index, index + 1)}
      >
        <ArrowDown className="size-4" aria-hidden />
      </button>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={count === 1}
        title={count === 1 ? 'One goal always shows' : undefined}
        aria-label={`Unpin ${goal.title}`}
        onClick={onUnpin}
      >
        Unpin
      </Button>
    </Reorder.Item>
  )
}
