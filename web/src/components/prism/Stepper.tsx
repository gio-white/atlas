import { Minus, Plus } from 'lucide-react'

import '@/components/prism/prism.css'

/** A number with a minus and a plus, named at its left. */
export function Stepper({
  label,
  value,
  least,
  most,
  step = 1,
  text = String,
  onChange,
}: {
  label: string
  value: number
  least: number
  most: number
  step?: number
  /** How a value is written. */
  text?: (value: number) => string
  onChange: (value: number) => void
}) {
  return (
    <div className="stepper">
      <span>{label}</span>
      <fieldset className="link-weight" aria-label={label}>
        <button
          type="button"
          aria-label="Less"
          disabled={value <= least}
          onClick={() => onChange(Math.max(least, value - step))}
        >
          <Minus aria-hidden />
        </button>
        <b aria-live="polite">{text(value)}</b>
        <button
          type="button"
          aria-label="More"
          disabled={value >= most}
          onClick={() => onChange(Math.min(most, value + step))}
        >
          <Plus aria-hidden />
        </button>
      </fieldset>
    </div>
  )
}
