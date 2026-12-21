import { useEffect, useState } from 'react'

import { Scene } from '@/components/focus/scenes'
import { loadOwnImage } from '@/lib/focusImageStore'
import { readHeroBackground, shownBackground } from '@/lib/homeHero'

/** Your own Home photo as an object URL, read once from this browser; null without one. */
function useOwnPhotoUrl(): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    let made: string | null = null
    void loadOwnImage('home').then((blob) => {
      if (cancelled || blob === null) return
      made = URL.createObjectURL(blob)
      setUrl(made)
    })
    return () => {
      cancelled = true
      if (made !== null) URL.revokeObjectURL(made)
    }
  }, [])
  return url
}

/**
 * The background you chose for Home (a scene, your own photo, or Plain), fixed behind the whole
 * screen with a soft wash, so a page's glass panels float over the same picture as Home's cards.
 * The page that uses it must be a stacking context (`isolate`). It only reads the choice;
 * Home's Style button changes it.
 */
export function ChosenBackdrop() {
  const [choice] = useState(readHeroBackground)
  const ownUrl = useOwnPhotoUrl()
  const shown = shownBackground(choice, ownUrl !== null)
  return (
    <>
      <div className="fixed inset-0 -z-20 bg-raised" aria-hidden>
        {shown === 'plain' ? null : shown === 'own' ? (
          ownUrl !== null && <img src={ownUrl} alt="" className="size-full object-cover" />
        ) : (
          <Scene id={shown} />
        )}
      </div>
      <div
        className="fixed inset-0 -z-10 bg-gradient-to-b from-canvas/75 via-canvas/75 to-canvas/85 dark:from-canvas/55 dark:via-canvas/55 dark:to-canvas/75"
        aria-hidden
      />
    </>
  )
}
