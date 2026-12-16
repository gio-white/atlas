import { useEffect, useRef } from 'react'
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from 'three'

import { type Bands, SILENCE, settle } from '@/lib/homeSphere'

/** What the sphere shows on one frame, read by the draw loop. */
export interface SphereFrame {
  bands: Bands
  /** Core and edge colours, as any CSS colour. */
  tones: [string, string]
  /** 0 lively … 1 quiet: slower turn, softer breathing. */
  calm: number
  /** 0 … 1: points stream around the sphere (Atlas is thinking). */
  swirl: number
  /** Nothing to react to and out of the way: 30 frames a second is plenty. */
  slow?: boolean
}

/** Rings of latitude, and points on the widest one: fewer on small screens. */
export function ringLayout(width: number): { rings: number; widest: number } {
  return width < 520 ? { rings: 36, widest: 110 } : { rings: 54, widest: 170 }
}

/**
 * Points on aligned rings of latitude, evenly spaced along each ring (fewer on the small rings
 * near the poles), with each point's ring (0 at the top, 1 at the bottom) and a random number.
 */
export function ringPoints(
  rings: number,
  widest: number,
): { positions: Float32Array; ringOf: Float32Array; seeds: Float32Array } {
  const counts: number[] = []
  for (let ring = 0; ring < rings; ring++) {
    const phi = (Math.PI * (ring + 0.5)) / rings
    counts.push(Math.max(6, Math.round(widest * Math.sin(phi))))
  }
  const total = counts.reduce((sum, n) => sum + n, 0)
  const positions = new Float32Array(total * 3)
  const ringOf = new Float32Array(total)
  const seeds = new Float32Array(total)
  let i = 0
  counts.forEach((count, ring) => {
    const phi = (Math.PI * (ring + 0.5)) / rings
    const y = Math.cos(phi)
    const r = Math.sin(phi)
    const offset = ring % 2 === 0 ? 0 : Math.PI / count // stagger neighbours
    for (let k = 0; k < count; k++) {
      const theta = (2 * Math.PI * k) / count + offset
      positions[i * 3] = Math.cos(theta) * r
      positions[i * 3 + 1] = y
      positions[i * 3 + 2] = Math.sin(theta) * r
      ringOf[i] = rings === 1 ? 0 : ring / (rings - 1)
      seeds[i] = Math.random()
      i++
    }
  })
  return { positions, ringOf, seeds }
}

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uLevel;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uCalm;
uniform float uSwirl;
uniform float uSize;
attribute float aRing;
attribute float aSeed;
varying float vDepth;
varying float vMix;

