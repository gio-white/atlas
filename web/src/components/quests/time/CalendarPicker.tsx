import { CalendarDays, Check, Copy, LogOut, RefreshCw } from 'lucide-react'
import { useState } from 'react'

import { SendSessions } from '@/components/quests/time/SendSessions'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select } from '@/components/ui/select'
import type { CalendarSource, Calendars } from '@/lib/api'
import type { PlanHours } from '@/lib/freeTime'
import { cn } from '@/lib/utils'

/**
 * The calendars drawn on the Plan, as toggle chips: Atlas's own sessions first, then each
 * Google calendar in its colour. "Calendars" opens the connect / manage dialog.
 */
export function CalendarPicker({
  calendars,
  showSessions,
  onToggleSessions,
  onToggle,
  onManage,
}: {
  calendars: Calendars | null
  showSessions: boolean
  onToggleSessions: () => void
  onToggle: (calendar: CalendarSource) => void
  onManage: () => void
}) {
  return (
    <fieldset
      aria-label="Calendars shown"
      className="relative -mx-1 flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto px-1 py-1 touch:-my-0.5 touch:py-1.5 [scrollbar-width:none] lg:flex-wrap"
    >
      <ToggleChip
        label="Atlas sessions"
        color="var(--accent)"
        on={showSessions}
        onClick={onToggleSessions}
      />
      {(calendars?.calendars ?? []).map((calendar) => (
        <ToggleChip
          key={calendar.id}
          label={calendar.name}
          color={calendar.color}
          on={calendar.visible}
          onClick={() => onToggle(calendar)}
        />
      ))}
      <button
        type="button"
        onClick={onManage}
        className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap text-muted transition-colors hover:bg-[var(--glass-fill-hover)] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      >
        <CalendarDays className="size-4" aria-hidden />
        Calendars
      </button>
    </fieldset>
  )
}

function ToggleChip({
  label,
  color,
  on,
  onClick,
}: {
  label: string
  color: string
  on: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'glass inline-flex min-h-8 max-w-56 shrink-0 items-center gap-2 rounded-full px-3 text-sm transition-[opacity,color] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
        on ? 'text-ink' : 'text-muted opacity-70 hover:opacity-100',
      )}
    >
      <span
        className="flex size-3.5 shrink-0 items-center justify-center rounded-[5px] transition-colors"
        style={on ? { background: color } : { boxShadow: `inset 0 0 0 1.5px ${color}` }}
        aria-hidden
      >
        {on && <Check className="size-2.5 text-white" strokeWidth={3.5} />}
      </span>
      <span className="truncate">{label}</span>
    </button>
  )
}

const HOUR_OPTIONS = Array.from({ length: 25 }, (_, hour) => hour)

/** What the Plan shows: the hours free times are looked for in, cancelled sessions, and Google
 * Calendar (connect, refresh, disconnect, and the one-time setup when it is missing). */
