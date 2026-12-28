import { useId, useState } from 'react'

import { Segmented } from '@/components/glass/Segmented'
import { PageError } from '@/components/PageState'
import { Stepper } from '@/components/prism/Stepper'
import { useChange } from '@/components/prism/useChange'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import {
  type AreaLink,
  type AreaLinkScore,
  type AreaReading,
  type AreaView,
  addSubArea,
  changeLink,
  countIn,
  removeLink,
} from '@/lib/api'
import { amountText, everyLabel, linkNote, sameThing, thingName } from '@/lib/prism'

/** How often a thing can be asked for. Only a habit can be rarer than monthly. */
const RHYTHMS = [1, 7, 14, 30]
const RARE = [60, 90, 180, 365]

type Amount = { least: number; most: number; step: number }
const READING_AMOUNT: Record<AreaReading, Amount> = {
  asleep_minutes: { least: 15, most: 7200, step: 15 },
  bad_app_minutes: { least: 5, most: 7200, step: 5 },
  steps: { least: 500, most: 900_000, step: 500 },
  workout_minutes: { least: 10, most: 7200, step: 10 },
}
const GOAL_AMOUNT: Amount = { least: 30, most: 7200, step: 30 }
const HABIT_AMOUNT: Amount = { least: 1, most: 100, step: 1 }

function amountOf(link: AreaLink): Amount {
  if (link.reading !== null) return READING_AMOUNT[link.reading]
  return link.goal !== null ? GOAL_AMOUNT : HABIT_AMOUNT
}

const NEW_PART = 'new'

/** One thing in an area: what it is asked for there, the part of the area it belongs to, and where
 * else it counts. Saved together. */
export function ThingDialog({
  link,
  view,
  areas,
  onClose,
  onChanged,
}: {
  link: AreaLinkScore
  view: AreaView
  areas: Record<string, AreaView>
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const here = view.area
  const often = useId()
  const partBox = useId()
  const own = link.target !== null && link.every_days !== null
  const [asks, setAsks] = useState<'usual' | 'own'>(own ? 'own' : 'usual')
  const [target, setTarget] = useState(link.target ?? link.usual?.target ?? 1)
  const [every, setEvery] = useState(link.every_days ?? link.usual?.every_days ?? 7)
  const [part, setPart] = useState(link.sub_area === null ? '' : String(link.sub_area))
  const [newPart, setNewPart] = useState('')
  const others = Object.values(areas).filter((one) => one.area.slug !== here.slug)
  const linkIn = (one: AreaView) => one.links.find((other) => sameThing(other, link))
  const [also, setAlso] = useState(() =>
    others.filter((one) => linkIn(one) !== undefined).map((one) => one.area.slug),
  )
  const { saving, error, run } = useChange(onChanged)

  async function save() {
    const worked = await run(async () => {
      let subArea = part === '' || part === NEW_PART ? null : Number(part)
      if (part === NEW_PART && newPart.trim() !== '') {
        const { sub_areas: parts } = await addSubArea(here.slug, newPart.trim())
        subArea = parts.at(-1)?.id ?? null
      }
      await changeLink(link.id, {
        sub_area: subArea,
        target: asks === 'own' ? target : null,
        every_days: asks === 'own' ? every : null,
      })
      for (const one of others) {
        const there = linkIn(one)
        const wanted = also.includes(one.area.slug)
        if (wanted && there === undefined) await countIn(one.area.slug, link)
        if (!wanted && there !== undefined) await removeLink(there.id)
      }
    })
    if (worked) onClose()
  }
  async function stop() {
    if (await run(() => removeLink(link.id))) onClose()
  }

  const rhythms = link.habit === null ? RHYTHMS : [...RHYTHMS, ...RARE]
  const choices = rhythms.includes(every) ? rhythms : [...rhythms, every].sort((a, b) => a - b)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto]">
        <DialogHeader>
          <DialogTitle>{thingName(link)}</DialogTitle>
          <DialogDescription>
            Counts in {here.name}. {linkNote(link)}.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex flex-col gap-5 overflow-y-auto px-1 pb-1">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-ink">
                {link.reading === 'bad_app_minutes' ? 'At most' : 'Full score at'}
              </span>
              <Segmented
                label="What it is asked for"
                kind="choice"
                options={[
                  { id: 'usual', label: link.habit === null ? 'The usual' : 'The habit’s own' },
                  { id: 'own', label: 'My own' },
                ]}
                value={asks}
                onChange={setAsks}
              />
            </div>
            {asks === 'own' && (
              <div className="thing-asks">
                <Stepper
                  label="Amount"
                  value={target}
                  {...amountOf(link)}
                  text={(amount) => amountText(link, amount)}
                  onChange={setTarget}
                />
                <label className="stepper" htmlFor={often}>
                  <span>How often</span>
                  <Select
                    id={often}
                    className="w-40"
                    value={every}
                    onChange={(event) => setEvery(Number(event.target.value))}
                  >
                    {choices.map((days) => (
                      <option key={days} value={days}>
                        {everyLabel(days)}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <label className="stepper font-medium" htmlFor={partBox}>
              <span>Part of {here.name}</span>
              <Select
                id={partBox}
                className="w-40 font-normal"
                value={part}
                onChange={(event) => setPart(event.target.value)}
              >
                <option value="">None</option>
                {view.sub_areas.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name}
                  </option>
                ))}
                <option value={NEW_PART}>New part</option>
              </Select>
            </label>
            {part === NEW_PART && (
              <Input
                aria-label="Name of the new part"
                placeholder="Name of the new part"
                value={newPart}
                maxLength={40}
                onChange={(event) => setNewPart(event.target.value)}
              />
            )}
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">Also counts in</legend>
            <div className="own-areas">
              {others.map(({ area }) => {
                const on = also.includes(area.slug)
                return (
                  <button
                    key={area.slug}
                    type="button"
                    aria-pressed={on}
                    // An ended thing can leave an area, but can't be put in a new one.
                    disabled={link.fading && !on}
                    onClick={() =>
                      setAlso(on ? also.filter((one) => one !== area.slug) : [...also, area.slug])
                    }
                  >
                    {area.name}
                  </button>
                )
              })}
            </div>
          </fieldset>
        </div>
        <div className="flex flex-col gap-3">
          {error !== null && <PageError message={error} />}
          <div className="season-buttons">
            <Button disabled={saving} onClick={() => void save()}>
              Save
            </Button>
            <Button variant="destructive" disabled={saving} onClick={() => void stop()}>
              Stop counting in {here.name}
            </Button>
          </div>
          <p className="text-xs text-muted">Changes count for past days too.</p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
