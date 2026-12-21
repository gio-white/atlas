/** What the page is about, which sets the balance of the two ambient lights. */
export type AmbientMood = 'focus' | 'reflect' | 'calm'

/**
 * The slow-drifting light behind every page: a soft warm peach pool (progress and focus) and a
 * cool slate-blue one (reflection and analytics), far apart and at low strength, drifting over a
 * minute or so. `mood` tips the balance: Stats leans blue, Settings dims both, everything else
 * leans warm. It sits behind the page (the shell is its stacking context) and never takes
 * pointer events. With reduced motion it holds still (`index.css`, `.ambient`).
 */
export function AmbientLight({ mood }: { mood: AmbientMood }) {
  return (
    <div aria-hidden data-mood={mood} className="ambient pointer-events-none fixed inset-0 -z-10">
      <span className="ambient-pool ambient-warm" />
      <span className="ambient-pool ambient-cool" />
    </div>
  )
}
