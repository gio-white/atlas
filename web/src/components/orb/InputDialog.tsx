import { useEffect, useState } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { audioInputs, inputAudio } from '@/lib/homeSphere'

/** Pick which input the orb follows: a microphone, or a loopback of what the computer plays. */
export function InputDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (deviceId: string) => void
}) {
  const [inputs, setInputs] = useState<{ id: string; label: string }[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setError(false)
    // Names only show once an input is allowed, so ask once, then let go of it.
    void inputAudio(null)
      .then(async (stream) => {
        for (const track of stream.getTracks()) track.stop()
        const found = await audioInputs()
        if (!cancelled) setInputs(found)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
    return () => {
      cancelled = true
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Follow an input</DialogTitle>
          <DialogDescription>
            To follow what your computer plays, pick a loopback: Stereo Mix on Windows, “Monitor of
            …” on Linux, or a virtual cable such as BlackHole on a Mac. Sound is only measured here,
            never recorded.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-bad">
            Atlas can’t use audio inputs. Allow it in the browser’s site settings.
          </p>
        ) : inputs === null ? (
          <p className="text-sm text-muted">Looking for inputs…</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {inputs.map((input) => (
              <li key={input.id}>
                <button
                  type="button"
                  onClick={() => onPick(input.id)}
                  className="flex min-h-10 w-full items-center rounded-lg px-3 text-left text-sm text-ink hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  {input.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
