import { useState } from 'react'
import { PageError } from '@/components/PageState'
import { errorText } from '@/components/prism/useLoaded'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select } from '@/components/ui/select'
import { type AreaScore, type AreaSuggestion, countIn, leaveOut } from '@/lib/api'
import { thingName } from '@/lib/prism'

const keyOf = (thing: AreaSuggestion) => thing.habit ?? thing.goal ?? thing.reading ?? ''

/** The choice for a thing that counts nowhere; no area's slug has a space. */
const NOWHERE = 'does not count'

/** Where each thing that counts nowhere yet should count: Atlas's suggestion, your choice, or
 * nowhere at all. Those without an answer stay as they are. */
export function CountDialog({
  things,
  areas,
  onClose,
  onDone,
}: {
  things: AreaSuggestion[]
  areas: AreaScore[]
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const [chosen, setChosen] = useState(() => things.map((thing) => thing.area ?? ''))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const count = chosen.filter((answer) => answer !== '').length

  async function save() {
    setSaving(true)
    setError(null)
    try {
      for (const [index, thing] of things.entries())
        if (chosen[index] === NOWHERE) await leaveOut(thing)
        else if (chosen[index] !== '') await countIn(chosen[index], thing)
      onClose()
    } catch (caught) {
      setError(errorText(caught))
      setSaving(false)
    }
    // Also after a failure: some may have been saved.
    await onDone()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto]">
        <DialogHeader>
          <DialogTitle>Where these count</DialogTitle>
          <DialogDescription>
            Choose the area each one belongs to, or that it doesn’t count. You can change this later
            in Balance.
          </DialogDescription>
        </DialogHeader>
        <ul className="-mx-1 flex flex-col gap-1 overflow-y-auto px-1">
          {things.map((thing, index) => (
            <li key={keyOf(thing)} className="grid grid-cols-2 items-center gap-3 py-1">
              <span className="text-sm font-medium text-ink">{thingName(thing)}</span>
              <Select
                aria-label={`Area for ${thingName(thing)}`}
                value={chosen[index]}
                onChange={(event) =>
                  setChosen(chosen.map((area, at) => (at === index ? event.target.value : area)))
                }
              >
                <option value="">Choose an area</option>
                {areas.map((area) => (
                  <option key={area.slug} value={area.slug}>
                    {area.name}
                  </option>
                ))}
                <option value={NOWHERE}>Doesn’t count</option>
              </Select>
            </li>
          ))}
        </ul>
        {error !== null && <PageError message={error} />}
        <DialogActions className="justify-start">
          <Button disabled={count === 0 || saving} onClick={() => void save()}>
            {count === things.length ? 'Save' : `Save ${count} of ${things.length}`}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  )
}
