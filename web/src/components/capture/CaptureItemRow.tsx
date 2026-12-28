import { Check, MapPin, Undo2, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { OrganizePicker } from '@/components/quests/OrganizePicker'
import { errorMessage } from '@/components/quests/useQuestView'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Leaving } from '@/components/ui/leaving'
import { Select } from '@/components/ui/select'
import { WhenInput } from '@/components/ui/when-input'
import {
  approveCaptureItem,
  type Capture,
  type CaptureItem,
  type CaptureItemKind,
  type CaptureItemUpdate,
  type CapturePlace,
  discardCaptureItem,
  type ParentKind,
  type TaskPriority,
  undoCaptureItem,
  updateCaptureItem,
} from '@/lib/api'
import {
  clockLabel,
  ITEM_KIND_LABELS,
  PLACE_KIND_LABELS,
  placeKindsFor,
  resultHref,
  STATE_LABELS,
  SWITCHABLE_KINDS,
  takesPlace,
} from '@/lib/capture'
import { notifyInboxChanged } from '@/lib/quests'
import { cn } from '@/lib/utils'

const DATED: ReadonlySet<CaptureItemKind> = new Set([
  'task',
  'goal',
  'side_quest',
  'ambition',
  'habit_tick',
  'metric_value',
])

const chip =
  'inline-flex h-7 items-center gap-1 rounded-full border border-line px-2.5 text-xs text-ink motion-safe:transition-colors motion-safe:duration-200'

