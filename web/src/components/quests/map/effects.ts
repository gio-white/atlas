import { lineage, type MapNode } from '@/lib/questMap'

/**
 * The map's small celebrations: light that runs from what you finished up to the ambition, and a
 * ring of light where a milestone, goal, or ambition is reached. They only draw over the map for a
 * moment: nothing changes place or size, and with reduced motion they do not run at all.
 */

const SVG = 'http://www.w3.org/2000/svg'
/** Never more lights at once than this, however many items were finished together. */
const MOST = 3

type Stage = {
  /** The line that leaves an item, if it is drawn. */
  line: (node: MapNode) => SVGPathElement | null
  /** The item's marker, if it is on the map. */
  dot: (node: MapNode) => Element | null
  /** Where the lights are drawn. */
  sky: SVGGElement | null
}

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

/** A marker swells a little as light arrives. */
function pulse(dot: Element | null) {
  dot?.animate?.(
    [
      { scale: 1, filter: 'brightness(1)' },
      { scale: 1.1, filter: 'brightness(1.3)', offset: 0.35 },
      { scale: 1, filter: 'brightness(1)' },
    ],
    { duration: 520, easing: 'ease-out' },
  )
}

/** A ring of light opens around something reached. */
function burst(dot: Element | null) {
  pulse(dot)
  dot?.animate?.(
    [
      { boxShadow: '0 0 0 0 color-mix(in srgb, var(--accent) 80%, transparent)' },
      { boxShadow: '0 0 0 44px color-mix(in srgb, var(--accent) 0%, transparent)' },
    ],
    { duration: 1000, easing: EASE },
  )
}

/** Plays what was just finished; returns how to stop it. */
export function celebrate(done: MapNode[], stage: Stage): () => void {
  let stopped = false
  const lights: Element[] = []

  function travel(from: MapNode, arrived: () => void) {
    const line = stage.line(from)
    if (line === null || stage.sky === null || typeof line.getTotalLength !== 'function') {
      // Nothing drawn between the two (the phone's list, a folded branch): only the marker answers.
      setTimeout(arrived, 180)
      return
    }
    const light = document.createElementNS(SVG, 'circle')
    light.setAttribute('class', 'map-light')
    light.setAttribute('r', '7')
    stage.sky.append(light)
    lights.push(light)
    const began = performance.now()
    const time = 260 + Math.min(260, line.getTotalLength())
    const step = (now: number) => {
      if (stopped) return
      const t = Math.max(0, Math.min(1, (now - began) / time))
      // Read each frame: the branch may still be gliding to its place.
      const at = line.getPointAtLength(line.getTotalLength() * (1 - (1 - t) ** 2))
      light.setAttribute('cx', String(at.x))
      light.setAttribute('cy', String(at.y))
      if (t < 1) requestAnimationFrame(step)
      else {
        light.remove()
        arrived()
      }
    }
    requestAnimationFrame(step)
  }

  for (const node of done.slice(0, MOST)) {
    if (node.kind !== 'task') burst(stage.dot(node))
    const way = lineage(node)
    const hop = (index: number) => {
      const [from, to] = [way[index], way[index + 1]]
      if (stopped || from === undefined || to === undefined) return
      travel(from, () => {
        if (stopped) return
        pulse(stage.dot(to))
        hop(index + 1)
      })
    }
    hop(0)
  }
  return () => {
    stopped = true
    for (const light of lights) light.remove()
  }
}
