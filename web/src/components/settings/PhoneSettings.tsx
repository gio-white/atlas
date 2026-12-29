import { type ChangeEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import { PageError, PageLoading } from '@/components/PageState'
import { SettingsGroup, SettingsRow } from '@/components/settings/SettingsList'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  ApiError,
  createPhoneKey,
  deleteOtherData,
  deletePhoneKey,
  getPhone,
  type HealthHistory,
  type PhoneKey,
  type PhoneStatus,
  sendHealthHistory,
} from '@/lib/api'
import { dayLabel } from '@/lib/dates'
import { lastUpdatedLabel } from '@/lib/freshness'
import { arrivedRows, countsLabel, deliveryAddress, isOnlyLocal } from '@/lib/phone'

function failure(caught: unknown, fallback: string): string {
  return caught instanceof ApiError && caught.status === 0 ? caught.message : fallback
}

/** Copies `value`, shown in `shown`. Browsers offer the clipboard only over https, and Atlas is
 * often opened over plain http through Tailscale: there the text is selected and copied from the
 * page, and stays selected if even that is refused. */
async function copyText(value: string, shown: HTMLElement): Promise<boolean> {
  if (navigator.clipboard !== undefined) {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch {
      // Refused: fall through to the selection.
    }
  }
  window.getSelection()?.selectAllChildren(shown)
  return document.execCommand('copy')
}

type Shared = {
  status: PhoneStatus
  onChanged: () => Promise<void>
  onError: (message: string | null) => void
}

/** Settings → Devices, the iPhone part: its address and key, what has arrived, the past from a
 * Health file, and removing the sample data. */
export function PhoneSettings() {
  const [status, setStatus] = useState<PhoneStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => setStatus(await getPhone()), [])

  useEffect(() => {
    load().catch((caught: unknown) =>
      setError(failure(caught, "Couldn't load your iPhone's settings.")),
    )
  }, [load])

  if (status === null) return error === null ? <PageLoading /> : <PageError message={error} />

  const shared: Shared = { status, onChanged: load, onError: setError }
  return (
    <>
      {error !== null && <PageError message={error} />}
      <Connection {...shared} />
      <Arrived status={status} />
      <Past onSaved={load} />
      {status.other_nights + status.other_screen_sessions > 0 && <OtherData {...shared} />}
    </>
  )
}

function CopyRow({ label, hint, value }: { label: string; hint: string; value: string }) {
  const [copied, setCopied] = useState(false)
  const text = useRef<HTMLElement>(null)

  async function copy() {
    if (text.current !== null && (await copyText(value, text.current))) setCopied(true)
  }

  return (
    <SettingsRow label={label} hint={hint} stacked>
      <div className="flex items-center gap-3">
        <code
          ref={text}
          className="min-w-0 flex-1 select-all break-all rounded-lg bg-[var(--quiet-fill)] px-3 py-2 text-xs text-ink"
        >
          {value}
        </code>
        <Button
          type="button"
          variant="secondary"
          className="w-20 shrink-0"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => void copy()}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </SettingsRow>
  )
}

function Connection({ status, onChanged, onError }: Shared) {
  const [made, setMade] = useState<{ id: number; key: string } | null>(null)
  const [pending, setPending] = useState(false)
  const [removing, setRemoving] = useState<PhoneKey | null>(null)

  async function run(work: () => Promise<void>, fallback: string) {
    if (pending) return
    setPending(true)
    onError(null)
    try {
      await work()
      await onChanged()
    } catch (caught: unknown) {
      onError(failure(caught, fallback))
    } finally {
      setPending(false)
    }
  }

  return (
    <SettingsGroup title="iPhone">
      <CopyRow
        label="Address"
        hint={
          isOnlyLocal(window.location.hostname)
            ? 'This address only works on this computer. Open Atlas on your iPhone through Tailscale and copy it there.'
            : 'Where your iPhone sends its data.'
        }
        value={deliveryAddress(window.location.origin)}
      />
      <SettingsRow label="Key" hint="Lets your iPhone add data. It can't read anything in Atlas.">
        <Button
          type="button"
          variant={status.keys.length === 0 ? 'default' : 'secondary'}
          disabled={pending}
          onClick={() =>
            void run(async () => {
              const next = Math.max(0, ...status.keys.map((key) => key.id)) + 1
              setMade(await createPhoneKey(`iPhone key ${next}`))
            }, "Couldn't make a key. Try again.")
          }
        >
          New key
        </Button>
      </SettingsRow>
      {made !== null && (
        <CopyRow
          key={made.id}
          label="New key"
          hint="Copy it now. Atlas can't show it again."
          value={`Bearer ${made.key}`}
        />
      )}
      {status.keys.map((key) => (
        <SettingsRow
          key={key.id}
          label={key.name}
          hint={
            lastUpdatedLabel(key.last_used_at)?.replace('Last updated', 'Last used') ??
            'Not used yet'
          }
        >
          <Button type="button" variant="secondary" onClick={() => setRemoving(key)}>
            Remove
          </Button>
        </SettingsRow>
      ))}
      <Confirm
        open={removing !== null}
        title="Remove this key?"
        action="Remove"
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const key = removing
          setRemoving(null)
          if (key === null) return
          void run(async () => {
            await deletePhoneKey(key.id)
            setMade((current) => (current?.id === key.id ? null : current))
          }, "Couldn't remove the key. Try again.")
        }}
      >
        Anything that uses it stops sending data. What has already arrived stays.
      </Confirm>
    </SettingsGroup>
  )
}

