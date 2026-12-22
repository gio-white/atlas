import { SquareLibrary } from 'lucide-react'
import { useState } from 'react'

import { TitleDetails } from '@/components/library/TitleDetails'
import { TitleDialog } from '@/components/library/TitleDialog'
import type { Library } from '@/components/library/useLibrary'
import { useHeaderAdd } from '@/components/shell/useHeaderAdd'
import type { LibraryKind, LibraryTitle } from '@/lib/api'

type Form = { title: LibraryTitle | null; link: string | null }

/**
 * The windows every Library page shares: a title's details, and the form that adds or edits one.
 * Also puts Title in the header's Add. Render `windows` once at the end of the page.
 */
export function useTitleWindows(library: Library, defaultKind: LibraryKind = 'film') {
  const [shown, setShown] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const add = (link: string | null = null) => setForm({ title: null, link })
  useHeaderAdd([{ label: 'Title', icon: SquareLibrary, onSelect: () => add() }])

  const titles = library.titles ?? []
  const windows = (
    <>
      <TitleDetails
        title={titles.find((title) => title.slug === shown) ?? null}
        error={library.editError}
        onOpenChange={(next) => !next && setShown(null)}
        onEdit={(title) => {
          setShown(null)
          setForm({ title, link: null })
        }}
        onChange={(slug, change) => void library.quickEdit(slug, change)}
      />
      <TitleDialog
        open={form !== null}
        onOpenChange={(next) => !next && setForm(null)}
        title={form?.title ?? null}
        initialLink={form?.link ?? null}
        defaultKind={defaultKind}
        topics={library.topics}
        titles={titles}
        onSaved={library.refresh}
      />
    </>
  )
  return { open: (title: LibraryTitle) => setShown(title.slug), add, windows }
}
