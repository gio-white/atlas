import { useCallback, useEffect, useRef, useState } from 'react'

import {
  ApiError,
  type LibraryTitle,
  type LibraryTopic,
  listLibraryTitles,
  listLibraryTopics,
  updateLibraryTitle,
} from '@/lib/api'

/** What can be changed in place, without the form. */
export type QuickEdit = Partial<Pick<LibraryTitle, 'status' | 'rating' | 'progress'>>

/** Every title and tag, loaded once per page, with a refresh for after edits. */
export function useLibrary() {
  const [titles, setTitles] = useState<LibraryTitle[] | null>(null)
  const [topics, setTopics] = useState<LibraryTopic[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editError, setEditError] = useState<string | null>(null)
  const lastEdit = useRef(new Map<string, number>())

  const refresh = useCallback(async () => {
    const [nextTitles, nextTopics] = await Promise.all([
      listLibraryTitles(),
      listLibraryTopics().catch(() => []),
    ])
    setTitles(nextTitles)
    setTopics(nextTopics)
  }, [])

  useEffect(() => {
    let cancelled = false
    setError(null)
    refresh().catch((caught: unknown) => {
      if (!cancelled) {
        setError(caught instanceof ApiError ? caught.message : 'Couldn’t load the library.')
      }
    })
    return () => {
      cancelled = true
    }
  }, [refresh])

  /** Changes a title on screen at once, then saves it. The server's answer replaces it (it stamps
   * dates), unless a newer change to the same title is on its way; a failure puts back what is
   * saved and says so. */
  const quickEdit = useCallback(
    async (slug: string, change: QuickEdit) => {
      const run = (lastEdit.current.get(slug) ?? 0) + 1
      lastEdit.current.set(slug, run)
      const put = (next: (title: LibraryTitle) => LibraryTitle) =>
        setTitles(
          (current) => current?.map((item) => (item.slug === slug ? next(item) : item)) ?? null,
        )
      setEditError(null)
      put((title) => ({ ...title, ...change }))
      try {
        const saved = await updateLibraryTitle(slug, change)
        if (lastEdit.current.get(slug) === run) put(() => saved)
      } catch (caught) {
        setEditError(caught instanceof ApiError ? caught.message : 'Couldn’t save that change.')
        await refresh().catch(() => undefined)
      }
    },
    [refresh],
  )

  return { titles, topics, error, editError, refresh, quickEdit }
}

export type Library = ReturnType<typeof useLibrary>
