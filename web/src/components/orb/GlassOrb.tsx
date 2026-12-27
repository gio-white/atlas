import { useEffect, useRef } from 'react'

import {
  approach,
  LevelFollower,
  mixRgb,
  ORB_BANDS,
  type OrbState,
  type OrbTones,
  orbGlow,
  orbPace,
  orbPixelRatio,
  orbScale,
  parseHex,
  rgba,
} from '@/lib/glassOrb'
import type { VoicePhase } from '@/lib/voiceSignal'

/** What the orb reads each frame. */
export interface OrbFrame {
  state: OrbState
  phase: VoicePhase
  tones: OrbTones
  /** How loud it is now, 0 … 1 (`loudness` of the RMS for a sound, the input level for a voice). */
  level: number
  /** Low, mid and high parts of the sound, each 0 … 1. */
  bands: ArrayLike<number>
}

type Rgb = [number, number, number]

/** Two wide ribbons of silk, each this many strands of this many points. */
const RIBBONS = 2
const STRANDS = 14
const STEPS = 40
/** Each ribbon's resting turn speed (radians a second) and where it starts. */
const RIBBON_SPIN = [0.09, -0.07]
const RIBBON_START = [0.5, 2.6]

/**
 * The liquid glass orb, drawn on a 2D canvas: a glass body with two wide ribbons of silk
 * folding slowly inside, a halo, and a specular highlight that leans toward the pointer. It reads
 * `read()` every frame, so the sound it follows never re-renders React. It stops drawing while `paused`,
 * and with `still` (less motion asked for) it moves at a third of the pace and shows life by a
 * slow glow instead of breathing.
 */
export function GlassOrb({
  read,
  paused,
  still,
  restFps,
  className,
}: {
  read: () => OrbFrame
  paused: boolean
  still: boolean
  /** Frames a second while the orb rests; every frame when left out. */
  restFps?: number
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pointer = useRef({ x: 0, y: 0, over: false })
  const readRef = useRef(read)
  readRef.current = read

  // Point at the orb (or drag across it) and its highlight leans that way.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const move = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      const x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      const y = ((event.clientY - rect.top) / rect.height) * 2 - 1
      pointer.current = {
        x: Math.max(-1, Math.min(1, x)),
        y: Math.max(-1, Math.min(1, y)),
        over: true,
      }
    }
    const leave = () => {
      pointer.current = { x: 0, y: 0, over: false }
    }
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerleave', leave)
    canvas.addEventListener('pointercancel', leave)
    return () => {
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('pointercancel', leave)
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d') ?? null
    if (canvas === null || ctx === null || paused) return
    const level = new LevelFollower()
    const bands = new Float32Array(ORB_BANDS)
    const shownBands = new Float32Array(ORB_BANDS)
    const angles = RIBBON_START.slice()
    let ripple = 0
    let main: Rgb = parseHex('#c9a28c')
    let counter: Rgb = parseHex('#6c7a96')
    let tiltX = 0
    let tiltY = 0
    let last = 0
    let frame = 0
    let width = 0
    let height = 0

    const resize = () => {
      const ratio = orbPixelRatio(window.devicePixelRatio)
      // Its size on the page, whatever it is scaled to now: in the bar it is drawn small.
      width = Math.max(1, Math.round(canvas.offsetWidth * ratio))
      height = Math.max(1, Math.round(canvas.offsetHeight * ratio))
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
    }
    // The observer reports the size once the page is laid out. Measuring here instead would make
    // the browser lay out the whole page a second time while it opens.
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    if (sized === null) resize()
    else sized.observe(canvas)

    const draw = (now: number) => {
      frame = window.requestAnimationFrame(draw)
      if (width === 0) return
      const input = readRef.current()
      const resting = restFps !== undefined && input.state === 'idle' && !pointer.current.over
      if (resting && now - last < 1000 / restFps - 2) return
      const elapsed = last === 0 ? 16 : Math.min(100, now - last)
      last = now
      const value = level.follow(input.level, elapsed)
      for (let i = 0; i < ORB_BANDS; i++) {
        bands[i] = input.bands[i] ?? 0
        shownBands[i] = approach(
          shownBands[i],
          bands[i],
          elapsed,
          bands[i] > shownBands[i] ? 140 : 620,
        )
      }

      // Colours cross-fade over about half a second.
      const [mainTo, counterTo] = input.tones
      main = mixRgb(main, parseHex(mainTo), 1 - Math.exp(-elapsed / 180))
      counter = mixRgb(counter, parseHex(counterTo), 1 - Math.exp(-elapsed / 180))
      const p = pointer.current
      tiltX = approach(tiltX, p.over ? p.x : 0, elapsed, 220)
      tiltY = approach(tiltY, p.over ? p.y : 0, elapsed, 220)

      const pace = orbPace(input.state, value, input.phase, still)
      for (let i = 0; i < RIBBONS; i++) angles[i] += RIBBON_SPIN[i] * pace * (elapsed / 1000)
      ripple += pace * (elapsed / 1000)
      const scale = orbScale(input.state, value, now, still)
      const glow = orbGlow(input.state, value, now, still)
      paint(ctx, width, height, {
        scale,
        glow,
        main,
        counter,
        angles,
        ripple,
        bands: shownBands,
        level: value,
        idle: input.state === 'idle',
        tiltX,
        tiltY,
      })
    }
    frame = window.requestAnimationFrame(draw)
    return () => {
      window.cancelAnimationFrame(frame)
      sized?.disconnect()
    }
  }, [paused, still, restFps])

  return <canvas ref={canvasRef} aria-hidden className={className} />
}

