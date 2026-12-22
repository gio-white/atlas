import { useEffect, useRef } from 'react'

import {
  approach,
  LevelFollower,
  mixRgb,
  ORB_RIBBONS,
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

/** How many strands make one ribbon, and how many points along each strand. */
const STRANDS = 12
const STEPS = 40
/** Each ribbon's resting turn speed (radians a second) and where it starts. */
const RIBBON_SPIN = [0.16, -0.11, 0.07]
const RIBBON_START = [0.4, 2.3, 4.4]

/**
 * The liquid glass orb, drawn on a 2D canvas: a glass body with soft energy ribbons
 * swimming inside, a halo, and a specular highlight that leans toward the pointer. It reads
 * `read()` every frame, so the sound it follows never re-renders React; `onLevel` passes the
 * smoothed level and bands on (the player's waveform bars). It stops drawing while `paused`,
 * and with `still` (less motion asked for) it moves at a third of the pace and shows life by a
 * slow glow instead of breathing.
 */
export function GlassOrb({
  read,
  paused,
  still,
  restFps,
  onLevel,
  className,
}: {
  read: () => OrbFrame
  paused: boolean
  still: boolean
  /** Frames a second while the orb rests; every frame when left out. */
  restFps?: number
  onLevel?: (level: number, bands: ArrayLike<number>) => void
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pointer = useRef({ x: 0, y: 0, over: false })
  const readRef = useRef(read)
  const levelRef = useRef(onLevel)
  readRef.current = read
  levelRef.current = onLevel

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
    const bands = new Float32Array(ORB_RIBBONS)
    const shownBands = new Float32Array(ORB_RIBBONS)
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
      const rect = canvas.getBoundingClientRect()
      width = Math.max(1, Math.round(rect.width * ratio))
      height = Math.max(1, Math.round(rect.height * ratio))
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
    }
    resize()
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    sized?.observe(canvas)

    const draw = (now: number) => {
      frame = window.requestAnimationFrame(draw)
      const input = readRef.current()
      const resting = restFps !== undefined && input.state === 'idle' && !pointer.current.over
      if (resting && now - last < 1000 / restFps - 2) return
      const elapsed = last === 0 ? 16 : Math.min(100, now - last)
      last = now
      const value = level.follow(input.level, elapsed)
      for (let i = 0; i < ORB_RIBBONS; i++) {
        bands[i] = input.bands[i] ?? 0
        shownBands[i] = approach(
          shownBands[i],
          bands[i],
          elapsed,
          bands[i] > shownBands[i] ? 70 : 300,
        )
      }
      levelRef.current?.(value, shownBands)

      // Colours cross-fade over about half a second.
      const [mainTo, counterTo] = input.tones
      main = mixRgb(main, parseHex(mainTo), 1 - Math.exp(-elapsed / 180))
      counter = mixRgb(counter, parseHex(counterTo), 1 - Math.exp(-elapsed / 180))
      const p = pointer.current
      tiltX = approach(tiltX, p.over ? p.x : 0, elapsed, 220)
      tiltY = approach(tiltY, p.over ? p.y : 0, elapsed, 220)

      const pace = orbPace(input.state, value, input.phase, still)
      for (let i = 0; i < ORB_RIBBONS; i++) angles[i] += RIBBON_SPIN[i] * pace * (elapsed / 1000)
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

  // Ribbons: bands of thin strands that turn inside the glass and ripple with the sound.
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  const strength = s.idle ? 1.3 : 1.6 + s.level * 0.8
  for (let ribbon = 0; ribbon < ORB_RIBBONS; ribbon++) {
    const angle = s.angles[ribbon]
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const energy = s.bands[ribbon] ?? 0
    const amp = r * (0.22 + 0.06 * ribbon + energy * 0.22)
    const waves = 1.1 + ribbon * 0.35
    const from = ribbon === 1 ? s.counter : s.main
    const to = ribbon === 1 ? s.main : s.counter
    for (let strand = 0; strand < STRANDS; strand++) {
      const spread = (strand / (STRANDS - 1) - 0.5) * 2
      const alpha = (0.035 + 0.075 * (1 - Math.abs(spread))) * strength
      ctx.strokeStyle = gradientFor(ctx, cx, cy, r, cos, sin, from, to, alpha)
      ctx.lineWidth = r * (0.01 + 0.022 * (1 - Math.abs(spread)))
      ctx.beginPath()
      for (let step = 0; step <= STEPS; step++) {
        const u = (step / STEPS) * 2 - 1
        const along = u * r * 1.05
        const wave =
          Math.sin(u * Math.PI * waves + s.ripple * (0.9 + ribbon * 0.25) + ribbon) * amp +
          Math.sin(u * Math.PI * 2.7 - s.ripple * 1.3) * amp * 0.18 * energy
        const across = wave + spread * r * (0.15 + energy * 0.08) * (1 - 0.6 * u * u)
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
