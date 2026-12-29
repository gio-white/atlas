import { useId, useState } from 'react'
import { PageError } from '@/components/PageState'
import { FocusShape, FocusSplit } from '@/components/prism/Focus'
import { PrismCard } from '@/components/prism/PrismCard'
import { Stepper } from '@/components/prism/Stepper'
import { useChange } from '@/components/prism/useChange'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Leaving } from '@/components/ui/leaving'
import { changeSeason, deleteSeason, type Season } from '@/lib/api'
import { shortDateLabel } from '@/lib/dates'
import { dayAfter, MOST_FOCUS, ownFocus } from '@/lib/prism'

/** The server's: a shorter season is none. */
const LEAST_DAYS = 7
const MOST_DAYS = 365

/** The season you are in, at the top of the page: how far it is, and changing or ending it. */
export function SeasonNow({
  seasons,
  order,
  onChanged,
}: {
  seasons: Season[]
  order: string[]
  onChanged: () => Promise<void>
}) {
  const [open, setOpen] = useState<'change' | 'end' | null>(null)
  const season = seasons.find((one) => one.state === 'running')
  const next = seasons.findLast((one) => one.state === 'upcoming')
  if (season === undefined) return null
  const length = season.day + season.days_left
  const window = { season, next, onClose: () => setOpen(null), onChanged }
  return (
    <PrismCard
      title={season.name}
      className="season-now"
      aside={
        <span className="prism-chip">
          Day {season.day} of {length}
        </span>
      }
    >
      <div className="season-confirm">
        <FocusShape focus={season.focus} order={order} />
        <div className="grid min-w-0 flex-1 gap-3">
          <div className="season-days" aria-hidden>
            <i style={{ width: `${(season.day / length) * 100}%` }} />
          </div>
          <FocusSplit focus={season.focus} />
        </div>
      </div>
      <div className="prism-foot flex-wrap">
        <span>
          Ends on {shortDateLabel(season.ends_on)}
          {next !== undefined && `, then ${next.name} from ${shortDateLabel(next.starts_on)}`}
        </span>
        <span className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setOpen('change')}>
            Change
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setOpen('end')}>
            End it
          </Button>
        </span>
      </div>
      <Leaving>{open === 'change' && <ChangeSeason {...window} />}</Leaving>
      <Leaving>{open === 'end' && <EndSeason {...window} />}</Leaving>
    </PrismCard>
  )
}

type WindowProps = {
  season: Season
  next: Season | undefined
  onClose: () => void
  onChanged: () => Promise<void>
}

function ChangeSeason({ season, next, onClose, onChanged }: WindowProps) {
  const box = useId()
  const [name, setName] = useState(season.name)
  const [days, setDays] = useState(season.days)
  const [set, setSet] = useState(() =>
    Object.fromEntries(season.focus.map((one) => [one.area, one.focus])),
  )
  const { saving, error, run } = useChange(onChanged)
  const focus = ownFocus(season.focus, [], set)
  // The one waiting right behind it moves along.
  const follows = next !== undefined && next.starts_on === dayAfter(season)

  async function save() {
    const worked = await run(async () => {
      await changeSeason(season.id, { name: name.trim(), days, focus: set })
      if (follows && days !== season.days)
        await changeSeason(next.id, { starts_on: dayAfter({ ...season, days }) })
    })
    if (worked) onClose()
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto]">
        <DialogHeader>
          <DialogTitle>Change {season.name}</DialogTitle>
          <DialogDescription>
            It counts from the season’s first day, so past scores move a little too.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex flex-col gap-4 overflow-y-auto px-1 pb-1">
          <label htmlFor={box} className="flex flex-col gap-1.5 text-sm text-muted">
            Name
            <Input
              id={box}
              value={name}
              maxLength={40}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="own-full">
            <Stepper
              label="Length in days"
              value={days}
              least={Math.max(LEAST_DAYS, season.day)}
              most={MOST_DAYS}
              step={5}
              onChange={setDays}
            />
            {focus.map((one) => (
              <Stepper
                key={one.area}
                label={one.name}
                value={one.focus}
                least={0}
                most={MOST_FOCUS}
                onChange={(value) => setSet({ ...set, [one.area]: value })}
              />
            ))}
          </div>
          <FocusSplit focus={focus} />
        </div>
        {error !== null && <PageError message={error} />}
        {follows && days !== season.days && (
          <p className="prism-line">
            {next.name} then starts on {shortDateLabel(dayAfter({ ...season, days }))}.
          </p>
        )}
        <DialogActions className="justify-start">
          <Button
            disabled={saving || name.trim() === '' || focus.every((one) => one.focus === 0)}
            onClick={() => void save()}
          >
            Save
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  )
}

/** A season has at least a week. One you end before that is taken back whole. */
function EndSeason({ season, next, onClose, onChanged }: WindowProps) {
  const { saving, error, run } = useChange(onChanged)
  const done = season.day - 1
  const short = done < LEAST_DAYS
  async function end() {
    const worked = await run(() =>
      short ? deleteSeason(season.id) : changeSeason(season.id, { days: done }),
    )
    if (worked) onClose()
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>End {season.name}?</DialogTitle>
          <DialogDescription>
            {short
              ? 'It has run for less than a week, so it is removed as if it never started.'
              : `Yesterday becomes its last day, after ${done} days. Your scores carry over, and every area moves back to the same weight.`}
            {next !== undefined &&
              ` ${next.name} still starts on ${shortDateLabel(next.starts_on)}.`}
          </DialogDescription>
        </DialogHeader>
        {error !== null && <PageError message={error} />}
        <DialogActions className="md:flex-row-reverse md:justify-end">
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Keep it
          </Button>
          <Button disabled={saving} onClick={() => void end()}>
            End it
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  )
}
