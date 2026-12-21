import { createContext, useContext, useEffect, useId } from 'react'

/** Sets (or, with `null`, clears) a page's own title for the header, under the page's id. */
export type SetHeaderTitle = (id: string, title: string | null) => void

export const HeaderTitleContext = createContext<SetHeaderTitle>(() => undefined)

/**
 * Gives the header a better title for this page once the page knows it (a habit's name), in
 * place of the one its address gives (`pageTitle`). Cleared when the page goes. Each page
 * registers under its own id, so a page fading out after a page change can't clear the title the
 * next page just set.
 */
export function useHeaderTitle(title: string | null | undefined): void {
  const set = useContext(HeaderTitleContext)
  const id = useId()
  useEffect(() => {
    set(id, title ?? null)
    return () => set(id, null)
  }, [set, id, title])
}
