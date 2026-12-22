import { useId } from 'react'

/**
 * The built-in focus images: calm scenes drawn as SVG, so they are sharp on any screen and add
 * nothing to download. They are artwork, so they keep their own colours in every theme.
 */

export type SceneId = 'dusk' | 'sea' | 'night'

export const SCENES: readonly { id: SceneId; label: string }[] = [
  { id: 'dusk', label: 'Dusk' },
  { id: 'sea', label: 'Sea' },
  { id: 'night', label: 'Night' },
]

const svg = {
  viewBox: '0 0 1600 1000',
  preserveAspectRatio: 'xMidYMid slice',
  className: 'size-full',
} as const

function Dusk() {
  const id = useId()
  return (
    <svg {...svg}>
      <title>Dusk</title>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e1b4b" />
          <stop offset="0.55" stopColor="#6d4aa8" />
          <stop offset="0.85" stopColor="#f2a65a" />
        </linearGradient>
        <radialGradient id={`${id}-sun`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff1d6" />
          <stop offset="0.4" stopColor="#ffd59a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ffb36b" stopOpacity="0" />
        </radialGradient>
        {/* The far ridge is solid, so the sun sets behind it, and warms toward the haze below. */}
        <linearGradient id={`${id}-far`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8757a6" />
          <stop offset="0.35" stopColor="#a7669f" />
        </linearGradient>
      </defs>
      <rect width="1600" height="1000" fill={`url(#${id}-sky)`} />
      <circle cx="1040" cy="640" r="260" fill={`url(#${id}-sun)`} />
      <circle cx="1040" cy="640" r="70" fill="#fff4e0" />
      <path
        d="M0 640 L180 520 L330 600 L520 440 L700 580 L860 500 L1040 610 L1230 470 L1420 590 L1600 520 L1600 1000 L0 1000Z"
        fill={`url(#${id}-far)`}
      />
      <path
        d="M0 720 L220 600 L420 700 L610 590 L820 710 L1010 620 L1210 720 L1400 630 L1600 700 L1600 1000 L0 1000Z"
        fill="#5b3f86"
      />
      <path
        d="M0 810 L260 700 L500 800 L760 710 L1000 820 L1260 730 L1600 820 L1600 1000 L0 1000Z"
        fill="#38295e"
      />
      <path
        d="M0 900 L300 820 L640 900 L940 840 L1280 910 L1600 860 L1600 1000 L0 1000Z"
        fill="#1d1638"
      />
    </svg>
  )
}

function Sea() {
  const id = useId()
  return (
    <svg {...svg}>
      <title>Sea</title>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9cc3d9" />
          <stop offset="0.7" stopColor="#f3d3bd" />
          <stop offset="1" stopColor="#f7c9a8" />
        </linearGradient>
        <linearGradient id={`${id}-water`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5d8fa8" />
          <stop offset="1" stopColor="#1f4459" />
        </linearGradient>
      </defs>
      <rect width="1600" height="620" fill={`url(#${id}-sky)`} />
      <circle cx="800" cy="560" r="90" fill="#fff3e6" opacity="0.95" />
      <rect y="600" width="1600" height="400" fill={`url(#${id}-water)`} />
      <g fill="#fff3e6" opacity="0.55">
        <rect x="730" y="618" width="140" height="4" rx="2" />
        <rect x="700" y="648" width="200" height="4" rx="2" opacity="0.8" />
        <rect x="750" y="684" width="100" height="3" rx="1.5" opacity="0.7" />
        <rect x="690" y="724" width="220" height="3" rx="1.5" opacity="0.5" />
        <rect x="760" y="772" width="80" height="3" rx="1.5" opacity="0.4" />
      </g>
      <g fill="none" stroke="#cfe3ec" strokeWidth="2" opacity="0.25">
        <path d="M120 760 q60 -14 120 0 t120 0" />
        <path d="M1180 820 q60 -14 120 0 t120 0" />
        <path d="M380 880 q60 -14 120 0 t120 0" />
        <path d="M1000 930 q60 -14 120 0 t120 0" />
      </g>
    </svg>
  )
}

/** Fixed star positions, so the sky is the same each time. */
const STARS = Array.from({ length: 90 }, (_, index) => {
  const x = (index * 977) % 1600
  const y = (index * 563) % 620
  const r = 0.8 + ((index * 37) % 10) / 8
  return { x, y, r, o: 0.35 + ((index * 53) % 60) / 100 }
})

function Night() {
  const id = useId()
  return (
    <svg {...svg}>
      <title>Night</title>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#070b1a" />
          <stop offset="0.7" stopColor="#14254a" />
          <stop offset="1" stopColor="#24406b" />
        </linearGradient>
        <radialGradient id={`${id}-moon`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#e8eefc" stopOpacity="0.35" />
          <stop offset="1" stopColor="#e8eefc" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1600" height="1000" fill={`url(#${id}-sky)`} />
      <g fill="#f4f6ff">
        {STARS.map((star) => (
          <circle key={`${star.x}-${star.y}`} cx={star.x} cy={star.y} r={star.r} opacity={star.o} />
        ))}
      </g>
      <circle cx="1220" cy="230" r="180" fill={`url(#${id}-moon)`} />
      <circle cx="1220" cy="230" r="54" fill="#eef2fd" />
      <path
        d="M0 760 C220 690 420 700 640 750 C860 800 1060 690 1300 700 C1440 706 1540 730 1600 745 L1600 1000 L0 1000Z"
        fill="#122140"
      />
      <path
        d="M0 850 C260 790 520 820 760 860 C1000 900 1240 820 1600 840 L1600 1000 L0 1000Z"
        fill="#0a1428"
      />
    </svg>
  )
}

export function Scene({ id }: { id: SceneId }) {
  if (id === 'sea') return <Sea />
  if (id === 'night') return <Night />
  return <Dusk />
}
