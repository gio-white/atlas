import { LogIn } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { CalendarSending } from '@/lib/api'
import { formatBlockDay, formatTime } from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

/** Where sending stands, in one line. The API counts what is still waiting. */
function statusOf(sending: CalendarSending): string {
  if (!sending.enabled) {
    if (sending.pending > 0) return 'Taking the sessions still ahead out of Google…'
    return sending.allowed
      ? 'Off. Past sessions stay in Google.'
      : 'Off. Google asks for your permission first.'
  }
  if (sending.pending > 0) {
    const count = `${sending.pending} ${sending.pending === 1 ? 'change' : 'changes'}`
    return sending.error === null ? `Sending ${count}…` : `${count} waiting. Atlas keeps trying.`
  }
  if (sending.sent_at === null) return 'On. Sessions you plan appear in Google within seconds.'
  return `Up to date. Last sent ${formatBlockDay(sending.sent_at)} at ${formatTime(sending.sent_at)}.`
}

/** The switch that keeps an "Atlas" calendar in Google matching the Plan, and how it is going. */
export function SendSessions({
  sending,
  busy,
  onChange,
  onSignIn,
}: {
  sending: CalendarSending
  busy: boolean
  onChange: (enabled: boolean) => void
  onSignIn: () => void
}) {
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-raised px-3 py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h4 id="send-sessions" className="text-sm font-medium text-ink">
            Send my sessions to Google
          </h4>
          <p id="send-sessions-hint" className="text-sm text-muted">
            In a calendar of their own called Atlas. Change them here: edits made in Google are put
            back.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={sending.enabled}
          aria-labelledby="send-sessions"
          aria-describedby="send-sessions-hint"
          disabled={busy}
          onClick={() => onChange(!sending.enabled)}
          className={cn(
            'relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50 motion-safe:transition-colors',
            sending.enabled ? 'bg-accent' : 'bg-line',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'inline-block size-5 rounded-full bg-surface shadow-sm motion-safe:transition-transform',
              sending.enabled ? 'translate-x-[1.375rem]' : 'translate-x-0.5',
            )}
          />
        </button>
      </div>
      {sending.error !== null && <p className="text-sm text-warn">{sending.error}</p>}
      <p role="status" className="text-xs text-muted tabular-nums">
        {statusOf(sending)}
      </p>
      {sending.needs_sign_in && (
        <Button size="sm" onClick={onSignIn} disabled={busy} className="self-start">
          <LogIn className="size-4" aria-hidden />
          Sign in again
        </Button>
      )}
    </section>
  )
}
