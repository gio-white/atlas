import { useEffect, useRef, useState } from 'react'

import { Scene } from '@/components/focus/scenes'
import { loadOwnImage } from '@/lib/focusImageStore'
import { HOME_BACKGROUND_EVENT, readHeroBackground, shownBackground } from '@/lib/homeHero'
import { cn } from '@/lib/utils'

/** The picture is drawn this many pixels across; stretched over the screen, that is a blur. */
const SOFT_WIDTH = 72
const SOFT_HEIGHT = 45

/** A drawn scene as an image file. It needs a size of its own: Firefox draws nothing without. */
function sceneFile(holder: HTMLElement | null): Blob | null {
  const drawing = holder?.querySelector('svg')?.cloneNode(true) as SVGSVGElement | undefined
  if (drawing === undefined) return null
  drawing.setAttribute('width', '1600')
  drawing.setAttribute('height', '1000')
  return new Blob([new XMLSerializer().serializeToString(drawing)], { type: 'image/svg+xml' })
}

/** Draws an image at `url` over the whole canvas, cropped like `object-fit: cover`. */
async function drawCover(canvas: HTMLCanvasElement, url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  const context = canvas.getContext('2d')
  if (context === null) return
  const scale = Math.max(canvas.width / image.width, canvas.height / image.height)
  const [width, height] = [image.width * scale, image.height * scale]
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
}

/**
 * The background you chose for Home (a scene, your own photo, or Plain), fixed behind the whole
 * screen under a soft wash, so a page's cards float over the same picture as Home's. It is drawn
 * once, tiny, and stretched, which blurs it for free: the cards over it look frosted without each
 * blurring the page behind it again on every frame (`main[data-calm]` in `index.css`).
 * The page that uses it must be a stacking context (`isolate`). It only reads the choice;
 * Home's Style button or Settings > Appearance changes it.
 * While `hidden` it stays drawn, out of sight, so it can fade in and out as Home gives way to a page.
 */
export function ChosenBackdrop({ hidden = false }: { hidden?: boolean }) {
  const [choice, setChoice] = useState(readHeroBackground)
  const [drawn, setDrawn] = useState(false)
  const [own, setOwn] = useState<Blob | null>(null)
  const shown = shownBackground(choice, own !== null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<HTMLDivElement>(null)

  // Coming back into sight, it shows what was chosen in the meantime.
  useEffect(() => {
    if (hidden) return
    let cancelled = false
    const read = () => {
      setChoice(readHeroBackground())
      void loadOwnImage('home').then((blob) => {
        if (!cancelled) setOwn(blob)
      })
    }
    read()
    window.addEventListener(HOME_BACKGROUND_EVENT, read)
    return () => {
      cancelled = true
      window.removeEventListener(HOME_BACKGROUND_EVENT, read)
    }
  }, [hidden])

  useEffect(() => {
    if (shown === 'plain' || canvas.current === null) return
    const source = shown === 'own' ? own : sceneFile(scene.current)
    if (source === null) return
    const url = URL.createObjectURL(source)
    // A picture that cannot be read leaves the plain colour behind the page.
    drawCover(canvas.current, url)
      .then(() => setDrawn(true))
      .catch(() => undefined)
      .finally(() => URL.revokeObjectURL(url))
  }, [shown, own])

  const fade = cn('transition-[opacity,visibility] duration-300', hidden && 'invisible opacity-0')
  return (
    <>
      <div className={cn('fixed inset-0 -z-20 bg-raised', fade)} aria-hidden>
        {shown !== 'plain' && (
          <canvas
            ref={canvas}
            width={SOFT_WIDTH}
            height={SOFT_HEIGHT}
            className={cn(
              'size-full object-cover transition-opacity duration-300',
              !drawn && 'opacity-0',
            )}
          />
        )}
        {shown !== 'plain' && shown !== 'own' && (
          <div ref={scene} className="hidden">
            <Scene id={shown} />
          </div>
        )}
      </div>
      <div
        className={cn(
          'fixed inset-0 -z-10 bg-gradient-to-b from-canvas/75 via-canvas/75 to-canvas/85 dark:from-canvas/55 dark:via-canvas/55 dark:to-canvas/75',
          fade,
        )}
        aria-hidden
      />
    </>
  )
}
