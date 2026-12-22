import { AudioLines, Clock, Image, type LucideIcon, Timer } from 'lucide-react'

import type { FocusModeId } from '@/lib/focus'

/** One icon per focus tool, the same on Home and in the focus space's switcher. */
export const MODE_ICONS: Record<FocusModeId, LucideIcon> = {
  clock: Clock,
  timer: Timer,
  music: AudioLines,
  image: Image,
}
