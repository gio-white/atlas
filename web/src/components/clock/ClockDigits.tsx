import { type CSSProperties, useEffect, useRef, useState } from 'react'

import { type ClockStyle, clockCells, FLIP_MS, steadyTime, useClockStyle } from '@/lib/clockStyle'
import { cn } from '@/lib/utils'

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/**
 * One split-flap card. The halves are drawn by CSS from `data-*` attributes, so the card adds no
 * text of its own. When the digit changes, the old top half falls and the new bottom half lands.
 */
function FlipCard({ char }: { char: string }) {
  const [shown, setShown] = useState(char)
  const [previous, setPrevious] = useState(char)
  const [flip, setFlip] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    if (char === shown) return
    clearTimeout(timer.current)
    if (prefersReducedMotion()) {
      setPrevious(char)
      setShown(char)
      return
    }
    setPrevious(shown)
    setShown(char)
    setFlip((count) => count + 1)
    timer.current = setTimeout(() => setPrevious(char), FLIP_MS)
  }, [char, shown])

  useEffect(() => () => clearTimeout(timer.current), [])

  const flipping = previous !== shown
  return (
    <span className="flip-card" data-top={shown} data-bottom={flipping ? previous : shown}>
      {flipping && (
        <span key={flip} className="flip-flap" data-top={previous} data-bottom={shown} />
      )}
    </span>
  )
}

export type ClockDigitsProps = {
  /** The time as written, such as "09:41" or "24:59". */
  value: string
  /** Set beside the digits, smaller: "AM" / "PM". */
  suffix?: string | null
  /** The element the face is drawn in (`time` for a clock, `span` inside a timer). */
  as?: 'time' | 'span'
  /**
   * `image`: light cards over a photo; `theme`: follows the app's theme; `glass`: translucent
   * glass tiles inside a glass pane (Home's hero).
   */
  tone?: 'theme' | 'image' | 'glass'
  /** Overrides the device's clock style (Settings decides it otherwise). */
  styleOverride?: ClockStyle
  className?: string
  style?: CSSProperties
}

/**
 * Every time Atlas shows large: the Home hero, Focus → Clock and Image, and the Timer. Size it
 * with `font-size` on `className`; the cards scale with it. Screen readers get the plain text.
 */
export function ClockDigits({
  value,
  suffix = null,
  as: Tag = 'span',
  tone = 'theme',
  styleOverride,
  className,
  style,
}: ClockDigitsProps) {
  const deviceStyle = useClockStyle()
  const clockStyle = styleOverride ?? deviceStyle
  const steady = steadyTime(value)

  if (clockStyle === 'plain') {
    return (
      <Tag
        className={cn(
          'relative inline-flex items-start font-display leading-none font-medium tracking-tight tabular-nums',
          className,
        )}
        style={style}
        data-clock-style="plain"
      >
        {steady}
        {suffix !== null && (
          <span className="absolute top-[0.2em] left-full ml-[0.15em] text-[0.25em] font-normal tracking-normal opacity-70">
            {suffix}
          </span>
        )}
      </Tag>
    )
  }

  return (
    <Tag
      className={cn('flip-face', className)}
      style={style}
      data-clock-style="flip"
      data-tone={tone}
    >
      <span className="sr-only">
        {value}
        {suffix !== null && ` ${suffix}`}
      </span>
      <span className="flip-row" aria-hidden>
        {clockCells(steady).map((cell) =>
          cell.kind === 'colon' ? (
            <span key={cell.key} className="flip-colon" />
          ) : (
            <FlipCard key={cell.key} char={cell.char} />
          ),
        )}
        {suffix !== null && <span className="flip-suffix">{suffix}</span>}
      </span>
    </Tag>
  )
}