interface Paint {
  scale: number
  glow: number
  main: Rgb
  counter: Rgb
  angles: number[]
  ripple: number
  bands: Float32Array
  level: number
  idle: boolean
  tiltX: number
  tiltY: number
}

const WHITE: Rgb = [255, 255, 255]
const BODY: Rgb = [22, 25, 32]

/** Draws one frame of the orb in the middle of a `width` × `height` canvas. */
function paint(ctx: CanvasRenderingContext2D, width: number, height: number, s: Paint) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const cx = width / 2
  const cy = height / 2
  const r = Math.min(width, height) * 0.37 * s.scale

  // Halo: a soft light around the glass, fuller with sound.
  const halo = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 1.38)
  halo.addColorStop(0, rgba(s.main, 0.28 * s.glow))
  halo.addColorStop(0.5, rgba(mixRgb(s.main, s.counter, 0.5), 0.1 * s.glow))
  halo.addColorStop(1, rgba(s.counter, 0))
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, width, height)

  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.clip()

  // The body: tinted glass, lit in its main colour on one side and its counter colour on the
  // other, lighter where the light comes from.
  const lx = cx + (-0.35 + s.tiltX * 0.25) * r
  const ly = cy + (-0.4 + s.tiltY * 0.25) * r
  const body = ctx.createRadialGradient(lx, ly, r * 0.1, cx, cy, r)
  body.addColorStop(0, rgba(mixRgb(BODY, s.main, 0.45), 0.6))
  body.addColorStop(0.7, rgba(BODY, 0.38))
  body.addColorStop(1, rgba(mixRgb(BODY, s.counter, 0.3), 0.55))
  ctx.fillStyle = body
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  ctx.globalCompositeOperation = 'lighter'
  const warm = ctx.createRadialGradient(
    cx - r * 0.45,
    cy - r * 0.05,
    0,
    cx - r * 0.45,
    cy,
    r * 0.95,
  )
  warm.addColorStop(0, rgba(s.main, 0.6 * s.glow))
  warm.addColorStop(1, rgba(s.main, 0))
  ctx.fillStyle = warm
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  const cool = ctx.createRadialGradient(
    cx + r * 0.5,
    cy + r * 0.25,
    0,
    cx + r * 0.5,
    cy + r * 0.25,
    r * 0.85,
  )
  cool.addColorStop(0, rgba(s.counter, 0.5 * s.glow))
  cool.addColorStop(1, rgba(s.counter, 0))
  ctx.fillStyle = cool
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  ctx.globalCompositeOperation = 'source-over'

  // Silk: two wide ribbons of overlapping strands that fold slowly over each other. Low sounds
  // open the first, middle ones the second, and high ones add a shimmer.
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  const strength = (s.idle ? 1.05 : 1.15 + s.level * 0.7) + (s.bands[2] ?? 0) * 0.25
  for (let ribbon = 0; ribbon < RIBBONS; ribbon++) {
    const angle = s.angles[ribbon]
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const energy = s.bands[ribbon] ?? 0
    const amp = r * (0.2 + 0.05 * ribbon + energy * 0.24)
    const from = mixRgb(ribbon === 0 ? s.main : s.counter, WHITE, 0.3)
    const to = mixRgb(ribbon === 0 ? s.counter : s.main, WHITE, 0.15)
    for (let strand = 0; strand < STRANDS; strand++) {
      const spread = (strand / (STRANDS - 1) - 0.5) * 2
      const middle = 1 - Math.abs(spread)
      const alpha = (0.05 + 0.08 * middle) * strength
      ctx.strokeStyle = gradientFor(ctx, cx, cy, r, cos, sin, from, to, alpha)
      ctx.lineWidth = r * (0.02 + 0.03 * middle)
      ctx.beginPath()
      for (let step = 0; step <= STEPS; step++) {
        const u = (step / STEPS) * 2 - 1
        const along = u * r * 1.05
        const fold = Math.sin(
          u * Math.PI * (0.9 + ribbon * 0.25) + s.ripple * (0.5 + ribbon * 0.15) + ribbon * 2,
        )
        const across = fold * amp + spread * r * 0.24 * (1 - 0.5 * u * u)
        const x = cx + along * cos - across * sin
        const y = cy + along * sin + across * cos
        if (step === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
  }
  ctx.globalCompositeOperation = 'source-over'

  // Thickness: the glass darkens toward its edge, with coloured light caught at the bottom.
  const edge = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, r)
  edge.addColorStop(0, 'rgba(0, 0, 0, 0)')
  edge.addColorStop(1, 'rgba(4, 6, 10, 0.45)')
  ctx.fillStyle = edge
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  const caught = ctx.createRadialGradient(
    cx + (0.3 - s.tiltX * 0.2) * r,
    cy + (0.55 - s.tiltY * 0.2) * r,
    0,
    cx + (0.3 - s.tiltX * 0.2) * r,
    cy + (0.55 - s.tiltY * 0.2) * r,
    r * 0.7,
  )
  caught.addColorStop(0, rgba(s.counter, 0.28 * (0.6 + s.glow * 0.4)))
  caught.addColorStop(1, rgba(s.counter, 0))
  ctx.fillStyle = caught
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)

  // The specular highlight, leaning toward the pointer.
  const spec = ctx.createRadialGradient(lx, ly, 0, lx, ly, r * 0.55)
  spec.addColorStop(0, rgba(WHITE, 0.5))
  spec.addColorStop(0.35, rgba(WHITE, 0.14))
  spec.addColorStop(1, rgba(WHITE, 0))
  ctx.fillStyle = spec
  ctx.beginPath()
  ctx.ellipse(lx, ly, r * 0.55, r * 0.4, -0.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // The rim: bright where the light falls, fading round the far side.
  const rim = ctx.createLinearGradient(lx - r, ly - r, cx + r, cy + r)
  rim.addColorStop(0, rgba(WHITE, 0.55))
  rim.addColorStop(0.5, rgba(WHITE, 0.12))
  rim.addColorStop(1, rgba(mixRgb(WHITE, s.counter, 0.5), 0.3))
  ctx.strokeStyle = rim
  ctx.lineWidth = Math.max(1, r * 0.012)
  ctx.beginPath()
  ctx.arc(cx, cy, r - ctx.lineWidth / 2, 0, Math.PI * 2)
  ctx.stroke()
}

/** A strand's colour along its length: clear at both ends, `from` into `to` in between. */
function gradientFor(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  cos: number,
  sin: number,
  from: Rgb,
  to: Rgb,
  alpha: number,
): CanvasGradient {
  const grad = ctx.createLinearGradient(cx - r * cos, cy - r * sin, cx + r * cos, cy + r * sin)
  grad.addColorStop(0, rgba(from, 0))
  grad.addColorStop(0.25, rgba(from, alpha))
  grad.addColorStop(0.75, rgba(to, alpha))
  grad.addColorStop(1, rgba(to, 0))
  return grad
}
