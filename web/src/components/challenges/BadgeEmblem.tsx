import {
  BookOpen,
  Flame,
  Footprints,
  Leaf,
  type LucideIcon,
  Moon,
  Mountain,
  Star,
  Sunrise,
  Target,
  Zap,
} from 'lucide-react'

import type { ChallengeTier } from '@/lib/api'
import { TIER_LABEL, tierColor } from '@/lib/challenges'
import { cn } from '@/lib/utils'

/** The emblems a challenge can carry (`BADGES` in `src/atlas/domain/challenges.py`). */
export const BADGE_ICONS: Record<string, LucideIcon> = {
  flame: Flame,
  sunrise: Sunrise,
  moon: Moon,
  book: BookOpen,
  run: Footprints,
  mountain: Mountain,
  bolt: Zap,
  leaf: Leaf,
  target: Target,
  star: Star,
}

export const BADGE_NAMES = Object.keys(BADGE_ICONS)

/**
 * A challenge's badge: its emblem on a hexagonal medal. Earned, the medal takes the tier's metal;
 * not earned (yet), it is a quiet outline, so a shelf of badges reads at a glance.
 */
export function BadgeEmblem({
  badge,
  tier,
  earned = tier !== null,
  size = 56,
  className,
}: {
  badge: string
  tier: ChallengeTier | null
  earned?: boolean
  size?: number
  className?: string
}) {
  const Icon = BADGE_ICONS[badge] ?? Star
  const color = earned ? tierColor(tier) : 'var(--muted)'
  const label = earned && tier !== null ? `${TIER_LABEL[tier]} badge` : 'Badge not earned yet'
  return (
    <span
      role="img"
      aria-label={label}
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 56 56"
        className="absolute inset-0 size-full"
        aria-hidden
        role="presentation"
      >
        <polygon
          points="28,3 50,15.5 50,40.5 28,53 6,40.5 6,15.5"
          fill={earned ? color : 'transparent'}
          fillOpacity={earned ? 0.22 : 0}
          stroke={color}
          strokeOpacity={earned ? 0.9 : 0.45}
          strokeWidth={earned ? 2.5 : 1.5}
          strokeDasharray={earned ? undefined : '3 3'}
          strokeLinejoin="round"
        />
        {earned && (
          <polygon
            points="28,9 44.5,18.5 44.5,37.5 28,47 11.5,37.5 11.5,18.5"
            fill="none"
            stroke={color}
            strokeOpacity={0.45}
            strokeWidth={1}
            strokeLinejoin="round"
          />
        )}
      </svg>
      <Icon
        className="relative"
        style={{ color, width: size * 0.4, height: size * 0.4, opacity: earned ? 1 : 0.6 }}
        aria-hidden
      />
    </span>
  )
}
