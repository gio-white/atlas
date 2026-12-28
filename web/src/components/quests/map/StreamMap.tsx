import { LocateFixed, Minus, Plus } from 'lucide-react'
import {
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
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
  DRAFT_KEY,
  follow,
  goalInView,
  isDraft,
  layoutMap,
  lineage,
  type MapNode,
  modeOf,
  type News,
  nearestTo,
  type Place,
  type Shown,
  shownChildren,
  spacingFor,
  streamPath,
  streamWidth,
  warmthOf,
  withUnder,
  ZOOM,
} from '@/lib/questMap'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'

import { celebrate } from './effects'
import { MapCard, nodeName, Pips, TickButton } from './MapParts'

/** How long branches take to glide to a new place. */
const GLIDE_MS = 420
/** Room left of the map for the strip of goals, and right of it. */
const SIDE = { left: 44, right: 20 }
/** Room over the first branch, and under the last one so it clears the zoom buttons. */
const HEAD = 14
const FOOT = 72
/** How far the pointer goes before a press becomes a drag. */
const DRAG_PX = 5

const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value))

type MapProps = {
  root: MapNode
  detail: Detail
  selected: MapNode | null
  /** What was just finished, to celebrate it once. */
  news: News | null
  /** Height of what lies over the top of the map, and width of the details over its right side. */
  over?: { top: number; right: number }
  onSelect: (node: MapNode | null) => void
  onToggle: (node: MapNode) => void
  onTick: (node: MapNode) => void
}

const NOTHING_OVER = { top: 0, right: 0 }

/**
 * The ambition map on a computer: tasks run into milestones, those into goals, and all of them
 * into the ambition on the right. React draws the items; where they sit is set by hand once per
 * frame, so branches can glide when they open and cards can follow the scroll (`follow`).
 *
 * The map lies on a sheet with half a screen of room on every side, so it can be dragged whatever
 * its size. `view.home` is the part of the sheet that scrolling needs to see all of the map.
 */
