import { useEffect, useState } from 'react'

import { PageError } from '@/components/PageState'
import { useChange } from '@/components/prism/useChange'
import { errorText } from '@/components/prism/useLoaded'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  type AreaSuggestion,
  type AreaThing,
  type AreaView,
  countIn,
  listAreaSuggestions,
} from '@/lib/api'
import { listNames, sameThing, thingKey, thingName } from '@/lib/prism'

type Offer = { thing: AreaThing; areas: string[]; leftOut?: boolean }

/** Everything that counts somewhere else, with where, from each area's own answer. */
function countedElsewhere(area: string, areas: Record<string, AreaView>): Offer[] {
  const found = new Map<string, Offer>()
  const here = areas[area]?.links ?? []
  for (const view of Object.values(areas))
    for (const link of view.links) {
      if (link.fading || here.some((one) => sameThing(one, link))) continue
      const known = found.get(thingKey(link)) ?? { thing: link, areas: [] }
      known.areas.push(view.area.name)
      found.set(thingKey(link), known)
    }
  return [...found.values()]
}

/** What else could count in an area: things that count nowhere yet first, then those that already
 * count in another. One thing can count in several. */
export function AddThingDialog({
  view,
  areas,
  onClose,
  onChanged,
}: {
  view: AreaView
  areas: Record<string, AreaView>
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { slug, name } = view.area
  const [free, setFree] = useState<AreaSuggestion[] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const { saving, error, run } = useChange(onChanged)
  useEffect(() => {
    listAreaSuggestions().then(setFree, (caught: unknown) => setFailed(errorText(caught)))
  }, [])
  const offers: Offer[] = [
    ...(free ?? []).map((thing) => ({ thing, areas: [], leftOut: thing.left_out })),
    ...countedElsewhere(slug, areas),
  ].filter(({ thing }: Offer) => !view.links.some((link) => sameThing(link, thing)))

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-rows-[auto_minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>Count in {name}</DialogTitle>
          <DialogDescription>
            Your habits, goals, and what your devices send. One thing can count in several areas.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex flex-col gap-3 overflow-y-auto px-1 pb-1">
          {(error ?? failed) !== null && <PageError message={error ?? failed ?? ''} />}
          {free !== null && offers.length === 0 && (
            <p className="prism-line">Everything you have already counts here.</p>
          )}
          <ul>
            {offers.map(({ thing, areas: places, leftOut }) => (
              <li
                key={thingKey(thing)}
                className="flex min-h-13 items-center justify-between gap-3 py-1.5"
              >
                <span className="min-w-0 text-sm font-medium text-ink">
                  {thingName(thing)}
                  <small className="block text-xs font-normal text-muted">
                    {places.length > 0
                      ? `Counts in ${listNames(places)}`
                      : leftOut
                        ? 'You left it out'
                        : 'Counts nowhere yet'}
                  </small>
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Count ${thingName(thing)} in ${name}`}
                  disabled={saving}
                  onClick={() => void run(() => countIn(slug, thing))}
                >
                  Add
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}
