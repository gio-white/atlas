import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react'

import { glassDisplacement } from '@/lib/glassMap'

/** Only Chromium runs an SVG filter on the backdrop; elsewhere the glass is blur alone. */
function canRefract(): boolean {
  if (typeof window === 'undefined') return false
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } })
    .userAgentData?.brands
  if (brands === undefined || !brands.some((b) => b.brand === 'Chromium')) return false
  if (window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches) return false
  return typeof ResizeObserver !== 'undefined'
}

type Map = { url: string; width: number; height: number }

function drawMap(width: number, height: number, radius: number, bezel: number): string | null {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (context === null) return null
  const image = context.createImageData(width, height)
  image.data.set(glassDisplacement({ width, height, radius, bezel }))
  context.putImageData(image, 0, 0)
  return canvas.toDataURL()
}

/**
 * Refraction for one liquid glass element: an SVG filter whose displacement map is drawn for
 * the element's own size, so the rim bends what is behind it the same amount on a 48px button
 * as on a 300px bar. Put `ref` on the element, `style` on it, and render `filter` anywhere.
 * Where the browser can't, `style` is empty and the `.glass` class's blur stands alone.
 */
export function useGlassRefraction<T extends HTMLElement>({
  radius,
  bezel = 14,
  scale = 34,
  blur = 6,
}: {
  radius: number
  bezel?: number
  scale?: number
  blur?: number
}): {
  ref: RefObject<T | null>
  style: { backdropFilter?: string }
  filter: ReactNode
} {
  const ref = useRef<T>(null)
  const id = `glass-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`
  const [map, setMap] = useState<Map | null>(null)

  useEffect(() => {
    const element = ref.current
    if (element === null || !canRefract()) return
    let drawn = ''
    const observer = new ResizeObserver(() => {
      const width = Math.round(element.offsetWidth)
      const height = Math.round(element.offsetHeight)
      const key = `${width}x${height}`
      if (width === 0 || height === 0 || key === drawn) return
      drawn = key
      const url = drawMap(width, height, radius, bezel)
      if (url !== null) setMap({ url, width, height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [radius, bezel])

  if (map === null) return { ref, style: {}, filter: null }
  return {
    ref,
    style: {
      backdropFilter: `blur(${blur}px) url(#${id}) saturate(var(--glass-saturate)) brightness(var(--glass-brightness))`,
    },
    filter: (
      <svg aria-hidden="true" width="0" height="0" className="pointer-events-none absolute">
        <filter
          id={id}
          x="0"
          y="0"
          width={map.width}
          height={map.height}
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={map.url}
            x="0"
            y="0"
            width={map.width}
            height={map.height}
            preserveAspectRatio="none"
            result="map"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={scale}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </svg>
    ),
  }
}