/** One proposed item: every field one tap from fixed, then Approve or Discard. */
export function CaptureItemRow({
  item,
  onChange,
}: {
  item: CaptureItem
  onChange: (capture: Capture) => void
}) {
  const [title, setTitle] = useState(item.title)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)

  useEffect(() => setTitle(item.title), [item.title])

  async function act(action: () => Promise<Capture>, failure: string) {
    setBusy(true)
    setError(null)
    try {
      onChange(await action())
      notifyInboxChanged()
    } catch (caught) {
      setError(errorMessage(caught, failure))
    } finally {
      setBusy(false)
    }
  }

  function patch(body: CaptureItemUpdate) {
    return act(() => updateCaptureItem(item.id, body), "Couldn't save that change.")
  }

  function saveTitle(event?: FormEvent) {
    event?.preventDefault()
    const trimmed = title.trim()
    if (trimmed === '' || trimmed === item.title) {
      setTitle(item.title)
      return
    }
    void patch({ title: trimmed })
  }

  if (item.state !== 'proposed') {
    const href = resultHref(item)
    const canUndo = item.state === 'auto_filed' || item.state === 'discarded'
    return (
      <li
        aria-label={item.title}
        className={cn(
          'flex items-center gap-2 rounded-xl px-3 py-2 text-sm',
          item.state === 'discarded' ? 'text-muted line-through' : 'text-ink',
        )}
      >
        <Check
          className={cn('size-4 shrink-0', item.state === 'discarded' ? 'invisible' : 'text-done')}
          aria-hidden
        />
        <span className="text-xs text-muted">{ITEM_KIND_LABELS[item.kind]}</span>
        <span className="min-w-0 flex-1 truncate">
          {item.title}
          {item.place !== null && <span className="text-muted"> · {item.place.label}</span>}
        </span>
        <span className="text-xs text-muted no-underline">{STATE_LABELS[item.state]}</span>
        {href !== null && (
          <Link to={href} className="text-xs text-accent hover:underline">
            Open
          </Link>
        )}
        {canUndo && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void act(() => undoCaptureItem(item.id), "Couldn't undo that.")}
          >
            <Undo2 className="size-3.5" aria-hidden />
            Undo
          </Button>
        )}
        {error !== null && (
          <span role="alert" className="text-xs text-bad">
            {error}
          </span>
        )}
      </li>
    )
  }

  const candidates = placeChoices(item)
  const placeKinds = placeKindsFor(item.kind)
  const questKinds = placeKinds.filter(
    (kind): kind is ParentKind => kind !== 'task' && kind !== 'habit',
  )

  return (
    <li
      aria-label={item.title}
      className="flex flex-col gap-2 rounded-xl border border-line/60 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Kind"
          className="h-8 w-auto text-xs"
          value={item.kind}
          disabled={busy}
          onChange={(event) => void patch({ kind: event.target.value as CaptureItemKind })}
        >
          {(SWITCHABLE_KINDS.includes(item.kind)
            ? SWITCHABLE_KINDS
            : [item.kind, ...SWITCHABLE_KINDS]
          ).map((kind) => (
            <option key={kind} value={kind}>
              {ITEM_KIND_LABELS[kind]}
            </option>
          ))}
        </Select>
        <form onSubmit={saveTitle} className="min-w-40 flex-1">
          <Input
            aria-label="Title"
            className="h-8"
            value={title}
            disabled={busy}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => saveTitle()}
          />
        </form>
        <Button
          size="sm"
          disabled={busy}
          aria-label={`Approve ${item.title}`}
          onClick={() => void act(() => approveCaptureItem(item.id), "Couldn't file it.")}
        >
          <Check className="size-3.5" aria-hidden />
          Approve
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          aria-label={`Discard ${item.title}`}
          onClick={() => void act(() => discardCaptureItem(item.id), "Couldn't discard it.")}
        >
          <X className="size-3.5" aria-hidden />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {item.target_label !== null && (
          <span className={cn(chip, 'bg-raised')}>{item.target_label}</span>
        )}
        {item.kind === 'metric_value' && (
          <span className="inline-flex items-center gap-1 text-muted">
            Value
            <Input
              type="number"
              aria-label="Value"
              className="h-7 w-20 text-xs"
              defaultValue={item.value ?? ''}
              disabled={busy}
              onBlur={(event) => {
                const next = event.target.value === '' ? null : Number(event.target.value)
                if (next !== item.value) void patch({ value: next })
              }}
            />
          </span>
        )}
        {DATED.has(item.kind) && (
          <span className="inline-flex items-center gap-1 text-muted">
            {item.kind === 'habit_tick' || item.kind === 'metric_value' ? 'Day' : 'Due'}
            <WhenInput
              type="date"
              aria-label="Date"
              className="h-7 w-auto text-xs"
              value={item.due_on ?? ''}
              disabled={busy}
              onCommit={(next) => void patch({ due_on: next || null })}
            />
          </span>
        )}
        {item.kind === 'task' && (
          <>
            <span className="inline-flex items-center gap-1 text-muted">
              From
              <WhenInput
                type="time"
                aria-label="Start time"
                className="h-7 w-auto text-xs"
                value={clockLabel(item.start_time) ?? ''}
                disabled={busy}
                onCommit={(next) => void patch({ start_time: next || null })}
              />
            </span>
            {item.start_time !== null && (
              <span className="inline-flex items-center gap-1 text-muted">
                to
                <WhenInput
                  type="time"
                  aria-label="End time"
                  className="h-7 w-auto text-xs"
                  value={clockLabel(item.end_time) ?? ''}
                  disabled={busy}
                  onCommit={(next) => void patch({ end_time: next || null })}
                />
              </span>
            )}
            <Select
              aria-label="Priority"
              className="h-7 w-auto text-xs"
              value={item.priority ?? ''}
              disabled={busy}
              onChange={(event) =>
                void patch({ priority: (event.target.value || null) as TaskPriority | null })
              }
            >
              <option value="">No priority</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </Select>
          </>
        )}
      </div>

      {takesPlace(item.kind) && (
        <fieldset className="flex flex-wrap items-center gap-1.5 text-xs" disabled={busy}>
          <legend className="sr-only">Where it goes</legend>
          <MapPin className="size-3.5 text-muted" aria-hidden />
          {candidates.map((place) => {
            const chosen = item.place?.kind === place.kind && item.place.key === place.key
            return (
              <button
                key={`${place.kind}-${place.key}`}
                type="button"
                aria-pressed={chosen}
                title={PLACE_KIND_LABELS[place.kind]}
                className={cn(
                  chip,
                  chosen ? 'border-accent bg-accent/15 font-medium' : 'hover:bg-raised',
                )}
                onClick={() =>
                  chosen ? undefined : void patch({ place_kind: place.kind, place_key: place.key })
                }
              >
                {place.label}
              </button>
            )
          })}
          <button
            type="button"
            aria-pressed={item.place === null}
            className={cn(
              chip,
              item.place === null ? 'border-accent bg-accent/15 font-medium' : 'hover:bg-raised',
            )}
            onClick={() =>
              item.place === null ? undefined : void patch({ place_kind: null, place_key: null })
            }
          >
            {item.kind === 'note' ? 'Unlinked' : item.kind === 'task' ? 'Inbox' : 'No place'}
          </button>
          {questKinds.length > 0 && (
            <button
              type="button"
              className={cn(chip, 'text-muted hover:bg-raised hover:text-ink')}
              onClick={() => setPicking(true)}
            >
              Other…
            </button>
          )}
        </fieldset>
      )}

      {item.span !== null && item.span !== '' && (
        <p className="text-xs text-muted">
          From “{item.span}”
          {item.when_words !== null && <> · read “{item.when_words}” as the date</>}
        </p>
      )}
      {error !== null && (
        <p role="alert" className="text-xs text-bad">
          {error}
        </p>
      )}

      <Leaving>
        {picking && (
          <OrganizePicker
            open={picking}
            onOpenChange={setPicking}
            title="Where does it go?"
            kinds={questKinds}
            onPick={async (target) => {
              setPicking(false)
              await patch({ place_kind: target.kind, place_key: String(target.id) })
            }}
          />
        )}
      </Leaving>
    </li>
  )
}

/** The suggestions, plus the chosen place when you picked one that was not suggested. */
function placeChoices(item: CaptureItem): CapturePlace[] {
  const choices = [...item.candidates]
  const place = item.place
  if (place !== null && !choices.some((c) => c.kind === place.kind && c.key === place.key)) {
    choices.unshift(place)
  }
  return choices.slice(0, 4)
}
