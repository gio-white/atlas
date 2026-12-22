import { motion } from 'motion/react'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'

import { MODE_ICONS } from '@/components/focus/modeIcons'
import { Glass } from '@/components/glass/Glass'
import { enterFocusFullscreen } from '@/components/shell/useFullscreen'
import { FOCUS_MODES, FOCUS_PATH, type FocusEntryState, type FocusModeId } from '@/lib/focus'
import { cn } from '@/lib/utils'

/**
 * The focus tools on Home (Clock, Timer, Music, Image): one glass rail with a tile per tool. The
 * corners are concentric: the tiles' 16px plus the rail's 6px padding is its 22px radius. A soft
 * highlight glides to the tile you point at or tab to, and its name slides out to the left; on
 * touch and on narrower screens the names sit under the icons. The tool used last keeps its icon
 * in the accent. `compact` is the row in the phone's clock bar: icons only, no glass of its own.
 */
export function FocusTools({
  label,
  last,
  from,
  compact = false,
}: {
  label: string
  /** The tool used last. */
  last: FocusModeId
  /** The page to come back to. */
  from: string
  compact?: boolean
}) {
  const highlight = useId()
  const [pointed, setPointed] = useState<FocusModeId | null>(null)
  const tiles = FOCUS_MODES.map((mode) => {
    const Icon = MODE_ICONS[mode.id]
    return (
      <Link
        key={mode.id}
        to={{ pathname: FOCUS_PATH, search: `?mode=${mode.id}` }}
        state={{ from } satisfies FocusEntryState}
        onClick={enterFocusFullscreen}
        onPointerEnter={(event) => event.pointerType === 'mouse' && setPointed(mode.id)}
        onFocus={() => setPointed(mode.id)}
        aria-label={mode.label}
        className={cn(
          'press group relative flex flex-col items-center justify-center gap-1 focus-visible:outline-none',
          compact ? 'size-9 rounded-[14px]' : 'tool-tile rounded-2xl',
          mode.id === last || pointed === mode.id ? 'text-ink' : 'text-[var(--glass-ink-dim)]',
        )}
      >
        {pointed === mode.id && (
          <motion.span
            aria-hidden
            layoutId={highlight}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="absolute inset-0 rounded-[inherit] bg-[var(--glass-fill-active)]"
          />
        )}
        <Icon
          className={cn(
            'relative shrink-0',
            compact ? 'size-[18px]' : 'size-5',
            mode.id === last && 'text-accent',
          )}
          aria-hidden
        />
        {!compact && (
          <span aria-hidden className="tool-name relative text-2xs font-medium">
            {mode.label}
          </span>
        )}
      </Link>
    )
  })
  const nav = {
    'aria-label': label,
    onPointerLeave: () => setPointed(null),
    onBlur: () => setPointed(null),
  }
  if (compact)
    return (
      <nav {...nav} className="flex items-center">
        {tiles}
      </nav>
    )
  return (
    <Glass
      as="nav"
      radius={22}
      {...nav}
      className="pointer-events-auto relative flex gap-1 rounded-[22px] p-1.5 max-lg:w-full max-lg:max-w-md lg:flex-col"
    >
      {tiles}
    </Glass>
  )
}
