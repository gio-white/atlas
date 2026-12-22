import { Navigate, useParams } from 'react-router-dom'

import { LibraryBrowser } from '@/components/library/LibraryBrowser'
import { useCarriedSearch } from '@/components/library/useCarriedSearch'
import { useLibrary } from '@/components/library/useLibrary'
import { useTitleWindows } from '@/components/library/useTitleWindows'
import { PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { categoryFor, categoryFromPath } from '@/lib/library'

/** Library → a category: its titles as covers or as a list, with search and filters. */
export function LibraryCategoryPage() {
  const { category: raw } = useParams()
  const category = categoryFromPath(raw)
  const search = useCarriedSearch()
  const library = useLibrary()
  const meta = categoryFor(category ?? 'all')
  const { open, add, windows } = useTitleWindows(library, meta.kinds[0])

  if (category === null) return <Navigate to={{ pathname: '/library', search }} replace />
  if (library.error !== null) return <PageUnavailable title={meta.label} message={library.error} />
  if (library.titles === null) return <PageLoading />

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={meta.label} />
      <LibraryBrowser
        key={category}
        titles={library.titles}
        category={category}
        error={library.editError}
        onOpen={open}
        onAdd={() => add()}
        onChange={(slug, change) => void library.quickEdit(slug, change)}
      />
      {windows}
    </div>
  )
}
