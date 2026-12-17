/**
 * A sound's spectrum folded into a few bands, for anything that moves with sound (Home's
 * sphere). Pure numbers: no audio is kept.
 */

/**
 * How many frequency bands the sphere listens in: one for each of its 12 × 12 sections, about
 * a third of a semitone apart.
 */
export const SPECTRUM_BANDS = 144
export const LOWEST_HZ = 80
export const HIGHEST_HZ = 8000

/**
 * Loudness in `out.length` bands spaced evenly on a log scale from 80 Hz to 8 kHz (as hearing
 * is), each the average of `bins` (an analyser's byte spectrum, 0–255) in it, 0 to 1. `binHz` is
 * the width of one bin (sample rate / fft size). Every band covers at least one bin.
 */
export function spectrumBands(bins: ArrayLike<number>, binHz: number, out: Float32Array): void {
  const count = out.length
  const ratio = HIGHEST_HZ / LOWEST_HZ
  for (let band = 0; band < count; band++) {
    const from = LOWEST_HZ * ratio ** (band / count)
    const to = LOWEST_HZ * ratio ** ((band + 1) / count)
    const start = Math.min(bins.length - 1, Math.max(1, Math.floor(from / binHz)))
    const end = Math.min(bins.length, Math.max(start + 1, Math.floor(to / binHz)))
    let sum = 0
    for (let i = start; i < end; i++) sum += bins[i]
    out[band] = sum / (end - start) / 255
  }
}
