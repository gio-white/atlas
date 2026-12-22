/**
 * Where the floating orb sits. You can drop it anywhere; its place is kept on this device as a
 * share of the free room, so it stays in the same part of the screen when the window changes.
 */

import { useSyncExternalStore } from 'react'

/** 0 … 1 from left to right and from top to bottom of the room the orb can move in. */
export type OrbPlace = { x: number; y: number }
export type Point = { x: number; y: number }
type View = { width: number; height: number }

export const ORB_SIZE = 56
export const ORB_PLACE_KEY = 'atlas-orb-place'
/** The bottom right corner. */
export const DEFAULT_PLACE: OrbPlace = { x: 1, y: 1 }

const PHONE_WIDTH = 768
/** Dropped this close to a side, the orb slides against it. */
const SIDE_PULL = 48
/** Half the dock's width, and how far up from the bottom it reaches. */
const DOCK_HALF = 230
const DOCK_HEIGHT = 96

/** The room the orb's top left corner can move in: clear of the header, and on a phone of the
 * dock, which fills the bottom there. */
function room({ width, height }: View) {
  const phone = width < PHONE_WIDTH
  const margin = phone ? 12 : 20
  const top = phone ? 122 : 76
  const bottom = phone ? DOCK_HEIGHT : margin
  return {
    left: margin,
    top,
    width: Math.max(0, width - ORB_SIZE - margin * 2),
    height: Math.max(0, height - ORB_SIZE - top - bottom),
  }
}

const share = (value: number, whole: number) =>
  whole === 0 ? 0 : Math.min(1, Math.max(0, value / whole))

export function placeToPoint(place: OrbPlace, view: View): Point {
  const area = room(view)
  return clearOfDock(
    { x: area.left + place.x * area.width, y: area.top + place.y * area.height },
    view,
  )
}

/** Where the orb settles when you let go of it at `point`: inside the screen, against a side when
 * close to one, and never over the dock. */
export function settle(point: Point, view: View): OrbPlace {
  const area = room(view)
  const fromLeft = point.x - area.left
  const x = fromLeft < SIDE_PULL ? 0 : fromLeft > area.width - SIDE_PULL ? area.width : fromLeft
  const clear = clearOfDock({ x: area.left + x, y: point.y }, view)
  return { x: share(x, area.width), y: share(clear.y - area.top, area.height) }
}

function clearOfDock(point: Point, view: View): Point {
  const overDock = Math.abs(point.x + ORB_SIZE / 2 - view.width / 2) < DOCK_HALF + ORB_SIZE / 2
  const lowest = view.height - DOCK_HEIGHT - ORB_SIZE
  return overDock && point.y > lowest ? { x: point.x, y: lowest } : point
}

export function parsePlace(raw: string | null): OrbPlace {
  try {
    const value = JSON.parse(raw ?? 'null') as Partial<OrbPlace> | null
    const { x, y } = value ?? {}
    if (typeof x !== 'number' || typeof y !== 'number') return DEFAULT_PLACE
    return { x: share(x, 1), y: share(y, 1) }
  } catch {
    return DEFAULT_PLACE
  }
}

export function readPlace(): OrbPlace {
  try {
    return parsePlace(localStorage.getItem(ORB_PLACE_KEY))
  } catch {
    return DEFAULT_PLACE
  }
}

export function savePlace(place: OrbPlace): void {
  try {
    localStorage.setItem(ORB_PLACE_KEY, JSON.stringify(place))
  } catch {
    // private mode / disabled storage
  }
}

// Whether Home's large orb is on screen: the floating one steps aside for it.
let largeShown = false
const watchers = new Set<() => void>()

export function setLargeOrbShown(shown: boolean): void {
  if (shown === largeShown) return
  largeShown = shown
  for (const watcher of watchers) watcher()
}

export function useLargeOrbShown(): boolean {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher)
      return () => watchers.delete(watcher)
    },
    () => largeShown,
    () => false,
  )
}
