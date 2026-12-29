import type { HealthKind, HealthView, UsualRange } from './api'
import { formatMinutes } from './format'

type Words = {
  name: string
  unit: string
  digits: number
  /** What the figure is, for its window. */
  about: string
}

export const FIGURES: Record<HealthKind, Words> = {
  resting_heart_rate: {
    name: 'Resting heart rate',
    unit: 'bpm',
    digits: 0,
    about: 'Your heart rate while you rest.',
  },
  heart_rate_variability: {
    name: 'Heart rate variability',
    unit: 'ms',
    digits: 0,
    about: 'How much the time between heartbeats varies while you sleep.',
  },
  steps: { name: 'Steps', unit: '', digits: 0, about: 'Every step your device counted.' },
  active_minutes: {
    name: 'Active minutes',
    unit: 'min',
    digits: 0,
    about: 'Minutes your body worked harder than a normal walk, whatever you were doing.',
  },
  breathing_rate: {
    name: 'Breathing',
    unit: '/min',
    digits: 1,
    about: 'Breaths a minute while you sleep.',
  },
  blood_oxygen: {
    name: 'Blood oxygen',
    unit: '%',
    digits: 0,
    about: 'The oxygen your blood carries while you sleep.',
  },
  skin_temperature: {
    name: 'Skin temperature',
    unit: '°C',
    digits: 1,
    about: 'How far your skin was from its own normal while you slept.',
  },
  weight: { name: 'Weight', unit: 'kg', digits: 1, about: 'The last weight of each day.' },
}

export function figureText(kind: HealthKind, value: number | null): string {
  if (value === null) return '—'
  const { digits } = FIGURES[kind]
  const sign = kind === 'skin_temperature' && value > 0 ? '+' : ''
  const text = value.toLocaleString('en-GB', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return sign + text.replace('-', '−')
}

/** "−0.6 kg in 30 days". */
export function changeText({ by, days }: { by: number; days: number }): string {
  const { digits, unit } = FIGURES.weight
  if (by === 0) return `Same as ${days} days ago`
  return `${by > 0 ? '+' : '−'}${Math.abs(by).toFixed(digits)} ${unit} in ${days} days`
}

export type Place = 'below' | 'usual' | 'above'

/** Where a value falls in your usual range, which the server works out. */
export function placeOf(value: number | null, usual: UsualRange | null): Place | null {
  if (value === null || usual === null) return null
  return value < usual.low ? 'below' : value > usual.high ? 'above' : 'usual'
}

/** Still being counted today, so today says nothing about your usual yet. */
export const COUNTED: HealthKind[] = ['steps', 'active_minutes']

/** The page in one sentence: which of the night's readings stand out on the day shown. */
export function summary(view: HealthView, index: number): string {
  const out = view.figures
    .filter(({ kind }) => !COUNTED.includes(kind) && kind !== 'weight')
    .flatMap((figure) => {
      const place = placeOf(figure.values[index], figure.usual)
      return place === null || place === 'usual' ? [] : [{ name: FIGURES[figure.kind].name, place }]
    })
  const night = view.nights[index]
  const slept = placeOf(night ? Math.round(night.asleep_minutes) : null, view.usual_asleep)
  if (slept !== null && slept !== 'usual') out.unshift({ name: 'Sleep', place: slept })
  if (!night) return 'No night was recorded'
  const known =
    view.usual_asleep !== null ||
    view.figures.some(({ kind, usual }) => usual && !COUNTED.includes(kind) && kind !== 'weight')
  if (!known) return 'Learning your usual'
  if (out.length === 0) return 'Your night was as usual'
  if (out.length === 1) return `${out[0].name} is ${out[0].place} your usual`
  return `${out.length} readings are outside your usual`
}

export const hours = (minutes: number | null) =>
  formatMinutes(minutes === null ? null : Math.round(minutes))
