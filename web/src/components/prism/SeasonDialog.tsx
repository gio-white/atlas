import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { PageError } from '@/components/PageState'
import { FocusShape, FocusSplit } from '@/components/prism/Focus'
import { errorText } from '@/components/prism/useLoaded'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { type AreaFocus, createSeason, deleteSeason, type Season } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'
import { dayAfter, listNames } from '@/lib/prism'

/** A season you could start: a preset, or your own. */
export type SeasonChoice = {
  preset: string | null
  name: string
  description: string
  days: number
  focus: AreaFocus[]
}

const inDays = (days: number) => `${days} ${days === 1 ? 'day' : 'days'} early`

/**
 * When a chosen season starts: after the running one, or today. Only one season waits at a time, so
 * a new choice takes the place of the one that was next; the window says so before you press.
 */
export function SeasonDialog({
  choice,
  seasons,
  today,
  order,
  onClose,
  onFailed,
}: {
  choice: SeasonChoice
  seasons: Season[]
  today: string
  order: string[]
  onClose: () => void
  /** Something may have changed before it failed. */
  onFailed: () => Promise<void>
}) {
  const navigate = useNavigate()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = seasons.find((season) => season.state === 'running')
  const waiting = seasons.filter((season) => season.state === 'upcoming')
  const isRunning = choice.preset !== null && running?.preset === choice.preset
  const isNext = choice.preset !== null && waiting.some((one) => one.preset === choice.preset)
  // Two seasons can't share a first day, so today's is replaced.
  const fresh = running?.starts_on === today
  const after = running && dayAfter(running)

  async function run(change: () => Promise<unknown>) {
    setSaving(true)
    setError(null)
    try {
      for (const season of waiting) await deleteSeason(season.id)
      await change()
      navigate('/prism')
    } catch (caught) {
      setError(errorText(caught))
      setSaving(false)
      await onFailed()
    }
  }
  const start = (startsOn?: string) =>
    run(async () => {
      if (startsOn === undefined && running !== undefined && fresh) await deleteSeason(running.id)
      await createSeason({
        ...(choice.preset !== null
          ? { preset: choice.preset }
          : {
              name: choice.name,
              description: choice.description,
              focus: Object.fromEntries(choice.focus.map((one) => [one.area, one.focus])),
            }),
        days: choice.days,
        starts_on: startsOn,
      })
    })

  const notes = [`${choice.days} days. Scores carry over, and the focus moves over the first 30.`]
  if (running !== undefined && fresh)
    notes.push(`Starting today takes the place of ${running.name}, which started today.`)
  else if (running !== undefined && !isRunning)
    notes.push(`Starting today ends ${running.name} ${inDays(running.days - running.day + 1)}.`)
  if (waiting.length > 0 && !isNext)
    notes.push(`${listNames(waiting.map((one) => one.name))} will no longer be next.`)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{choice.name}</DialogTitle>
          <DialogDescription>{choice.description}</DialogDescription>
        </DialogHeader>
        <div className="season-confirm">
          <FocusShape focus={choice.focus} order={order} />
          <FocusSplit focus={choice.focus} />
        </div>
        {error !== null && <PageError message={error} />}
        {isRunning && running !== undefined ? (
          <p className="prism-line">
            This one is running, day {running.day} of {running.day + running.days_left}.
          </p>
        ) : isNext ? (
          <>
            <p className="prism-line">
              This one is next. It starts on {shortDateLabel(waiting[0].starts_on)}.
            </p>
            <div className="season-buttons">
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => void run(() => Promise.resolve())}
              >
                Don’t start it
              </Button>
              <Button variant="secondary" disabled={saving} onClick={() => void start()}>
                Start today
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="prism-line">{notes.join(' ')}</p>
            <div className="season-buttons">
              {running !== undefined && after !== undefined && (
                <Button disabled={saving} onClick={() => void start(after)}>
                  After {running.name}
                </Button>
              )}
              <Button
                variant={running === undefined ? 'default' : 'secondary'}
                disabled={saving}
                onClick={() => void start()}
              >
                Start today
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
