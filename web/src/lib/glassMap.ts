/**
 * The displacement map behind liquid glass refraction. For each pixel of a rounded rectangle it
 * stores, in red (x) and green (y), how far to look inward for the backdrop: nothing in the
 * middle, rising to the most at the rim, along the rim's inward normal. Blue is unused.
 *
 * Values are bytes, 128 meaning "no shift", as `feDisplacementMap` reads them.
 */
export type GlassShape = {
  width: number
  height: number
  /** Corner radius in pixels, clamped to half the shorter side (a pill). */
  radius: number
  /** How far in from the edge the bend reaches, in pixels. */
  bezel: number
}

/** Signed distance from (x, y) to the rounded rectangle's edge: negative inside. */
export function roundedRectDistance(x: number, y: number, shape: GlassShape): number {
  const r = Math.min(shape.radius, shape.width / 2, shape.height / 2)
  const qx = Math.abs(x - shape.width / 2) - (shape.width / 2 - r)
  const qy = Math.abs(y - shape.height / 2) - (shape.height / 2 - r)
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
  return outside + Math.min(Math.max(qx, qy), 0) - r
}

/** RGBA bytes for a `width` × `height` map (row-major), ready for an ImageData. */
export function glassDisplacement(shape: GlassShape): Uint8ClampedArray {
  const { width, height, bezel } = shape
  const data = new Uint8ClampedArray(width * height * 4)
  const step = 0.5
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const px = x + 0.5
      const py = y + 0.5
      const d = roundedRectDistance(px, py, shape)
      let dx = 0
      let dy = 0
      if (d < 0 && -d < bezel) {
        // The outward normal is the distance's gradient; the shift points the other way.
        const gx =
          roundedRectDistance(px + step, py, shape) - roundedRectDistance(px - step, py, shape)
        const gy =
          roundedRectDistance(px, py + step, shape) - roundedRectDistance(px, py - step, shape)
        const length = Math.hypot(gx, gy) || 1
        // A curved lens: barely any bend just inside the bezel, the most at the rim.
        const t = 1 - -d / bezel
        const strength = t * t
        dx = (-gx / length) * strength
        dy = (-gy / length) * strength
      }
      const i = (y * width + x) * 4
      data[i] = Math.round(128 + 127 * dx)
      data[i + 1] = Math.round(128 + 127 * dy)
      data[i + 2] = 128
      data[i + 3] = 255
    }
  }
  return data
}
