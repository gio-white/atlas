import { useRef, useState } from 'react'

import { SettingsRow } from '@/components/settings/SettingsList'
import { Button } from '@/components/ui/button'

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

/** A setting that is a text to take somewhere else, with a button that copies it. */
export function CopyRow({ label, hint, value }: { label: string; hint: string; value: string }) {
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