export function StreamMap({
  root,
  detail,
  selected,
  news,
  over = NOTHING_OVER,
  onSelect,
  onToggle,
  onTick,
}: MapProps) {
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
  const spacing = useMemo(
    () => spacingFor(room, zoom, root.kind === 'own'),
    [room, zoom, root.kind],
  )
  const layout = useMemo(() => layoutMap(root, detail, spacing), [root, detail, spacing])
  const { scale } = spacing
  const view = useMemo(() => {
    const pad = { x: Math.round(size.width / 2), y: Math.round(size.height / 2) }
    const width = SIDE.left + layout.width * scale + SIDE.right
    const top = HEAD + over.top
    const height = top + layout.height * scale + FOOT
    return {
      scale,
      pad,
      x: pad.x + SIDE.left + Math.max(0, (size.width - width) / 2),
      y: pad.y + Math.max(top, (size.height + over.top - layout.height * scale) / 2),
      sheet: {
        width: 2 * pad.x + Math.max(size.width, width),
        height: 2 * pad.y + Math.max(size.height, height),
      },
      home: {
        left: pad.x,
        right: pad.x + Math.max(0, width - size.width),
        top: pad.y,
        bottom: pad.y + Math.max(0, height - size.height),
      },
      tall: height > size.height,
    }
  }, [scale, layout, size, over.top])

  const boxes = useRef(new Map<string, HTMLElement>())
  const lines = useRef(new Map<string, SVGGElement>())
  /** Where everything is drawn now, where it was when the glide started, and where it goes. */
  const drawn = useRef(new Map<string, { x: number; y: number }>())
  const from = useRef(new Map<string, { x: number; y: number }>())
  const goal = useRef(new Map<string, Place>())
  const live = useRef({ layout, view, size, over, corner: { x: 0, y: 0 }, mix: 1 })
  /** How far the sheet is scrolled. Kept here because the browser may cut it when the map shrinks. */
  const spot = useRef({ x: 0, y: 0 })
  /** The item that stays where it is on screen while the map changes around it. */
  const held = useRef<{ key: string; x: number; y: number } | null>(null)
  /** How the next change is shown: at once under a wheel or pinch, or back at the map's home. */
  const change = useRef<'glide' | 'jump' | 'home'>('glide')
  const glide = useRef(0)

  const moveTo = useCallback((x: number, y: number) => {
    const box = scroller.current
    if (box === null) return
    box.scrollTo({ left: x, top: y, behavior: 'instant' })
    spot.current = { x: box.scrollLeft, y: box.scrollTop }
  }, [])

  /**
   * The part of the map on screen, in map units. Dragged past its ends the map moves like paper,
   * so this stops where scrolling would.
   */
  const seen = useCallback(() => {
    const { view, size, over } = live.current
    const at = clamp(spot.current.y, view.home.top, view.home.bottom)
    const top = (at + over.top - view.y) / view.scale
    return { top, bottom: top + (size.height - over.top - FOOT + 8) / view.scale }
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
    const { layout, view } = live.current
    const { top, bottom } = view.home
    const current = goalInView(layout, seen(), (spot.current.y - top) / Math.max(1, bottom - top))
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
    const before = live.current
    const was = spot.current
    const rect = box.getBoundingClientRect()
    const how = change.current
    const hold = held.current
    change.current = 'glide'
    held.current = null
    live.current = { layout, view, size, over, corner: { x: rect.left, y: rect.top }, mix: 1 }
    goal.current = new Map(layout.places)
    // Within its ends the map stays within them; dragged past them it is left where you put it.
    const old = before.view.home
    const inside = {
      x: first || how === 'home' || (was.x >= old.left - 1 && was.x <= old.right + 1),
      y: first || how === 'home' || (was.y >= old.top - 1 && was.y <= old.bottom + 1),
    }
    const settle = (x: number, y: number) => {
      const { left, right, top, bottom } = view.home
      moveTo(inside.x ? clamp(x, left, right) : x, inside.y ? clamp(y, top, bottom) : y)
      aim()
    }
    settle(
      was.x - before.view.pad.x + view.pad.x,
      first ? view.home.top : was.y - before.view.pad.y + view.pad.y,
    )
    // The card follows the scroll that should keep it still, so this takes a few steps to settle.
    for (let turn = 0; hold !== null && turn < 8; turn++) {
      const place = goal.current.get(hold.key)
      if (place === undefined) break
      const x = place.x * view.scale + view.x - spot.current.x - hold.x
      const y = place.y * view.scale + view.y - spot.current.y - hold.y
      if (Math.abs(x) < 1 && Math.abs(y) < 1) break
      settle(spot.current.x + x, spot.current.y + y)
    }
    // Everything starts from where it was on screen, whatever the zoom and the window did since.
    const onScreen = (at: { x: number; y: number }) => ({
      x:
        (at.x * before.view.scale +
          (before.view.x - was.x + before.corner.x) -
          (view.x - spot.current.x + rect.left)) /
        view.scale,
      y:
        (at.y * before.view.scale +
          (before.view.y - was.y + before.corner.y) -
          (view.y - spot.current.y + rect.top)) /
        view.scale,
    })
    // What is new grows out of the branch it belongs to; what is gone is forgotten.
    const starts = new Map<string, { x: number; y: number }>()
    for (const node of layout.nodes) {
      const to = goal.current.get(node.key)
      if (to === undefined) continue
      const own = drawn.current.get(node.key)
      const parent = node.parent === null ? undefined : drawn.current.get(node.parent.key)
      if (own !== undefined) starts.set(node.key, onScreen(own))
      else if (parent !== undefined) {
        const up = onScreen(parent)
        starts.set(node.key, { x: Math.min(up.x, to.x + 40), y: up.y })
      } else starts.set(node.key, to)
    }
    for (const key of [...drawn.current.keys()]) if (!starts.has(key)) drawn.current.delete(key)
    from.current = starts
    cancelAnimationFrame(glide.current)
    readGoal()
    if (first || still || how === 'jump') {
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
  }, [layout, view, size, over, still, moveTo, aim, frame, readGoal])
  useEffect(() => () => cancelAnimationFrame(glide.current), [])

  const waiting = useRef(false)
  function onScroll() {
    const box = scroller.current
    if (box !== null) spot.current = { x: box.scrollLeft, y: box.scrollTop }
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
    (left: number, top: number) =>
      scroller.current?.scrollTo({ left, top, behavior: still ? 'auto' : 'smooth' }),
    [still],
  )

  /** Where to scroll to bring a branch into view: all of it when it fits, else its start. */
  const scrollFor = useCallback((key: string): number => {
    const { layout, view, size, over } = live.current
    const branch = layout.branches.get(key)
    const place = layout.places.get(key)
    if (place === undefined) return spot.current.y
    const room = size.height - over.top - FOOT
    const [top, bottom] =
      branch === undefined ? [place.y - 20, place.y + 20] : [branch.top, branch.bottom]
    const fits = (bottom - top) * view.scale <= room
    const at = fits
      ? ((top + bottom) / 2) * view.scale + view.y - over.top - room / 2
      : top * view.scale + view.y - over.top - 16
    return clamp(at, view.home.top, view.home.bottom)
  }, [])

  // Choosing an item never moves the map, unless the item is off screen or under the details.
  const chosen = selected?.key
  const wanted = chosen ?? (layout.places.has(DRAFT_KEY) ? DRAFT_KEY : undefined)
  const moved = useRef(false)
  useEffect(() => {
    const { layout, view } = live.current
    const place = wanted === undefined ? undefined : layout.places.get(wanted)
    if (size.height === 0) return
    if (wanted === undefined || place === undefined) {
      // With the details closed, the map comes back from where it had to make room for them.
      if (moved.current && spot.current.x > view.home.right)
        scrollTo(view.home.right, spot.current.y)
      moved.current = false
      return
    }
    const branch = layout.branches.get(wanted)
    const isRoot = layout.nodes[0]?.key === wanted && layout.nodes[0].parent === null
    const middle = branch === undefined ? place.y : (branch.top + branch.bottom) / 2
    const half = branch === undefined ? 0 : ((branch.bottom - branch.top) * view.scale) / 2
    const at = middle * view.scale + view.y - spot.current.y - over.top
    const tall = size.height - over.top
    const shown = isRoot || (at + half > 60 && at - half < tall - FOOT - 40)
    const left = place.x * view.scale + view.x - spot.current.x
    const right = left + place.w * view.scale
    const end = size.width - over.right - SIDE.right
    const aside = right > end ? right - end : left < 0 ? left - SIDE.right : 0
    if (shown && aside === 0) return
    if (aside > 0 && over.right > 0) moved.current = true
    scrollTo(spot.current.x + aside, shown ? spot.current.y : scrollFor(wanted))
  }, [wanted, size, over, scrollTo, scrollFor])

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
    const at = drawn.current.get(node.key)
    if (at !== undefined) held.current = { key: node.key, ...toScreen(at) }
    onToggle(node)
  }
  const toScreen = (at: { x: number; y: number }) => ({
    x: at.x * view.scale + view.x - spot.current.x,
    y: at.y * view.scale + view.y - spot.current.y,
  })

  /** Zooms around a point: the item nearest to it stays there. */
  function zoomBy(factor: number, at?: { x: number; y: number }) {
    const next = clamp(zoom * factor, ZOOM.min, ZOOM.max)
    if (next === zoom) return
    const point = at ?? {
      x: (size.width - over.right) / 2,
      y: (size.height + over.top - FOOT) / 2,
    }
    const key = nearestTo(
      goal.current,
      (point.x + spot.current.x - view.x) / view.scale,
      (point.y + spot.current.y - view.y) / view.scale,
    )
    const place = key === null ? undefined : drawn.current.get(key)
    if (key !== null && place !== undefined) {
      const from = toScreen(place)
      const ratio = spacingFor(room, next, root.kind === 'own').scale / scale
      held.current = {
        key,
        x: point.x + (from.x - point.x) * ratio,
        y: point.y + (from.y - point.y) * ratio,
      }
    }
    if (at !== undefined) change.current = 'jump'
    setZoom(next)
  }

  function fit() {
    const { left, right, top, bottom } = view.home
    if (zoom === 1) scrollTo(clamp(spot.current.x, left, right), clamp(spot.current.y, top, bottom))
    else {
      change.current = 'home'
      setZoom(1)
    }
  }

  // Ctrl or a pinch zooms; the browser would zoom the page, so this listener can't be passive.
  const zoomRef = useRef(zoomBy)
  zoomRef.current = zoomBy
  useEffect(() => {
    const box = scroller.current
    if (box === null) return
    const onWheel = (event: WheelEvent) => {
      cancelAnimationFrame(coast.current)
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

  // Dragging moves the map like a sheet of paper, from anywhere on it: a press that travels is a
  // drag, also when it starts on an item. A finger scrolls the sheet by itself.
  const drag = useRef<{
    x: number
    y: number
    left: number
    top: number
    empty: boolean
    moving: boolean
    /** Speed now, in pixels a millisecond, and when it was read. */
    speed: { x: number; y: number }
    last: { x: number; y: number; at: number }
  } | null>(null)
  const dragged = useRef(false)
  const coast = useRef(0)
  useEffect(() => () => cancelAnimationFrame(coast.current), [])

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    cancelAnimationFrame(coast.current)
    dragged.current = false
    if (event.button !== 0 || event.pointerType === 'touch') return
    const { clientX: x, clientY: y, target } = event
    drag.current = {
      x,
      y,
      left: spot.current.x,
      top: spot.current.y,
      empty: !(target instanceof Element && target.closest('button') !== null),
      moving: false,
      speed: { x: 0, y: 0 },
      last: { x, y, at: event.timeStamp },
    }
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (start === null) return
    // The button was let go outside the map, before the drag began.
    if (event.buttons === 0) {
      drag.current = null
      return
    }
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!start.moving) {
      if (Math.hypot(dx, dy) < DRAG_PX) return
      start.moving = true
      dragged.current = true
      moved.current = false
      event.currentTarget.setPointerCapture(event.pointerId)
      event.currentTarget.dataset.dragging = ''
    }
    const time = Math.max(1, event.timeStamp - start.last.at)
    start.speed = {
      x: start.speed.x * 0.6 + ((event.clientX - start.last.x) / time) * 0.4,
      y: start.speed.y * 0.6 + ((event.clientY - start.last.y) / time) * 0.4,
    }
    start.last = { x: event.clientX, y: event.clientY, at: event.timeStamp }
    moveTo(start.left - dx, start.top - dy)
  }
  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current
    drag.current = null
    delete event.currentTarget.dataset.dragging
    if (start === null || event.type === 'pointercancel') return
    if (!start.moving) {
      if (start.empty) onSelect(null)
      return
    }
    // Let go while moving, the map runs on a little.
    if (still || event.timeStamp - start.last.at > 60) return
    let { x: vx, y: vy } = start.speed
    let { x, y } = spot.current
    let then = performance.now()
    const run = (now: number) => {
      const time = Math.min(32, Math.max(0, now - then))
      then = now
      x -= vx * time
      y -= vy * time
      const slower = Math.exp(-time / 140)
      vx *= slower
      vy *= slower
      moveTo(x, y)
      if (Math.hypot(vx, vy) > 0.02) coast.current = requestAnimationFrame(run)
    }
    coast.current = requestAnimationFrame(run)
  }
  /** A drag that began on an item must not press it. */
  function onClickCapture(event: ReactMouseEvent) {
    if (!dragged.current) return
    dragged.current = false
    event.preventDefault()
    event.stopPropagation()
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
      {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the buttons inside, and dragging only scrolls */}
      <div
        ref={scroller}
        className="map-scroll"
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={onClickCapture}
        onKeyDown={onKeyDown}
      >
        <div aria-hidden style={view.sheet} />
        <div
          className="map-stage"
          data-compact={spacing.compact ? '' : undefined}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${scale})` }}
        >
          <svg className="map-lines" aria-hidden="true" width={layout.width} height={layout.height}>
            {layout.nodes.map((node) =>
              node.parent === null || node.parent.kind === 'own' ? null : (
                <Stream
                  key={node.key}
                  node={node}
                  width={streamWidth(node, root) * spacing.line}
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
        className={cn('map-strip', (!view.tall || goals.length < 2) && 'invisible')}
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
              onClick={() => scrollTo(spot.current.x, scrollFor(node.key))}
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
        <button type="button" aria-label="Fit the map" onClick={fit}>
          <LocateFixed className="size-4" aria-hidden />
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
  width,
  far,
  lines,
}: {
  node: Shown
  width: number
  far: '' | undefined
  lines: Map<string, SVGGElement>
}) {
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
  return (
    <MapCard
      node={node}
      open={modeOf(node, detail) === 'open'}
      selected={selected}
      onSelect={onSelect}
      onToggle={onToggle}
    />
  )
}
