import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { GlassOrb, type OrbFrame } from '@/components/orb/GlassOrb'
import { brandTones, useBrand } from '@/lib/brand'
import { ORB_BANDS, orbState, orbTones, REST_COUNTER } from '@/lib/glassOrb'
import { readSound, useOrbPlayer } from '@/lib/orbPlayer'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { useVoicePhase, voiceLevel, voiceSpectrum } from '@/lib/voiceSignal'

function useDocumentHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.visibilityState === 'hidden')
  useEffect(() => {
    const onChange = () => setHidden(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return hidden
}

/**
 * The orb, following what Atlas is doing: your colour, greyed, at rest; brighter and swelling with
 * a sound (green while it follows an input or a tab); cyan-blue with your voice while Speak listens,
 * violet while Atlas works, then green, amber or red. While its menu shows an area it takes that
 * area's colour (`tint`).
 */
export function LiveOrb({
  paused = false,
  restFps,
  tint = null,
  className,
}: {
  /** Out of sight, so it need not be drawn. */
  paused?: boolean
  restFps?: number
  tint?: string | null
  className?: string
}) {
  const { playing, sourceName } = useOrbPlayer()
  const following = sourceName !== null
  const phase = useVoicePhase()
  const brandId = useBrand()
  const brand = useMemo(() => brandTones(brandId), [brandId])
  const still = useMediaQuery('(prefers-reduced-motion: reduce)')
  const hidden = useDocumentHidden()
  const bands = useRef(new Float32Array(ORB_BANDS))
  const state = orbState(playing, phase)

  const read = useCallback((): OrbFrame => {
    const into = bands.current
    let level = 0
    if (state === 'voice') {
      if (!voiceSpectrum(into)) into.fill(0)
      level = voiceLevel()
    } else {
      level = readSound(into)
    }
    const tones =
      tint !== null && state !== 'voice'
        ? ([tint, REST_COUNTER] as const)
        : orbTones(state, phase, brand, following)
    return { state, phase, tones, level, bands: into }
  }, [state, phase, brand, following, tint])

  return (
    <GlassOrb
      read={read}
      paused={paused || hidden}
      still={still}
      restFps={restFps}
      className={className}
    />
  )
}