export function CalendarsDialog({
  open,
  onOpenChange,
  calendars,
  busy,
  error,
  onConnect,
  onSync,
  onDisconnect,
  onToggle,
  onSend,
  hours,
  onHours,
  showCancelled,
  onShowCancelled,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  calendars: Calendars | null
  busy: boolean
  error: string | null
  onConnect: (sendSessions: boolean) => void
  onSync: () => void
  onDisconnect: () => void
  onToggle: (calendar: CalendarSource) => void
  onSend: (enabled: boolean) => void
  hours: PlanHours
  onHours: (hours: PlanHours) => void
  showCancelled: boolean
  onShowCancelled: (show: boolean) => void
}) {
  const [sendToo, setSendToo] = useState(true)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Calendars</DialogTitle>
          <DialogDescription>What the Plan shows, and when you like to work.</DialogDescription>
        </DialogHeader>
        <fieldset className="flex flex-wrap items-center gap-2 text-sm text-ink">
          <legend className="sr-only">Hours free times are offered in</legend>
          <span className="flex-1">Offer free times between</span>
          <HourSelect
            label="From"
            value={hours.from}
            options={HOUR_OPTIONS.filter((hour) => hour * 60 < hours.to)}
            onChange={(from) => onHours({ ...hours, from })}
          />
          <span className="text-muted">and</span>
          <HourSelect
            label="To"
            value={hours.to}
            options={HOUR_OPTIONS.filter((hour) => hour * 60 > hours.from)}
            onChange={(to) => onHours({ ...hours, to })}
          />
        </fieldset>
        <label className="flex items-center justify-between gap-3 text-sm text-ink">
          Show cancelled sessions
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={showCancelled}
            onChange={(event) => onShowCancelled(event.target.checked)}
          />
        </label>
        <div className="border-t border-line/60 pt-4">
          <h3 className="text-base font-medium text-ink">Google Calendar</h3>
          <p className="text-sm text-muted">
            Atlas reads your calendars so you can plan around them, and never changes them.
          </p>
        </div>
        {error !== null && (
          <p role="alert" className="rounded-xl bg-warn/10 px-3 py-2 text-sm text-ink">
            {error}
          </p>
        )}
        {calendars === null ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : !calendars.configured ? (
          <SetupSteps redirectUri={calendars.redirect_uri} />
        ) : calendars.account === null ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
              Sign in with Google and allow Atlas to see your calendars. You can choose which ones
              show on the Plan afterwards.
            </p>
            <label className="flex items-start gap-3 text-sm text-ink">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-accent"
                checked={sendToo}
                onChange={(event) => setSendToo(event.target.checked)}
              />
              <span>
                Also send my sessions to Google, in a new calendar called Atlas. Google shows a box
                for each permission: tick both.
              </span>
            </label>
            <Button onClick={() => onConnect(sendToo)} disabled={busy} className="self-start">
              <CalendarDays className="size-4" aria-hidden />
              Connect Google Calendar
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              Connected as <span className="font-medium text-ink">{calendars.account}</span>
            </p>
            <SendSessions
              sending={calendars.sessions}
              busy={busy}
              onChange={onSend}
              onSignIn={() => onConnect(true)}
            />
            <h4 className="-mb-2 text-sm font-medium text-ink">Shown on the Plan</h4>
            <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
              {calendars.calendars.map((calendar) => (
                <li key={calendar.id}>
                  <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-raised">
                    <input
                      type="checkbox"
                      className="size-4"
                      style={{ accentColor: calendar.color }}
                      checked={calendar.visible}
                      onChange={() => onToggle(calendar)}
                    />
                    <span className="flex-1 truncate text-sm text-ink">{calendar.name}</span>
                    {calendar.primary && <span className="text-xs text-muted">Main</span>}
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={onSync} disabled={busy}>
                <RefreshCw className={cn('size-4', busy && 'animate-spin')} aria-hidden />
                Refresh list
              </Button>
              <Button variant="ghost" onClick={onDisconnect} disabled={busy}>
                <LogOut className="size-4" aria-hidden />
                Disconnect
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function HourSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: number
  options: number[]
  onChange: (minutes: number) => void
}) {
  return (
    <Select
      aria-label={label}
      className="w-24 tabular-nums"
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
    >
      {options.map((hour) => (
        <option key={hour} value={hour * 60}>
          {String(hour).padStart(2, '0')}:00
        </option>
      ))}
    </Select>
  )
}

function SetupSteps({ redirectUri }: { redirectUri: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex flex-col gap-3 text-sm text-ink">
      <p className="text-muted">
        One-time setup: Atlas signs in with an OAuth client from your own Google Cloud project, so
        your calendar data goes only between Google and this computer.
      </p>
      <ol className="flex list-decimal flex-col gap-1.5 pl-5">
        <li>
          In Google Cloud Console, create a project and enable the <b>Google Calendar API</b>.
        </li>
        <li>
          Set up the OAuth consent screen. Choose <b>Personal</b> if Google offers it: only your
          account can sign in, and the sign-in does not expire every week. Otherwise choose External
          and add yourself as a test user.
        </li>
        <li>
          Create an OAuth client ID of type <b>Web application</b> with this redirect URI:
        </li>
      </ol>
      <div className="flex items-center gap-2 rounded-xl bg-raised px-3 py-2">
        <code className="min-w-0 flex-1 truncate text-xs">{redirectUri}</code>
        <button
          type="button"
          onClick={() => {
            // The browser may refuse, or have no clipboard on a plain http address. The address
            // stays on screen to select by hand.
            void navigator.clipboard?.writeText(redirectUri).then(
              () => setCopied(true),
              () => undefined,
            )
          }}
          className="inline-flex size-8 items-center justify-center rounded-full text-muted hover:text-ink"
          aria-label="Copy redirect URI"
        >
          {copied ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
        </button>
      </div>
      <p>
        Then start Atlas with <code className="text-xs">ATLAS_GOOGLE_CLIENT_ID</code> and{' '}
        <code className="text-xs">ATLAS_GOOGLE_CLIENT_SECRET</code> set, and come back here.
      </p>
      <p className="text-xs text-muted">
        An External consent screen left in Testing asks you to sign in again every 7 days. A
        Personal one does not, but the choice is made when the project is new.
      </p>
    </div>
  )
}
