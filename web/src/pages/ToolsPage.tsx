import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { useMinute } from '@/components/focus/ClockMode'
import { MODE_ICONS } from '@/components/focus/modeIcons'
import { Scene } from '@/components/focus/scenes'
import '@/components/focus/tools.css'
import { Glass } from '@/components/glass/Glass'
import { PageHeader } from '@/components/PageState'
import { enterFocusFullscreen } from '@/components/shell/useFullscreen'
import {
  clockFace,
  FOCUS_MODES,
  FOCUS_PATH,
  type FocusEntryState,
  type FocusModeId,
} from '@/lib/focus'

const WORDS: Record<FocusModeId, string> = {
  clock: 'The time, full screen',
  timer: 'Focus and break rounds',
  music: 'Background sound',
  image: 'A calm picture, full screen',
}

const WAVE = [30, 55, 80, 48, 92, 64, 100, 70, 44, 78, 52, 28]

/** Tools: the focus space's four tools, each with a small picture of itself. Each opens the focus
 * space in that tool and full screen, and Exit comes back here. */
export function ToolsPage() {
  const { pathname, search } = useLocation()
  const pictures: Record<FocusModeId, ReactNode> = {
    clock: <Now />,
    timer: (
      <svg viewBox="0 0 120 120" fill="none" className="tool-timer" aria-hidden="true">
        <circle cx="60" cy="60" r="50" />
        <circle
          cx="60"
          cy="60"
          r="50"
          pathLength="100"
          strokeDasharray="68 100"
          transform="rotate(-90 60 60)"
          data-fill
        />
        <text x="60" y="68" textAnchor="middle">
          25:00
        </text>
      </svg>
    ),
    music: (
      <span className="tool-wave">
        {WAVE.map((height, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
          <i key={index} style={{ height: `${height}%` }} />
        ))}
      </span>
    ),
    image: (
      <span className="block size-full *:size-full *:object-cover">
        <Scene id="sea" />
      </span>
    ),
  }
  return (
    <>
      <PageHeader title="Tools" />
      <ul aria-label="Tools" className="tools-page">
        {FOCUS_MODES.map((mode) => {
          const Icon = MODE_ICONS[mode.id]
          return (
            <li key={mode.id}>
              <Glass
                as={Link}
                variant="panel"
                radius={32}
                to={{ pathname: FOCUS_PATH, search: `?mode=${mode.id}` }}
                state={{ from: pathname + search } satisfies FocusEntryState}
                onClick={enterFocusFullscreen}
                className="press relative grid h-full content-start gap-3 rounded-card p-3 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none md:gap-4 md:p-3.5 md:pb-4.5"
              >
                <span aria-hidden className="tool-picture">
                  {pictures[mode.id]}
                </span>
                <span className="flex items-center gap-2.5 px-1 md:gap-3 md:px-1.5">
                  <Icon className="size-5 shrink-0 text-accent" aria-hidden />
                  <span className="grid">
                    <span className="text-base font-semibold text-ink">{mode.label}</span>
                    <span className="text-xs text-muted md:text-sm">{WORDS[mode.id]}</span>
                  </span>
                </span>
              </Glass>
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** The time now; alone, so the page does not draw again each minute. */
function Now() {
  return (
    <span className="font-display text-3xl font-semibold tracking-tight text-ink tabular-nums md:text-[3.2rem]">
      {clockFace(useMinute()).time}
    </span>
  )
}
