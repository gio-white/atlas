import { CloudOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Glass } from '@/components/glass/Glass'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { StatusToast } from '@/components/ui/status-toast'
import { formatDate, shortDay } from '@/lib/dates'
import { lastInTouch, reachable, useOffline, watchLink } from '@/lib/offline'
import { todayIso } from '@/lib/utils'
import { dismissRefused, sendWaiting, useWaitingToSend } from '@/lib/waiting'

/** "14:05", or "Sat 26 Dec, 22:10" for another day. */
export function momentLabel(iso: string, today: string): string {
  const at = new Date(iso)
  const day = todayIso(at)
  const time = formatDate(at, { hour: '2-digit', minute: '2-digit', hour12: false })
  return day === today ? time : `${shortDay(day)}, ${time}`
}

/**
 * Says that the computer is away and how much waits to be sent: a small glass capsule above the
 * dock, over the page so nothing moves. Pressing it lists what waits. It is there only while the
 * computer is away or something still waits.
 */
export function OfflineNote() {
  const away = useOffline()
  const { waiting, refused } = useWaitingToSend()
  const [open, setOpen] = useState(false)
  const [looking, setLooking] = useState(false)
  const [sent, setSent] = useState<string | null>(null)
  const before = useRef(waiting.length)

  useEffect(watchLink, [])
  useEffect(() => {
    if (before.current > 0 && waiting.length === 0 && refused.length === 0)
      setSent('Everything you did offline is saved.')
    else if (waiting.length > 0) setSent(null)
    before.current = waiting.length
  }, [waiting.length, refused.length])

  const shown = away || waiting.length > 0 || refused.length > 0
  const seen = lastInTouch()
  const when = seen === null ? null : momentLabel(seen, todayIso())

  async function tryNow() {
    setLooking(true)
    try {
      if (await reachable()) await sendWaiting()
    } finally {
      setLooking(false)
    }
  }

  return (
    <>
      <StatusToast message={sent} />
      {shown && (
        <Glass
          as="button"
          type="button"
          radius={999}
          onClick={() => setOpen(true)}
          className="offline-note appear fixed left-1/2 z-30 inline-flex min-h-11 -translate-x-1/2 items-center gap-2 rounded-full px-4 text-xs font-medium whitespace-nowrap text-ink"
        >
          <CloudOff className="size-4 text-accent" aria-hidden />
          <span>
            {away ? 'Offline' : 'Back online'}
            {waiting.length > 0 && ` · ${waiting.length} to send`}
            {refused.length > 0 && ` · ${refused.length} not saved`}
          </span>
        </Glass>
      )}
      <Dialog open={open && shown} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{away ? "Can't reach your computer" : 'Back online'}</DialogTitle>
            <DialogDescription>
              {away
                ? `You're seeing what this device saved${when === null ? '' : `, last updated ${when}`}. Habits, notes and new tasks are kept here and sent when your computer answers. Other changes have to wait.`
                : 'What you did offline is being sent.'}
            </DialogDescription>
          </DialogHeader>
          {waiting.length > 0 && (
            <NoteList title="To send" items={waiting.map(({ id, label }) => ({ id, label }))} />
          )}
          {refused.length > 0 && (
            <NoteList
              title="Atlas couldn't save these"
              items={refused.map((label, index) => ({ id: `${index}:${label}`, label }))}
            />
          )}
          <div className="flex flex-wrap gap-2">
            {(away || waiting.length > 0) && (
              <Button type="button" disabled={looking} onClick={() => void tryNow()}>
                {looking ? 'Trying…' : 'Try now'}
              </Button>
            )}
            {refused.length > 0 && (
              <Button type="button" variant="outline" onClick={dismissRefused}>
                Clear the list
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

function NoteList({ title, items }: { title: string; items: { id: string; label: string }[] }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-2xs font-semibold tracking-wider text-muted uppercase">{title}</h3>
      <ul className="max-h-[40svh] overflow-y-auto text-sm">
        {items.map(({ id, label }) => (
          <li key={id} className="border-b border-line py-2 break-words last:border-0">
            {label}
          </li>
        ))}
      </ul>
    </section>
  )
}
