import { CalendarDays, X } from 'lucide-react'
import { useId, useState } from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatMinutes } from '@/lib/format'
import { parseEstimate, questDateLabel } from '@/lib/quests'
import { addDays, weekStart } from '@/lib/timeBlocks'
import { cn, todayIso } from '@/lib/utils'

/** Focus a field when it appears (a stable ref, so it runs once per mount). */
export function focusOnMount(node: HTMLElement | null) {
  node?.focus()
}

type Preset = { label: string; date: (today: string) => string }

function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number)
  const value = new Date(year, month - 1 + months, day)
  return todayIso(value)
}

function endOfMonth(date: string): string {
  const [year, month] = date.split('-').map(Number)
  return todayIso(new Date(year, month, 0))
}

/** Short dates for tasks, longer horizons for goals, milestones, and side quests. */
const DATE_PRESETS: Record<'task' | 'goal', Preset[]> = {
  task: [
    { label: 'Today', date: (today) => today },
    { label: 'Tomorrow', date: (today) => addDays(today, 1) },
    { label: 'This week', date: (today) => addDays(weekStart(today), 6) },
    { label: 'End of month', date: endOfMonth },
  ],
  goal: [
    { label: 'In 1 month', date: (today) => addMonths(today, 1) },
    { label: 'In 3 months', date: (today) => addMonths(today, 3) },
    { label: 'In 6 months', date: (today) => addMonths(today, 6) },
    { label: 'In 1 year', date: (today) => addMonths(today, 12) },
  ],
}

const CHIP =
  'inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'

function chip(selected: boolean) {
  return cn(
    CHIP,
    selected
      ? 'bg-accent/15 text-accent ring-1 ring-accent/40 ring-inset'
      : 'bg-raised text-muted hover:text-ink',
  )
}

/**
 * A date as chips (Today, This week, In 3 months, …) and "Pick…" for any other day. The choice
 * reads "7 Nov 2026" whatever the browser's date format.
 */
export function DateField({
  label,
  value,
  onChange,
  presets,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  presets: 'task' | 'goal'
}) {
  const id = useId()
  const [picking, setPicking] = useState(false)
  const today = todayIso()
  const options = DATE_PRESETS[presets].map((preset) => ({
    label: preset.label,
    date: preset.date(today),
  }))
  const matched = options.find((option) => option.date === value)
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 text-sm font-medium text-ink">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={value === option.date}
            className={chip(value === option.date)}
            onClick={() => {
              onChange(option.date)
              setPicking(false)
            }}
          >
            {option.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={picking || (value !== '' && matched === undefined)}
          className={chip(picking || (value !== '' && matched === undefined))}
          onClick={() => setPicking(true)}
        >
          <CalendarDays className="size-3.5" aria-hidden />
          Pick…
        </button>
      </div>
      {picking && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={id} className="sr-only">
            {label}
          </Label>
          <Input
            id={id}
            type="date"
            ref={focusOnMount}
            value={value}
            className="h-10 w-48"
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      )}
      <p className="flex min-h-7 items-center gap-2 text-sm text-muted" aria-live="polite">
        {value === '' ? (
          'No date'
        ) : (
          <>
            <span className="text-ink">{questDateLabel(value)}</span>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-full px-1.5 text-xs hover:text-ink"
              onClick={() => {
                onChange('')
                setPicking(false)
              }}
            >
              <X className="size-3" aria-hidden />
              Clear
            </button>
          </>
        )}
      </p>
    </fieldset>
  )
}

const ESTIMATES = [15, 30, 60, 120, 240]

/** Estimate as chips (15m … half a day) or typed as "1h 30m". */
export function EstimateField({
  value,
  onChange,
}: {
  value: number | null
  onChange: (minutes: number | null) => void
}) {
  const id = useId()
  const custom = value !== null && !ESTIMATES.includes(value)
  const [typing, setTyping] = useState(custom)
  // A field that was already open is not what you came for, so it doesn't take the focus.
  const [wasOpen] = useState(custom)
  const [text, setText] = useState(custom && value !== null ? formatMinutes(value) : '')
  const parsed = parseEstimate(text)
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 text-sm font-medium text-ink">Estimate</legend>
      <div className="flex flex-wrap gap-1.5">
        {ESTIMATES.map((minutes) => (
          <button
            key={minutes}
            type="button"
            aria-pressed={value === minutes}
            className={chip(value === minutes)}
            onClick={() => {
              onChange(value === minutes ? null : minutes)
              setTyping(false)
            }}
          >
            {minutes === 240 ? 'Half day' : formatMinutes(minutes)}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={typing}
          className={chip(typing || custom)}
          onClick={() => setTyping(true)}
        >
          Other…
        </button>
      </div>
      {typing && (
        <div className="flex items-center gap-2">
          <label htmlFor={id} className="sr-only">
            Estimate, like 1h 30m
          </label>
          <input
            id={id}
            ref={wasOpen ? undefined : focusOnMount}
            value={text}
            placeholder="Like 1h 30m"
            className="h-10 w-36 rounded-lg border border-line bg-canvas px-3 text-base text-ink sm:text-sm"
            onChange={(event) => {
              setText(event.target.value)
              const minutes = parseEstimate(event.target.value)
              if (minutes !== null) onChange(minutes)
            }}
          />
          {text !== '' && parsed === null && (
            <span className="text-xs text-bad">Try 45m, 2h, or 1h 30m</span>
          )}
        </div>
      )}
    </fieldset>
  )
}
