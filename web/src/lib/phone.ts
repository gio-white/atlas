import type { HealthKind, PhoneCounts, PhoneStatus } from './api'

/** Where the phone sends its data: this address, as the phone itself can open it. */
export function deliveryAddress(origin: string): string {
  return `${origin}/phone/deliveries`
}

/** Atlas opened on its own computer: a phone can't reach that address. */
export function isOnlyLocal(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
}

function counted(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en')} ${count === 1 ? one : many}`
}

/** "3 nights, 1 workout", or null when nothing is new. */
export function countsLabel(counts: PhoneCounts): string | null {
  const parts = [
    [counts.nights, 'night', 'nights'],
    [counts.figures, 'daily figure', 'daily figures'],
    [counts.workouts, 'workout', 'workouts'],
    [counts.screen_days, 'day of screen time', 'days of screen time'],
  ] as const
  const found = parts.flatMap(([count, one, many]) => (count ? [counted(count, one, many)] : []))
  return found.length === 0 ? null : found.join(', ')
}

const KIND_LABEL: Record<HealthKind, string> = {
  steps: 'Steps',
  resting_heart_rate: 'Resting heart rate',
  heart_rate_variability: 'Heart rate variability',
  weight: 'Weight',
  active_minutes: 'Active minutes',
  breathing_rate: 'Breathing',
  blood_oxygen: 'Blood oxygen',
  skin_temperature: 'Skin temperature',
}

/** Everything the phone has brought so far, one line for each kind of data. */
export function arrivedRows(status: PhoneStatus): { label: string; value: string }[] {
  const days = (count: number) => counted(count, 'day', 'days')
  return [
    { label: 'Sleep', count: status.nights, value: counted(status.nights, 'night', 'nights') },
    { label: 'Screen time', count: status.screen_days, value: days(status.screen_days) },
    ...status.figures.map((figure) => ({
      label: KIND_LABEL[figure.kind],
      count: figure.days,
      value: days(figure.days),
    })),
    {
      label: 'Workouts',
      count: status.workouts,
      value: counted(status.workouts, 'workout', 'workouts'),
    },
  ]
    .filter((row) => row.count > 0)
    .map(({ label, value }) => ({ label, value }))
}
