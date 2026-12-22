import { ChevronDown, Maximize, Minus, Plus } from 'lucide-react'
import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import {
  type Detail,
  follow,
  goalInView,
  isDraft,
  layoutMap,
  lineage,
  type MapNode,
  modeOf,
  type News,
  type Place,
  type Shown,
  shownChildren,
  streamPath,
  streamWidth,
  warmthOf,
  withUnder,
} from '@/lib/questMap'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'

import { celebrate } from './effects'
import { NodeDot, NodeFacts, nodeName, Pieces, Pips, TickButton } from './MapParts'

/** How long branches take to glide to a new place. */
const GLIDE_MS = 420
/** Room left of the map for the strip of goals, and right of it. */
const SIDE = { left: 44, right: 20 }
/** Room under the last branch, so it clears the zoom buttons. */
const FOOT = 72
const ZOOM = { min: 0.6, max: 2 }

type MapProps = {
  root: MapNode
  detail: Detail
  selected: MapNode | null
  /** What was just finished, to celebrate it once. */
  news: News | null
  onSelect: (node: MapNode | null) => void
  onToggle: (node: MapNode) => void
  onTick: (node: MapNode) => void
}

/**
 * The ambition map on a computer: tasks run into milestones, those into goals, and all of them
 * into the ambition on the right. React draws the items; where they sit is set by hand once per
 * frame, so branches can glide when they open and cards can follow the scroll (`follow`).
 */