function Arrived({ status }: { status: PhoneStatus }) {
  const last = status.last_delivery
  const rows = arrivedRows(status)
  return (
    <SettingsGroup title="What has arrived">
      {last === null && rows.length === 0 && (
        <p className="px-5 py-4 text-sm text-muted">
          Nothing yet. Sleep, health, and screen time will be listed here once your iPhone sends
          them.
        </p>
      )}
      {last !== null && (
        <SettingsRow
          label={lastUpdatedLabel(last.received_at)?.replace('Last updated', 'Last delivery')}
          hint={`From ${last.sender}: ${countsLabel(last.counts) ?? 'nothing new'}`}
        />
      )}
      {last !== null && last.problems.length > 0 && (
        <details className="px-5 py-4 text-sm">
          <summary className="cursor-pointer font-medium text-ink">
            Some of it couldn't be read
          </summary>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-xs text-muted">
            {last.problems.map((problem) => (
              <li key={problem} className="break-words">
                {problem}
              </li>
            ))}
          </ul>
        </details>
      )}
      {rows.length > 0 && (
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 px-5 py-4 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="contents">
              <dt className="text-muted">{row.label}</dt>
              <dd className="text-right tabular-nums text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </SettingsGroup>
  )
}

function Past({ onSaved }: { onSaved: () => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<HealthHistory | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(chosen: File, save: boolean) {
    setPending(true)
    setError(null)
    try {
      setResult(await sendHealthHistory(chosen, save))
      if (save) await onSaved()
    } catch (caught: unknown) {
      setResult(null)
      setError(
        caught instanceof ApiError && (caught.status === 0 || caught.status === 400)
          ? caught.message
          : "Couldn't read the file. Try again.",
      )
    } finally {
      setPending(false)
    }
  }

  function onChoose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0]
    if (chosen !== undefined) {
      setFile(chosen)
      setResult(null)
      void send(chosen, false)
    }
    // So that choosing the same file again counts as a change.
    event.target.value = ''
  }

  const canAdd = result !== null && !result.saved && countsLabel(result.counts) !== null
  return (
    <SettingsGroup title="Your past">
      <SettingsRow
        label="Health file"
        hint="In the Health app, open your profile and choose Export All Health Data. Then choose that zip file here."
      >
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          aria-label="Health file"
          tabIndex={-1}
          onChange={onChoose}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => input.current?.click()}
        >
          Choose file
        </Button>
      </SettingsRow>
      {(pending || error !== null || result !== null) && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm"
          aria-live="polite"
        >
          <p className={error === null ? 'min-w-0 flex-1 text-ink' : 'text-bad'}>
            {pending
              ? 'Reading the file. A long history can take a minute.'
              : (error ?? historyLabel(result))}
          </p>
          {!pending && file !== null && canAdd && (
            <Button type="button" onClick={() => void send(file, true)}>
              Add to Atlas
            </Button>
          )}
        </div>
      )}
    </SettingsGroup>
  )
}

function historyLabel(result: HealthHistory | null): string {
  if (result === null) return ''
  const found = countsLabel(result.counts)
  if (found === null) return 'Nothing new in this file. Atlas already has it all.'
  if (result.saved) return `Added ${found}.`
  const { first_day: first, last_day: last } = result
  const span =
    first !== null && last !== null
      ? ` The file covers ${dayLabel(first)} to ${dayLabel(last)}.`
      : ''
  return `Found ${found} to add.${span}`
}

function OtherData({ onChanged, onError }: Shared) {
  const [asking, setAsking] = useState(false)
  return (
    <SettingsGroup title="Sample data">
      <SettingsRow
        label="Sleep and screen time from elsewhere"
        hint="Nights and app use that didn't come from your iPhone, such as the sample data. Mixed with yours, they make averages wrong."
      >
        <Button type="button" variant="destructive" onClick={() => setAsking(true)}>
          Delete
        </Button>
      </SettingsRow>
      <Confirm
        open={asking}
        title="Delete sleep and screen time from elsewhere?"
        action="Delete"
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false)
          onError(null)
          deleteOtherData()
            .then(onChanged)
            .catch((caught: unknown) => onError(failure(caught, "Couldn't delete it. Try again.")))
        }}
      >
        Every night and app session that didn't come from your iPhone is deleted. This can't be
        undone. Habits that read them are worked out again.
      </Confirm>
    </SettingsGroup>
  )
}

function Confirm({
  open,
  title,
  action,
  children,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  action: string
  children: ReactNode
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>
        <DialogActions>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm}>
            {action}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  )
}
