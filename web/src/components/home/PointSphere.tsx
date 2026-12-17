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

import { BandSprings, SPHERE_COLS, SPHERE_ROWS, sectionBand } from '@/lib/homeSphere'
import { SPECTRUM_BANDS } from '@/lib/spectrum'

/** What the sphere shows on one frame, read by the draw loop. */
export interface SphereFrame {
  /** How far each frequency band's section should pop, 0 … 1 (`SpectrumFollower`); low first. */
  spectrum: ArrayLike<number>
  /** Core and edge colours, as any CSS colour. */
  tones: [string, string]
  /** 0 lively … 1 quiet: a slower turn. */
  calm: number
  /** 0 … 1: Atlas is thinking, the sphere turns a little faster. */
  swirl: number
  /** Nothing to react to and out of the way: 30 frames a second is plenty. */
  slow?: boolean
}

/** Points on the sphere: fewer on small screens, where the sphere is smaller too. */
export function pointCount(width: number): number {
  return width < 520 ? 3600 : 7200
}

/**
 * Points spread evenly over a unit sphere (a Fibonacci lattice). Each belongs to one of the
 * 12 × 12 sections (rows by latitude, columns by longitude) and carries that section's band
 * (`sectionBand`) and a dome weight: 1 at the section's middle, falling smoothly to 0 at its
 * edges, so a section pops as a soft dome and its border stays on the sphere.
 */
export function spherePoints(count: number): {
  positions: Float32Array
  band: Float32Array
  dome: Float32Array
} {
  const positions = new Float32Array(count * 3)
  const band = new Float32Array(count)
  const dome = new Float32Array(count)
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < count; i++) {
    const y = 1 - ((i + 0.5) / count) * 2
    const r = Math.sqrt(1 - y * y)
    const theta = (golden * i) % (2 * Math.PI)
    positions[i * 3] = Math.cos(theta) * r
    positions[i * 3 + 1] = y
    positions[i * 3 + 2] = Math.sin(theta) * r
    const v = (Math.acos(y) / Math.PI) * SPHERE_ROWS
    const u = (theta / (2 * Math.PI)) * SPHERE_COLS
    const row = Math.min(SPHERE_ROWS - 1, Math.floor(v))
    const col = Math.min(SPHERE_COLS - 1, Math.floor(u))
    band[i] = sectionBand(row, col)
    dome[i] = Math.sin(Math.PI * (v - row)) * Math.sin(Math.PI * (u - col))
  }
  return { positions, band, dome }
}

const VERTEX = /* glsl */ `
// The 144 section offsets, four to a vec4 so they fit any GPU's uniform space.
uniform vec4 uBands[${SPECTRUM_BANDS / 4}];
uniform float uTime;
uniform float uSize;
attribute float aBand;
attribute float aDome;
varying float vDepth;
varying float vLift;

void main() {
  int b = int(aBand + 0.5);
  float lift = uBands[b / 4][b % 4] * aDome;
  // At rest, a breath of under 1% so the sphere never looks frozen.
  float breathe = sin(uTime * 0.8) * 0.006;
  vec3 p = position * (1.0 + lift + breathe);

  vec4 view = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  vDepth = clamp((-view.z - 3.4) / 2.0, 0.0, 1.0);
  vLift = clamp(lift * 9.0, 0.0, 1.0);
  gl_PointSize = uSize * mix(1.35, 0.55, vDepth) * (1.0 + vLift * 0.5) / -view.z;
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uEdge;
varying float vDepth;
varying float vLift;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  if (r > 0.5) discard;
  float soft = smoothstep(0.5, 0.12, r);
  float alpha = soft * mix(1.0, 0.18, vDepth);
  gl_FragColor = vec4(mix(uCore, uEdge, vLift * 0.8 + vDepth * 0.2), alpha);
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
 * The point sphere, drawn with three.js on a transparent canvas that fills its box. It turns on
 * all three axes, each at its own slow pace. Each frame it reads `read()`: each of the 144
 * frequency bands pops its own section of the sphere as a soft dome, through a spring and
 * damper (`BandSprings`), so a section eases out and settles back softly. It draws nothing while
 * `paused`; with `gentle` (Reduce motion) it turns and reacts at half the pace and strength.
 */
export default function PointSphere({
  read,
  paused,
  gentle,
  className,
}: {
  read: (now: number) => SphereFrame
  paused: boolean
  gentle: boolean
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const readRef = useRef(read)
  readRef.current = read
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const gentleRef = useRef(gentle)
  gentleRef.current = gentle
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

    const { positions, band, dome } = spherePoints(pointCount(element.clientWidth))
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('aBand', new Float32BufferAttribute(band, 1))
    geometry.setAttribute('aDome', new Float32BufferAttribute(dome, 1))
    const springs = new BandSprings()
    const uniforms = {
      uBands: { value: springs.offsets },
      uTime: { value: 0 },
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
    scene.add(points)

    const target = { core: new Color(), edge: new Color() }
    let tones = ['', '']
    let frame = 0
    let last = 0
    let clock = 0
    let lastDraw = 0
    let calm = 0
    let swirl = 0

    function resize() {
      const width = Math.max(1, element?.clientWidth ?? 1)
      const height = Math.max(1, element?.clientHeight ?? 1)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      uniforms.uSize.value = Math.min(width, height) * 0.045 * renderer.getPixelRatio()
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
      const pace = gentleRef.current ? 0.5 : 1
      if (next.tones[0] !== tones[0] || next.tones[1] !== tones[1]) {
        tones = next.tones
        cssColour(tones[0], target.core)
        cssColour(tones[1], target.edge)
        force = true
      }
      const k = 1 - Math.exp(-elapsed / 400)
      uniforms.uCore.value.lerp(target.core, k)
      uniforms.uEdge.value.lerp(target.edge, k)
      springs.step(next.spectrum, elapsed, pace)
      if (next.slow && !force && now - lastDraw < 32) return
      const seconds = (Math.min(100, lastDraw === 0 ? elapsed : now - lastDraw) / 1000) * pace
      clock += seconds
      calm += (next.calm - calm) * k
      swirl += (next.swirl - swirl) * k
      // Three slow turns at different paces, so the sphere tumbles gently in 3D: about one
      // turn in 20 s around its upright axis (30 s in Voice, 12 s while thinking).
      const speed = 1 - 0.35 * calm + 0.7 * swirl
      points.rotation.y += 0.32 * speed * seconds
      points.rotation.x = 0.35 + Math.sin(clock * 0.13) * 0.3
      points.rotation.z = Math.sin(clock * 0.09 + 1.3) * 0.22
      uniforms.uTime.value = clock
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
        lastDraw = 0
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
