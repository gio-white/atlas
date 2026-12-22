import { useOutletContext } from 'react-router-dom'

/** Opens the large calendar on a `YYYY-MM-DD` day, growing out of the pane at `from`. */
export type OpenCalendar = (day: string, from: DOMRect | null) => void

export type ShellContext = {
  asOf: string
  displayName: string
  /** Saves the name on this device and updates every page that shows it. */
  setDisplayName: (name: string) => void
  /** Tasks in the Inbox still to sort, for the Inbox tab's badge. */
  inboxCount: number
  openLog: () => void
  /** Shows another day (`YYYY-MM-DD`), or today again with `''`. */
  setAsOf: (value: string) => void
  openCalendar: OpenCalendar
}

export function useShell(): ShellContext {
  return useOutletContext<ShellContext>()
}

export function useAsOf(): string {
  return useShell().asOf
}
