import { useState } from 'react'

import { errorText } from '@/components/prism/useLoaded'

/** One change at a time: whether it is being saved, and what went wrong with the last one.
 * `run` answers whether it worked. `after` also runs when it failed, since a change of several
 * steps may have got half way. */
export function useChange(after: () => Promise<unknown>) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(change: () => Promise<unknown>): Promise<boolean> {
    setSaving(true)
    setError(null)
    let worked = true
    try {
      await change()
    } catch (caught) {
      setError(errorText(caught))
      worked = false
    }
    await after()
    setSaving(false)
    return worked
  }
  return { saving, error, run }
}
