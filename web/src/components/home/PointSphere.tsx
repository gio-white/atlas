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

/** Points on the sphere: fewer on small screens, where the sphere is smaller too. */
export function pointCount(width: number): number {
  return width < 520 ? 3200 : 6400
}

/** Points spread evenly over a unit sphere (a Fibonacci lattice), with one random number each. */
export function spherePoints(count: number): { positions: Float32Array; seeds: Float32Array } {
  const positions = new Float32Array(count * 3)
  const seeds = new Float32Array(count)
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < count; i++) {
    // A little jitter and a thin shell, so the lattice doesn't read as a grid or bunch at the poles.
    const y = Math.max(-1, Math.min(1, 1 - ((i + (Math.random() - 0.5) * 0.4) / (count - 1)) * 2))
    const shell = 1 + (Math.random() - 0.5) * 0.05
    const r = Math.sqrt(1 - y * y) * shell
    const theta = golden * i + (Math.random() - 0.5) * 0.08
    positions[i * 3] = Math.cos(theta) * r
    positions[i * 3 + 1] = y * shell
    positions[i * 3 + 2] = Math.sin(theta) * r
    seeds[i] = Math.random()
  }
  return { positions, seeds }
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
attribute float aSeed;
varying float vDepth;
varying float vMix;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

void main() {
  vec3 p = position;
  // Thinking: bands of points stream around the axis, faster near the equator.
  float turn = uSwirl * (uTime * 1.4 + (1.0 - abs(p.y)) * 2.2);
  float c = cos(turn);
  float s = sin(turn);
  p.xz = mat2(c, -s, s, c) * p.xz;

  float pace = mix(0.35, 0.15, uCalm);
  float n = noise(p * 1.7 + vec3(0.0, uTime * pace, uTime * pace * 0.6)) - 0.5;
  float breathe = sin(uTime * mix(1.1, 0.6, uCalm)) * mix(0.035, 0.018, uCalm);
  float ripple = sin(aSeed * 40.0 + uTime * 7.0) * uHigh * 0.05;
  float push = breathe + n * (0.08 + uBass * 0.5 + uMid * 0.18) + ripple;
  // A loud moment draws the sphere in a little before it swells.
  p *= 1.0 + push - uLevel * 0.05;

  vec4 view = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  vDepth = clamp((-view.z - 3.4) / 2.0, 0.0, 1.0);
  vMix = clamp(n * 1.6 + 0.5 + uBass * 0.3, 0.0, 1.0);
  gl_PointSize = uSize * (0.55 + aSeed * 0.7) * (1.0 + uHigh * 0.5) / -view.z;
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
  float alpha = soft * mix(0.95, 0.22, vDepth);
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
 * while `paused`; with `still` (Reduce motion) it neither turns nor breathes and only redraws
 * when colours change.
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

    const { positions, seeds } = spherePoints(pointCount(element.clientWidth))
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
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
    points.rotation.x = 0.35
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
      const still = stillRef.current
      if (next.tones[0] !== tones[0] || next.tones[1] !== tones[1]) {
        tones = next.tones
        cssColour(tones[0], target.core)
        cssColour(tones[1], target.edge)
        if (still) {
          uniforms.uCore.value.copy(target.core)
          uniforms.uEdge.value.copy(target.edge)
        }
        force = true
      }
      const k = 1 - Math.exp(-elapsed / 400)
      uniforms.uCore.value.lerp(target.core, k)
      uniforms.uEdge.value.lerp(target.edge, k)
      if (next.slow && !force && now - lastDraw < 32) {
        last = now - elapsed // keep the clock running on frames we skip
        return
      }
      if (still) {
        // Reduce motion: one still sphere, redrawn only when something changes.
        if (!force && now - lastDraw < 250) return
        uniforms.uTime.value = 0
        uniforms.uLevel.value = 0
        uniforms.uBass.value = 0
        uniforms.uMid.value = 0
        uniforms.uHigh.value = 0
        uniforms.uSwirl.value = 0
      } else {
        clock += elapsed / 1000
        shown = {
          level: settle(shown.level, next.bands.level, elapsed),
          bass: settle(shown.bass, next.bands.bass, elapsed),
          mid: settle(shown.mid, next.bands.mid, elapsed),
          high: settle(shown.high, next.bands.high, elapsed),
        }
        uniforms.uTime.value = clock
        uniforms.uLevel.value = shown.level
        uniforms.uBass.value = shown.bass
        uniforms.uMid.value = shown.mid
        uniforms.uHigh.value = shown.high
        uniforms.uCalm.value += (next.calm - uniforms.uCalm.value) * k
        uniforms.uSwirl.value += (next.swirl - uniforms.uSwirl.value) * k
        const spin = (0.12 - 0.07 * uniforms.uCalm.value + shown.level * 0.25) * (elapsed / 1000)
        points.rotation.y += spin
      }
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
