// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import {
  DEFAULT_PLACE,
  ORB_PLACE_KEY,
  ORB_SIZE,
  parsePlace,
  placeToPoint,
  readPlace,
  savePlace,
  settle,
} from './orbPlace'

const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }

describe('the floating orb’s place', () => {
  beforeEach(() => window.localStorage.clear())

  it('starts in the bottom right corner, above the dock on a phone', () => {
    expect(placeToPoint(DEFAULT_PLACE, DESKTOP)).toEqual({ x: 1364, y: 824 })
    expect(placeToPoint(DEFAULT_PLACE, PHONE)).toEqual({ x: 322, y: 692 })
  })

  it('stays where you drop it', () => {
    const point = { x: 500, y: 400 }
    const back = placeToPoint(settle(point, DESKTOP), DESKTOP)
    expect(back.x).toBeCloseTo(point.x)
    expect(back.y).toBeCloseTo(point.y)
  })

  it('slides against a side it is dropped close to', () => {
    expect(settle({ x: 50, y: 400 }, DESKTOP).x).toBe(0)
    expect(settle({ x: 1340, y: 400 }, DESKTOP).x).toBe(1)
  })

  it('comes back inside the screen, clear of the header', () => {
    expect(placeToPoint(settle({ x: 5000, y: -300 }, DESKTOP), DESKTOP)).toEqual({ x: 1364, y: 76 })
  })

  it('never rests on the dock', () => {
    const point = placeToPoint(settle({ x: 700, y: 880 }, DESKTOP), DESKTOP)
    expect(point.y + ORB_SIZE).toBeLessThanOrEqual(DESKTOP.height - 96)
  })

  it('stays inside when the window gets smaller', () => {
    const place = settle({ x: 1300, y: 700 }, DESKTOP)
    const point = placeToPoint(place, PHONE)
    expect(point.x + ORB_SIZE).toBeLessThanOrEqual(PHONE.width)
    expect(point.y + ORB_SIZE).toBeLessThanOrEqual(PHONE.height)
  })

  it('remembers the place, and goes to the corner when what is kept is unreadable', () => {
    savePlace({ x: 0.25, y: 0.5 })
    expect(readPlace()).toEqual({ x: 0.25, y: 0.5 })
    window.localStorage.setItem(ORB_PLACE_KEY, '{nonsense')
    expect(readPlace()).toEqual(DEFAULT_PLACE)
    expect(parsePlace('{"x":"1"}')).toEqual(DEFAULT_PLACE)
    expect(parsePlace('{"x":4,"y":-2}')).toEqual({ x: 1, y: 0 })
  })
})