void main() {
  vec3 p = position;
  float equator = 1.0 - abs(p.y);
  // Thinking: each ring turns at its own speed, so the rings slide past each other.
  float turn = uSwirl * uTime * (0.6 + 2.4 * fract(aRing * 7.31));
  float c = cos(turn);
  float s = sin(turn);
  p.xz = mat2(c, -s, s, c) * p.xz;

  // Each ring moves in and out on its own beat: a wave that runs from pole to pole, plus a
  // second slower one the other way, so neighbouring rings never move together.
  float pace = mix(1.7, 0.9, uCalm);
  float waveA = sin(uTime * pace - aRing * 14.0);
  float waveB = sin(uTime * pace * 0.63 + aRing * 9.0 + 1.7);
  float band = uBass * equator + uHigh * (1.0 - equator) + uMid * 0.5;
  float amp = mix(0.04, 0.025, uCalm) + band * 0.16 + uLevel * 0.06;
  float push = (waveA * 0.65 + waveB * 0.35) * amp;
  float shimmer = sin(aSeed * 40.0 + uTime * 9.0) * uHigh * 0.035;
  p *= 1.0 + push + shimmer - uLevel * 0.04;

  vec4 view = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  vDepth = clamp((-view.z - 3.4) / 2.0, 0.0, 1.0);
  vMix = clamp(0.5 + waveA * 0.35 + band * 0.4, 0.0, 1.0);
  float near = mix(1.35, 0.55, vDepth);
  gl_PointSize = uSize * near * (0.8 + aSeed * 0.35) * (1.0 + uHigh * 0.4) / -view.z;
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uEdge;
varying float vDepth;
varying float vMix;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  if (r > 0.5) discard;
  float soft = smoothstep(0.5, 0.1, r);
  float alpha = soft * mix(1.0, 0.16, vDepth);
  gl_FragColor = vec4(mix(uCore, uEdge, vMix), alpha);
}
`

/** Any CSS colour (hex, var() result, oklch…) as a three.js colour, through a 1×1 canvas. */
function cssColour(value: string, into: Color): void {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext('2d')
  if (ctx === null) return
  ctx.fillStyle = value
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  into.setRGB(r / 255, g / 255, b / 255)
}

/**
 * The point sphere, drawn with three.js on a transparent canvas that fills its box. It reads
 * `read()` once a frame and eases toward it, so sound and colour changes glide. It draws nothing
 * while `paused`; with `still` (Reduce motion) it turns, moves and reacts at half the pace.
 */
export default function PointSphere({
  read,
  paused,
  still,
  className,
}: {
  read: (now: number) => SphereFrame
  paused: boolean
  still: boolean
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const readRef = useRef(read)
  readRef.current = read
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const stillRef = useRef(still)
  stillRef.current = still
  const wake = useRef<() => void>(() => undefined)

  useEffect(() => {
    const element = box.current
    if (element === null) return
    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'low-power' })
    } catch {
      return // no WebGL here: Home simply has no sphere
    }
    renderer.setClearColor(0x000000, 0)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    const canvas = renderer.domElement
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.display = 'block'
    element.appendChild(canvas)

    const scene = new Scene()
    const camera = new PerspectiveCamera(35, 1, 0.1, 20)
    camera.position.z = 4.4

    const layout = ringLayout(element.clientWidth)
    const { positions, ringOf, seeds } = ringPoints(layout.rings, layout.widest)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('aRing', new Float32BufferAttribute(ringOf, 1))
    geometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 1))
    const uniforms = {
      uTime: { value: 0 },
      uLevel: { value: 0 },
      uBass: { value: 0 },
      uMid: { value: 0 },
      uHigh: { value: 0 },
      uCalm: { value: 0 },
      uSwirl: { value: 0 },
      uSize: { value: 10 },
      uCore: { value: new Color() },
      uEdge: { value: new Color() },
    }
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms,
      transparent: true,
      depthWrite: false,
    })
    const points = new Points(geometry, material)
    points.rotation.x = 0.42
    points.rotation.z = -0.12
    scene.add(points)

    const target = { core: new Color(), edge: new Color() }
    let tones = ['', '']
    let shown: Bands = { ...SILENCE }
    let frame = 0
    let last = 0
    let clock = 0
    let lastDraw = 0

    function resize() {
      const width = Math.max(1, element?.clientWidth ?? 1)
      const height = Math.max(1, element?.clientHeight ?? 1)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      uniforms.uSize.value = Math.min(width, height) * 0.04 * renderer.getPixelRatio()
    }
    resize()
    const observer = new ResizeObserver(() => {
      resize()
      draw(performance.now(), true)
    })
    observer.observe(element)

    function draw(now: number, force = false) {
      const elapsed = last === 0 ? 16 : Math.min(100, now - last)
      last = now
      const next = readRef.current(now)
      // Reduce motion: the same sphere, slower and gentler, never frozen (it can be turned off
      // in Settings → Appearance instead).
      const gentle = stillRef.current ? 0.5 : 1
      if (next.tones[0] !== tones[0] || next.tones[1] !== tones[1]) {
        tones = next.tones
        cssColour(tones[0], target.core)
        cssColour(tones[1], target.edge)
        force = true
      }
      const k = 1 - Math.exp(-elapsed / 400)
      uniforms.uCore.value.lerp(target.core, k)
      uniforms.uEdge.value.lerp(target.edge, k)
      if (next.slow && !force && now - lastDraw < 32) {
        last = now - elapsed // keep the clock running on frames we skip
        return
      }
      clock += (elapsed / 1000) * gentle
      shown = {
        level: settle(shown.level, next.bands.level * gentle, elapsed),
        bass: settle(shown.bass, next.bands.bass * gentle, elapsed),
        mid: settle(shown.mid, next.bands.mid * gentle, elapsed),
        high: settle(shown.high, next.bands.high * gentle, elapsed),
      }
      uniforms.uTime.value = clock
      uniforms.uLevel.value = shown.level
      uniforms.uBass.value = shown.bass
      uniforms.uMid.value = shown.mid
      uniforms.uHigh.value = shown.high
      uniforms.uCalm.value += (next.calm - uniforms.uCalm.value) * k
      uniforms.uSwirl.value += (next.swirl - uniforms.uSwirl.value) * k
      // One turn in about 18 s at rest (30 s in Voice), faster with the sound.
      const spin = (0.35 - 0.14 * uniforms.uCalm.value + shown.level * 0.6) * gentle
      points.rotation.y += spin * (elapsed / 1000)
      lastDraw = now
      renderer.render(scene, camera)
    }

    function loop(now: number) {
      frame = 0
      if (pausedRef.current) return
      draw(now)
      frame = window.requestAnimationFrame(loop)
    }
    wake.current = () => {
      if (frame === 0 && !pausedRef.current) {
        last = 0
        frame = window.requestAnimationFrame(loop)
      }
    }
    wake.current()

    return () => {
      window.cancelAnimationFrame(frame)
      wake.current = () => undefined
      observer.disconnect()
      geometry.dispose()
      material.dispose()
      renderer.dispose()
      canvas.remove()
    }
  }, [])

  // Pausing stops the loop at its next frame; un-pausing starts it again.
  useEffect(() => {
    if (!paused) wake.current()
  }, [paused])

  return <div ref={box} aria-hidden className={className} />
}
