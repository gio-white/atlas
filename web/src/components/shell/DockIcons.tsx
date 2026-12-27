import { motion, type Transition, type Variants } from 'motion/react'
import type { ReactNode } from 'react'

import type { DestinationId } from '@/lib/nav'

/**
 * The dock's seven icons, drawn after Lucide's (House, Map, Repeat, ChartColumn, Library, Timer,
 * Settings) but split into parts that move. Each part follows the variant of the tile around it
 * (`rest` or `play`): the roof lifts, the map unfolds, the arrows shift apart, the bars wave,
 * the leaning book stands up, the timer's hand sweeps, the gear turns a quarter. With reduced motion the tile never plays.
 */

const SPRING: Transition = { type: 'spring', stiffness: 420, damping: 22, mass: 0.7 }

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="dock-icon"
    >
      {children}
    </svg>
  )
}

const lift: Variants = { rest: { y: 0, transition: SPRING }, play: { y: -1.6, transition: SPRING } }

function HomeIcon() {
  return (
    <Svg>
      <path d="M5 9.5V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9.5" />
      <path d="M10 21v-6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v6" />
      <motion.path variants={lift} d="M3 10.5 11.36 3.4a1 1 0 0 1 1.28 0L21 10.5" />
    </Svg>
  )
}

const unfold: Variants = {
  rest: { scaleX: 1, transition: SPRING },
  play: { scaleX: 1.09, transition: SPRING },
}
const foldLeft: Variants = {
  rest: { x: 0, transition: SPRING },
  play: { x: -0.5, transition: SPRING },
}
const foldRight: Variants = {
  rest: { x: 0, transition: SPRING },
  play: { x: 0.5, transition: SPRING },
}

function MapIcon() {
  return (
    <Svg>
      <motion.g variants={unfold} style={{ originX: 0.5 }}>
        <path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z" />
        <motion.path variants={foldRight} d="M15 5.764v15" />
        <motion.path variants={foldLeft} d="M9 3.236v15" />
      </motion.g>
    </Svg>
  )
}

const shiftRight: Variants = {
  rest: { x: 0, transition: SPRING },
  play: { x: 1.8, transition: SPRING },
}
const shiftLeft: Variants = {
  rest: { x: 0, transition: SPRING },
  play: { x: -1.8, transition: SPRING },
}

function SwapIcon() {
  return (
    <Svg>
      <motion.g variants={shiftRight}>
        <path d="m17 2 4 4-4 4" />
        <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
      </motion.g>
      <motion.g variants={shiftLeft}>
        <path d="m7 22-4-4 4-4" />
        <path d="M21 13v1a4 4 0 0 1-4 4H3" />
      </motion.g>
    </Svg>
  )
}

/** One bar of the chart: dips and rises once, a little after the bar before it. */
function wave(index: number): Variants {
  return {
    rest: { scaleY: 1, transition: { duration: 0.2 } },
    play: {
      scaleY: [1, 0.45, 1.08, 1],
      transition: { duration: 0.55, delay: index * 0.07, ease: [0.22, 1, 0.36, 1] },
    },
  }
}

function ChartIcon() {
  const bottom = { originY: 1 }
  return (
    <Svg>
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <motion.path variants={wave(0)} style={bottom} d="M8 17v-3" />
      <motion.path variants={wave(1)} style={bottom} d="M13 17V5" />
      <motion.path variants={wave(2)} style={bottom} d="M18 17V9" />
    </Svg>
  )
}

const standUp: Variants = {
  rest: { rotate: 0, transition: SPRING },
  play: { rotate: -14, transition: SPRING },
}

function BooksIcon() {
  return (
    <Svg>
      <path d="M4 4v16" />
      <path d="M8 8v12" />
      <path d="M12 6v14" />
      {/* Turns about its foot (the bottom right of its box) until it stands nearly upright. */}
      <motion.path variants={standUp} style={{ originX: 1, originY: 1 }} d="m16 6 4 14" />
    </Svg>
  )
}

const sweep: Variants = {
  rest: { rotate: 0, transition: SPRING },
  play: { rotate: 90, transition: SPRING },
}

function TimerIcon() {
  return (
    <Svg>
      <path d="M10 2h4" />
      <circle cx="12" cy="14" r="8" />
      {/* Turns about the foot of the hand, the middle of the dial. */}
      <motion.path variants={sweep} style={{ originX: 0, originY: 1 }} d="m12 14 3-3" />
    </Svg>
  )
}

const spin: Variants = {
  rest: { rotate: 0, transition: { type: 'spring', stiffness: 220, damping: 20 } },
  play: { rotate: 90, transition: { type: 'spring', stiffness: 220, damping: 20 } },
}

function GearIcon() {
  return (
    <Svg>
      <motion.g variants={spin} style={{ originX: 0.5, originY: 0.5 }}>
        <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
        <circle cx="12" cy="12" r="3" />
      </motion.g>
    </Svg>
  )
}

export const DOCK_ICONS: Record<DestinationId, () => ReactNode> = {
  home: HomeIcon,
  quests: MapIcon,
  habits: SwapIcon,
  stats: ChartIcon,
  library: BooksIcon,
  tools: TimerIcon,
  settings: GearIcon,
}
