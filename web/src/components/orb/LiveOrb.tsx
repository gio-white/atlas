import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { GlassOrb, type OrbFrame } from '@/components/orb/GlassOrb'
import { brandTones, useBrand } from '@/lib/brand'
import { ORB_RIBBONS, orbState, orbTones } from '@/lib/glassOrb'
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
 * a sound; cyan-blue with your voice while Speak listens, violet while Atlas works, then green,
 * amber or red. Home's large orb and the floating one are both this.
 */
export function LiveOrb({
  paused = false,
  restFps,
  onLevel,
  className,
}: {
  paused?: boolean
  restFps?: number
  onLevel?: (level: number, bands: ArrayLike<number>) => void
  className?: string
}) {
  const { playing } = useOrbPlayer()
  const phase = useVoicePhase()
  const brandId = useBrand()
  const brand = useMemo(() => brandTones(brandId), [brandId])
  const still = useMediaQuery('(prefers-reduced-motion: reduce)')
  const hidden = useDocumentHidden()
  const bands = useRef(new Float32Array(ORB_RIBBONS))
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
    return { state, phase, tones: orbTones(state, phase, brand), level, bands: into }
  }, [state, phase, brand])

  return (
    <GlassOrb
      read={read}
      paused={paused || hidden}
      still={still}
      restFps={restFps}
      onLevel={onLevel}
      className={className}
    />
  )
}
