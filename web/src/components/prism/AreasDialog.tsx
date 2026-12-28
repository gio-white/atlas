import { Archive, ArrowDown, ArrowUp, ChevronDown, Plus, X } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react'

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
import { Input } from '@/components/ui/input'
import {
  type Area,
  addArea,
  addSubArea,
  changeArea,
  deleteSubArea,
  listAreas,
  renameSubArea,
} from '@/lib/api'
import { cn } from '@/lib/utils'

/** The server keeps to these too: fewer corners are no figure, and more can't be read. */
const LEAST = 3
const MOST = 8

type Run = (change: () => Promise<unknown>) => Promise<boolean>

/** Your areas: their names, their order round the figure, the parts inside each, and the ones you
 * put away. Every change is saved as you make it. */
export function AreasDialog({
  onClose,
  onChanged,
}: {
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const [areas, setAreas] = useState<Area[] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      setAreas(await listAreas())
      setFailed(null)
    } catch (caught) {
      setFailed(errorText(caught))
    }
  }, [])
  useEffect(() => void load(), [load])
  const { saving, error, run } = useChange(() => Promise.all([load(), onChanged()]))

  const all = areas ?? []
  const live = all.filter((area) => area.archived_at === null)
  const away = all.filter((area) => area.archived_at !== null)
  const full = live.length >= MOST
  // A place is counted among all areas, so moving past a neighbour takes that one's place.
  const move = (area: Area, past: Area) =>
    run(() => changeArea(area.slug, { position: all.indexOf(past) }))

  return (
    <Dialog open onOpenChange={(now) => !now && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-rows-[auto_minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>Your areas</DialogTitle>
          <DialogDescription>
            Each one is a corner of the figure, in this order. Keep {LEAST} to {MOST}.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex flex-col gap-4 overflow-y-auto px-1 pb-1">
          {(error ?? failed) !== null && <PageError message={error ?? failed ?? ''} />}
          <ul className="area-edit">
            {live.map((area, index) => (
              <li key={area.slug}>
                <div className="area-edit-row">
                  <button
                    type="button"
                    className="area-edit-name"
                    aria-expanded={open === area.slug}
                    onClick={() => setOpen(open === area.slug ? null : area.slug)}
                  >
                    <ChevronDown
                      className={cn('size-4 shrink-0', open !== area.slug && '-rotate-90')}
                      aria-hidden
                    />
                    <span>
                      {area.name}
                      {area.sub_areas.length > 0 && (
                        <small>{area.sub_areas.map((one) => one.name).join(', ')}</small>
                      )}
                    </span>
                  </button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Move ${area.name} up`}
                    disabled={saving || index === 0}
                    onClick={() => void move(area, live[index - 1])}
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Move ${area.name} down`}
                    disabled={saving || index === live.length - 1}
                    onClick={() => void move(area, live[index + 1])}
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </Button>
                </div>
                {open === area.slug && (
                  <EditArea area={area} saving={saving} last={live.length <= LEAST} run={run} />
                )}
              </li>
            ))}
          </ul>
          {areas !== null &&
            (full ? (
              <p className="prism-line">
                {MOST} is the most a figure can show. Archive one to add another.
              </p>
            ) : (
              <AddName
                label="New area"
                saving={saving}
                onAdd={(name) => run(() => addArea(name))}
              />
            ))}
          {away.length > 0 && (
            <section className="flex flex-col gap-1" aria-label="Archived areas">
              <h3 className="text-sm font-medium text-muted">Archived</h3>
              <ul>
                {away.map((area) => (
                  <li key={area.slug} className="flex min-h-11 items-center justify-between gap-3">
                    <span className="text-sm text-ink">{area.name}</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={saving || full}
                      onClick={() => void run(() => changeArea(area.slug, { archived: false }))}
                    >
                      Bring back
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** One area opened in the list: its name, its parts, and putting it away. */
function EditArea({
  area,
  saving,
  last,
  run,
}: {
  area: Area
  saving: boolean
  /** One of the last few, which has to stay. */
  last: boolean
  run: Run
}) {
  return (
    <div className="area-edit-open">
      <NameBox
        label="Name"
        name={area.name}
        onRename={(name) => run(() => changeArea(area.slug, { name }))}
      />
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted">
          Parts, only for detail. They change none of the area’s scores.
        </p>
        {area.sub_areas.map((part) => (
          <div key={part.id} className="flex items-center gap-1">
            <NameBox
              label={`Name of the part ${part.name}`}
              hideLabel
              name={part.name}
              onRename={(name) => run(() => renameSubArea(part.id, name))}
            />
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Remove the part ${part.name}`}
              disabled={saving}
              onClick={() => void run(() => deleteSubArea(part.id))}
            >
              <X className="size-4" aria-hidden />
            </Button>
          </div>
        ))}
        <AddName
          label="New part"
          saving={saving}
          onAdd={(name) => run(() => addSubArea(area.slug, name))}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={saving || last}
          onClick={() => void run(() => changeArea(area.slug, { archived: true }))}
        >
          <Archive className="size-3.5" aria-hidden />
          Archive
        </Button>
        <p className="min-w-0 flex-1 text-xs text-muted">
          {last
            ? `A figure needs at least ${LEAST} areas.`
            : 'It leaves the figure and keeps its past. You can bring it back.'}
        </p>
      </div>
    </div>
  )
}

/** A name to type over: saved when you leave it or press Enter. */
function NameBox({
  label,
  hideLabel = false,
  name,
  onRename,
}: {
  label: string
  hideLabel?: boolean
  name: string
  onRename: (name: string) => Promise<boolean>
}) {
  const box = useId()
  const [text, setText] = useState(name)
  async function save() {
    const next = text.trim()
    if (next === name) return setText(name)
    if (next === '' || !(await onRename(next))) setText(name)
  }
  return (
    <label htmlFor={box} className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm text-muted">
      <span className={cn(hideLabel && 'sr-only')}>{label}</span>
      <Input
        id={box}
        value={text}
        maxLength={40}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />
    </label>
  )
}

function AddName({
  label,
  saving,
  onAdd,
}: {
  label: string
  saving: boolean
  onAdd: (name: string) => Promise<boolean>
}) {
  const [text, setText] = useState('')
  async function add(event: FormEvent) {
    event.preventDefault()
    if (await onAdd(text.trim())) setText('')
  }
  return (
    <form className="flex items-center gap-2" onSubmit={(event) => void add(event)}>
      <Input
        aria-label={label}
        placeholder={label}
        value={text}
        maxLength={40}
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit" variant="secondary" disabled={saving || text.trim() === ''}>
        <Plus className="size-4" aria-hidden />
        Add
      </Button>
    </form>
  )
}
