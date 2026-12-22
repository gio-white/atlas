import { createContext, useContext, useEffect, useId, useRef } from 'react'

import type { PageTitle } from '@/lib/nav'

/** A page's own title: a name, or the page above it as a link (`PageTitle`). */
export type HeaderTitle = string | PageTitle

/** Sets (or, with `null`, clears) a page's own title for the header, under the page's id. */
export type SetHeaderTitle = (id: string, title: HeaderTitle | null) => void

export const HeaderTitleContext = createContext<SetHeaderTitle>(() => undefined)

/**
 * Gives the header a better title for this page once the page knows it (a habit's name), in
 * place of the one its address gives (`pageTitle`). Cleared when the page goes. Each page
 * registers under its own id, so a page fading out after a page change can't clear the title the
 * next page just set.
 */
export function useHeaderTitle(title: HeaderTitle | null | undefined): void {
  const set = useContext(HeaderTitleContext)
  const id = useId()
  // Compared by what it says, so a caller may build the title on every render.
  const titleRef = useRef(title)
  titleRef.current = title
  const key = JSON.stringify(title ?? null)
  useEffect(() => {
    set(id, titleRef.current ?? null)
    void key
    return () => set(id, null)
  }, [set, id, key])
}