export function StreamMap({ root, detail, selected, news, onSelect, onToggle, onTick }: MapProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const strip = useRef<HTMLElement>(null)
  const still = useMediaQuery('(prefers-reduced-motion: reduce)')

  useLayoutEffect(() => {
    const box = scroller.current
    if (box === null) return
    const read = () => setSize({ width: box.clientWidth, height: box.clientHeight })
    read()
    const watch = new ResizeObserver(read)
    watch.observe(box)
    return () => watch.disconnect()
  }, [])

  const room = size.width - SIDE.left - SIDE.right
  const layout = useMemo(() => layoutMap(root, detail, room), [root, detail, room])
  const scale = Math.max(0.84, Math.min(1.12, room / layout.width)) * zoom
  const view = useMemo(
    () => ({
      scale,
      x: SIDE.left + Math.max(0, (room - layout.width * scale) / 2),
      y: Math.max(14, (size.height - layout.height * scale) / 2),
    }),
    [scale, room, layout, size.height],
  )
  const tall = layout.height * scale + FOOT > size.height

  const boxes = useRef(new Map<string, HTMLElement>())
  const lines = useRef(new Map<string, SVGGElement>())
  /** Where everything is drawn now, where it was when the glide started, and where it goes. */
  const drawn = useRef(new Map<string, { x: number; y: number }>())
  const from = useRef(new Map<string, { x: number; y: number }>())
  const goal = useRef(new Map<string, Place>())
  const live = useRef({ layout, view, height: size.height, mix: 1 })
  /** The branch just opened or folded: its card stays where it was on screen. */
  const held = useRef<{ key: string; y: number } | null>(null)
  const glide = useRef(0)

  /** The part of the map on screen, in map units. */
  const seen = useCallback(() => {
    const { view, height } = live.current
    const top = ((scroller.current?.scrollTop ?? 0) - view.y) / view.scale
    return { top, bottom: top + (height - FOOT + 8) / view.scale }
  }, [])

  /** Moves the cards of long branches along with the scroll; everything else keeps its place. */
  const aim = useCallback(() => {
    const { layout } = live.current
    const { top, bottom } = seen()
    if (bottom <= top) return
    for (const [key, branch] of layout.branches) {
      const place = layout.places.get(key)
      if (place !== undefined) goal.current.set(key, { ...place, y: follow(branch, top, bottom) })
    }
  }, [seen])

  const frame = useCallback(() => {
    const { layout, mix } = live.current
    const moved = new Set<string>()
    for (const { key } of layout.nodes) {
      const to = goal.current.get(key)
      const box = boxes.current.get(key)
      if (to === undefined || box === undefined) continue
      const start = from.current.get(key) ?? to
      const x = start.x + (to.x - start.x) * mix
      const y = start.y + (to.y - start.y) * mix
      const was = drawn.current.get(key)
      if (was !== undefined && was.x === x && was.y === y && box.style.transform !== '') continue
      drawn.current.set(key, { x, y })
      box.style.transform = `translate(${x}px, ${y}px)`
      moved.add(key)
    }
    for (const node of layout.nodes) {
      const parent = node.parent
      if (parent === null) continue
      const line = lines.current.get(node.key)
      if (line === undefined) continue
      // A line that has just been lit has no shape yet.
      const drawnLine = line.lastElementChild?.hasAttribute('d') ?? true
      if (drawnLine && !moved.has(node.key) && !moved.has(parent.key)) continue
      const a = drawn.current.get(node.key)
      const b = drawn.current.get(parent.key)
      const w = goal.current.get(node.key)?.w
      if (a === undefined || b === undefined || w === undefined) continue
      const d = streamPath(node, { ...a, w }, { ...b, w: 0 })
      for (const path of line.children) path.setAttribute('d', d)
    }
  }, [])

  const readGoal = useCallback(() => {
    const box = scroller.current
    if (box === null) return
    const { layout } = live.current
    const end = Math.max(1, box.scrollHeight - box.clientHeight)
    const current = goalInView(layout, seen(), box.scrollTop / end)
    // Set by hand like the rest of what follows the scroll: drawing 400 tasks again would stutter.
    for (const piece of strip.current?.children ?? []) {
      if (piece.getAttribute('data-goal') === current) piece.setAttribute('aria-current', 'true')
      else piece.removeAttribute('aria-current')
    }
  }, [seen])

  useLayoutEffect(() => {
    const box = scroller.current
    if (box === null || size.width === 0) return
    const first = drawn.current.size === 0
    const before = { view: live.current.view, scroll: box.scrollTop }
    const zoomed = before.view.scale !== view.scale
    live.current = { layout, view, height: size.height, mix: 1 }
    const hold = held.current
    held.current = null
    goal.current = new Map(layout.places)
    aim()
    // The card follows the scroll that should keep it still, so this takes a few steps to settle.
    for (let turn = 0; hold !== null && turn < 8; turn++) {
      const place = goal.current.get(hold.key)
      if (place === undefined) break
      const off = place.y * view.scale + view.y - box.scrollTop - hold.y
      if (Math.abs(off) < 1) break
      box.scrollTop += off
      aim()
    }
    // Everything starts from where it was on screen, however far the map has scrolled since.
    const shift = (before.view.y - before.scroll - (view.y - box.scrollTop)) / view.scale
    // What is new grows out of the branch it belongs to; what is gone is forgotten.
    const starts = new Map<string, { x: number; y: number }>()
    for (const node of layout.nodes) {
      const to = goal.current.get(node.key)
      if (to === undefined) continue
      const own = drawn.current.get(node.key)
      const up = node.parent === null ? undefined : drawn.current.get(node.parent.key)
      const at = own ?? (up === undefined ? to : { x: Math.min(up.x, to.x + 40), y: up.y })
      starts.set(node.key, at === to ? to : { x: at.x, y: at.y + shift })
    }
    for (const key of [...drawn.current.keys()])
      if (!starts.has(key)) {
        drawn.current.delete(key)
      }
    from.current = starts
    cancelAnimationFrame(glide.current)
    readGoal()
    if (first || still || zoomed) {
      from.current = new Map()
      frame()
      return
    }
    const began = performance.now()
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - began) / GLIDE_MS))
      live.current.mix = 1 - (1 - t) ** 4
      frame()
      if (t < 1) glide.current = requestAnimationFrame(step)
      else from.current = new Map()
    }
    step(began)
  }, [layout, view, size, still, aim, frame, readGoal])
  useEffect(() => () => cancelAnimationFrame(glide.current), [])

  const waiting = useRef(false)
  function onScroll() {
    if (waiting.current) return
    waiting.current = true
    requestAnimationFrame(() => {
      waiting.current = false
      aim()
      frame()
      readGoal()
    })
  }

  const scrollTo = useCallback(
    (top: number) => scroller.current?.scrollTo({ top, behavior: still ? 'auto' : 'smooth' }),
    [still],
  )

  /** Brings a branch into view: all of it when it fits, else its start. */
  const show = useCallback(
    (key: string) => {
      const { layout, view, height } = live.current
      const branch = layout.branches.get(key)
      const place = layout.places.get(key)
      if (place === undefined) return
      const room = height - FOOT
      const [top, bottom] =
        branch === undefined ? [place.y - 20, place.y + 20] : [branch.top, branch.bottom]
      const fits = (bottom - top) * view.scale <= room
      const middle = ((top + bottom) / 2) * view.scale + view.y - room / 2
      scrollTo(fits ? middle : top * view.scale + view.y - 16)
    },
    [scrollTo],
  )

  // Choosing an item never moves the map, unless the item is off screen.
  const chosen = selected?.key
  useEffect(() => {
    if (chosen === undefined || size.height === 0) return
    const { layout, view, height } = live.current
    const branch = layout.branches.get(chosen)
    const place = layout.places.get(chosen)
    const node = layout.nodes.find((item) => item.key === chosen)
    if (place === undefined || node === undefined || node.parent === null) return
    const middle = branch === undefined ? place.y : (branch.top + branch.bottom) / 2
    const top = scroller.current?.scrollTop ?? 0
    const half = branch === undefined ? 0 : ((branch.bottom - branch.top) * view.scale) / 2
    const at = middle * view.scale + view.y - top
    if (at + half > 60 && at - half < height - FOOT - 40) return
    show(chosen)
  }, [chosen, size.height, show])

  const sky = useRef<SVGGElement>(null)
  useEffect(() => {
    if (news === null || still) return
    return celebrate(news.done, {
      // A task that folded away as it was finished leaves along its milestone's dotted line.
      line: (node) =>
        (
          lines.current.get(node.key) ?? lines.current.get(`more-${node.parent?.key}`)
        )?.querySelector('path') ?? null,
      dot: (node) => boxes.current.get(node.key)?.querySelector('.map-dot') ?? null,
      sky: sky.current,
    })
  }, [news, still])

  function toggle(node: MapNode) {
    const box = scroller.current
    const at = drawn.current.get(node.key)
    if (box !== null && at !== undefined)
      held.current = { key: node.key, y: at.y * view.scale + view.y - box.scrollTop }
    onToggle(node)
  }

  function zoomBy(factor: number, at?: { x: number; y: number }) {
    const box = scroller.current
    if (box === null) return
    const next = Math.max(ZOOM.min, Math.min(ZOOM.max, zoom * factor))
    const point = at ?? { x: size.width / 2, y: size.height / 2 }
    const ratio = next / zoom
    const left = (box.scrollLeft + point.x - view.x) * ratio + view.x - point.x
    const top = (box.scrollTop + point.y - view.y) * ratio + view.y - point.y
    setZoom(next)
    requestAnimationFrame(() => box.scrollTo({ left, top }))
  }

  // Ctrl or a pinch zooms; the browser would zoom the page, so this listener can't be passive.
  const zoomRef = useRef(zoomBy)
  zoomRef.current = zoomBy
  useEffect(() => {
    const box = scroller.current
    if (box === null) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const rect = box.getBoundingClientRect()
      zoomRef.current(Math.exp(-event.deltaY * 0.008), {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      })
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
  }, [])

  // Dragging the empty map with a mouse moves it, like a sheet of paper.
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(
    null,
  )
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.pointerType !== 'mouse') return
    if (event.target instanceof Element && event.target.closest('button') !== null) return
    const box = event.currentTarget
    // On the scrollbar.
    if (event.nativeEvent.offsetX > box.clientWidth && event.target === box) return
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      left: box.scrollLeft,
      top: box.scrollTop,
      moved: false,
    }
    box.setPointerCapture(event.pointerId)
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (start === null) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!start.moved && Math.hypot(dx, dy) < 5) return
    start.moved = true
    event.currentTarget.scrollTo(start.left - dx, start.top - dy)
  }
  function onPointerUp() {
    if (drag.current?.moved === false) onSelect(null)
    drag.current = null
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!event.key.startsWith('Arrow') || !(event.target instanceof HTMLElement)) return
    const key = event.target.dataset.face
    const node = layout.nodes.find((item) => item.key === key)
    if (node === undefined || node.kind === 'more') return
    const to = neighbour(node, event.key, detail)
    event.preventDefault()
    if (to === null) return
    onSelect(to)
    boxes.current
      .get(to.key)
      ?.querySelector<HTMLElement>('[data-face]')
      ?.focus({ preventScroll: true })
  }

  // The chosen branch stays bright, up to the ambition and down to its tasks; the rest steps back.
  const near = useMemo(() => {
    if (selected === null || selected.parent === null) return null
    const keys = [...lineage(selected), ...withUnder(selected)].map((node) => node.key)
    return new Set([...keys, ...keys.map((key) => `more-${key}`)])
  }, [selected])
  const far = (key: string) => (near !== null && !near.has(key) ? '' : undefined)

  const goals = layout.nodes.filter((node) => node.kind === 'goal')
  const nextKey = root.next

  return (
    <div className="map-area">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the buttons inside, and dragging the empty part only scrolls */}
      <div
        ref={scroller}
        className="map-scroll"
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null
        }}
        onKeyDown={onKeyDown}
      >
        <div
          aria-hidden
          style={{
            width: view.x + layout.width * scale + SIDE.right,
            height: Math.max(view.y + layout.height * scale + FOOT, 1),
          }}
        />
        <div
          className="map-stage"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${scale})` }}
        >
          <svg className="map-lines" aria-hidden="true" width={layout.width} height={layout.height}>
            {layout.nodes.map((node) =>
              node.parent === null || node.parent.kind === 'own' ? null : (
                <Stream
                  key={node.key}
                  node={node}
                  root={root}
                  far={far(node.key)}
                  lines={lines.current}
                />
              ),
            )}
            <g ref={sky} />
          </svg>
          {layout.nodes.map((node) => (
            <div
              key={node.key}
              ref={(box) => {
                if (box === null) boxes.current.delete(node.key)
                else boxes.current.set(node.key, box)
              }}
              className="map-node"
              data-kind={node.kind}
              data-state={node.kind === 'more' ? undefined : node.state}
              data-far={far(node.key)}
              data-warmth={warmthOf(node.kind === 'more' ? node.parent : node) ?? undefined}
              data-next={node.key === nextKey ? '' : undefined}
              data-selected={node.key === chosen ? '' : undefined}
              data-draft={isDraft(node.kind === 'more' ? node.parent : node) ? '' : undefined}
              style={{ width: layout.places.get(node.key)?.w }}
            >
              <NodeFace
                node={node}
                detail={detail}
                next={node.key === nextKey}
                selected={node.key === chosen}
                onSelect={onSelect}
                onToggle={toggle}
                onTick={onTick}
              />
            </div>
          ))}
        </div>
      </div>
      <nav
        ref={strip}
        className={cn('map-strip', (!tall || goals.length < 2) && 'invisible')}
        aria-label="Goals on this map"
      >
        {goals.map((node) => {
          const branch = layout.branches.get(node.key)
          return (
            <button
              key={node.key}
              type="button"
              aria-label={`Go to ${node.title}`}
              data-goal={node.key}
              style={{ flexGrow: branch === undefined ? 1 : branch.bottom - branch.top }}
              onClick={() => show(node.key)}
            >
              <i>
                <i style={{ height: `${(node.progress ?? 0) * 100}%` }} />
              </i>
              <span className="map-strip-name">{node.title}</span>
            </button>
          )
        })}
      </nav>
      <fieldset className="map-zoom glass">
        <legend className="sr-only">Zoom</legend>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(0.8)}>
          <Minus className="size-4" aria-hidden />
        </button>
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>
          <Plus className="size-4" aria-hidden />
        </button>
        <button type="button" aria-label="Fit the map" onClick={() => setZoom(1)}>
          <Maximize className="size-4" aria-hidden />
        </button>
      </fieldset>
    </div>
  )
}

/** Arrow keys walk the tree as it is drawn: right to the item above, left to what is under it. */
function neighbour(node: MapNode, key: string, detail: Detail): MapNode | null {
  if (key === 'ArrowRight')
    return node.parent === null || node.parent.kind === 'own' ? null : node.parent
  if (key === 'ArrowLeft') {
    const first = shownChildren(node, detail)[0]
    return first === undefined || first.kind === 'more' ? null : first
  }
  if (node.parent === null) return null
  const row = shownChildren(node.parent, detail).filter((item) => item.kind !== 'more')
  return row[row.indexOf(node) + (key === 'ArrowUp' ? -1 : 1)] ?? null
}

/** The line from an item to the one above it: a quiet bed, lit as far as the item has come. */
function Stream({
  node,
  root,
  far,
  lines,
}: {
  node: Shown
  root: MapNode
  far: '' | undefined
  lines: Map<string, SVGGElement>
}) {
  const width = streamWidth(node, root)
  const value = node.kind === 'more' ? 0 : (node.progress ?? 0)
  return (
    <g
      ref={(line) => {
        if (line === null) lines.delete(node.key)
        else lines.set(node.key, line)
      }}
      data-kind={node.kind}
      data-far={far}
      data-warmth={warmthOf(node.kind === 'more' ? node.parent : node) ?? undefined}
      data-draft={node.kind !== 'more' && isDraft(node) ? '' : undefined}
    >
      <path className="map-bed" strokeWidth={width} />
      {value > 0 && node.kind === 'goal' && warmthOf(node) === 'warm' && (
        <path
          className="map-warm"
          strokeWidth={width + 12}
          pathLength={1}
          strokeDasharray={`${value} 2`}
        />
      )}
      {value > 0 && (
        <path
          className="map-lit"
          strokeWidth={width}
          pathLength={1}
          strokeDasharray={`${value} 2`}
        />
      )}
    </g>
  )
}

function NodeFace({
  node,
  detail,
  next,
  selected,
  onSelect,
  onToggle,
  onTick,
}: {
  node: Shown
  detail: Detail
  next: boolean
  selected: boolean
  onSelect: (node: MapNode) => void
  onToggle: (node: MapNode) => void
  onTick: (node: MapNode) => void
}) {
  if (node.kind === 'more') {
    return (
      <button
        type="button"
        className="map-more"
        aria-expanded={node.open}
        aria-description={`In ${node.parent.title}`}
        onClick={() => onToggle(node.parent)}
      >
        <Pips more={node} />
      </button>
    )
  }
  if (node.kind === 'task') {
    return (
      <div className="map-task">
        {next && <span className="map-next">Next step</span>}
        <button
          type="button"
          data-face={node.key}
          aria-label={nodeName(node)}
          aria-pressed={selected}
          className="map-title"
          onClick={() => onSelect(node)}
        >
          {node.title}
        </button>
        <TickButton node={node} onTick={onTick} />
      </div>
    )
  }
  const open = modeOf(node, detail) === 'open'
  return (
    <>
      <button
        type="button"
        data-face={node.key}
        aria-label={nodeName(node)}
        aria-pressed={selected}
        className="map-card"
        onClick={() => onSelect(node)}
      >
        <NodeDot node={node} />
        <span className="map-label">
          <span className="map-title">{node.title}</span>
          <NodeFacts node={node} />
          {node.kind === 'milestone' && <Pieces node={node} />}
        </span>
      </button>
      {node.kind !== 'ambition' && node.children.length > 0 && !isDraft(node) && (
        <button
          type="button"
          className="map-fold"
          aria-expanded={open}
          aria-label={open ? `Show less of ${node.title}` : `Show everything in ${node.title}`}
          onClick={() => onToggle(node)}
        >
          <ChevronDown className="size-4" aria-hidden />
        </button>
      )}
    </>
  )
}
