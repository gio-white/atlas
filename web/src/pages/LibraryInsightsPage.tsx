import { useEffect, useState } from 'react'

import { Cover } from '@/components/library/Posters'
import { TitleDialog } from '@/components/library/TitleDialog'
import { useLibrary } from '@/components/library/useLibrary'
import { EmptyState, PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { ShareBars } from '@/components/stats/Bars'
import { PeriodBar, usePeriod } from '@/components/stats/PeriodBar'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ApiError,
  getLibraryDashboard,
  type LibraryDashboard,
  type LibraryTitle,
  type Period,
} from '@/lib/api'
import { useAsOf } from '@/lib/asOf'
import { KIND_LABEL, STATUS_LABEL } from '@/lib/library'
import { viewKey } from '@/lib/pageViews'
import { useRememberedView } from '@/lib/viewCache'

const IN_PERIOD: Record<Period, string> = {
  day: 'this day',
  week: 'this week',
  month: 'this month',
}

/** Library → Insights: what you finished in a day, a week, or a month. */
export function LibraryInsightsPage() {
  const asOf = useAsOf()
  const period = usePeriod()
  const { titles, topics, error: libraryError, refresh } = useLibrary()
  const [dash, setDash] = useRememberedView<LibraryDashboard>(viewKey.library(period, asOf))
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<LibraryTitle | null>(null)

  // `titles` changes when a title is edited here, so the figures follow it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again after an edit
  useEffect(() => {
    let cancelled = false
    setError(null)
    getLibraryDashboard(period, asOf)
      .then((next) => {
        if (!cancelled) setDash(next)
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(caught instanceof ApiError ? caught.message : "Couldn't load insights.")
      })
    return () => {
      cancelled = true
    }
  }, [asOf, period, setDash, titles])

  const failed = libraryError ?? error
  if (failed !== null) return <PageUnavailable title="Insights" message={failed} />
  if (dash === null || titles === null) return <PageLoading />
  if (titles.length === 0) {
    return (
      <EmptyState
        title="Nothing in the library yet"
        hint="Add a film, series, book, podcast, or album and insights will appear here."
      />
    )
  }

  const empty = `Nothing finished ${IN_PERIOD[period]}.`
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Insights" />
      <PeriodBar />
      <section className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Finished" value={dash.finished_in_range} hint={IN_PERIOD[period]} />
        <StatCard label="In progress" value={dash.in_progress} hint="right now" />
        <StatCard label={STATUS_LABEL.queued} value={dash.queued} hint="waiting" />
        <StatCard label="Dropped" value={dash.dropped} hint="left unfinished" />
      </section>
      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Finished by kind</CardTitle>
          </CardHeader>
          <ShareBars
            label="Finished by kind"
            empty={empty}
            rows={dash.by_kind.map((row) => ({
              slug: row.kind,
              name: KIND_LABEL[row.kind],
              value: row.count,
              text: String(row.count),
              bar: 'bg-done',
            }))}
          />
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Finished by tag</CardTitle>
          </CardHeader>
          <ShareBars
            label="Finished by tag"
            empty={empty}
            rows={dash.by_topic.map((row) => ({
              slug: row.slug,
              name: row.name,
              value: row.count,
              text: String(row.count),
              bar: 'bg-done',
            }))}
          />
        </Card>
      </section>
      {dash.recently_finished.length > 0 && (
        <section aria-labelledby="recently-finished" className="flex flex-col gap-3">
          <h2 id="recently-finished" className="text-xl font-semibold tracking-tight text-ink">
            Finished lately
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]">
            {dash.recently_finished.map((title) => (
              <li key={title.slug}>
                <Cover title={title} onOpen={() => setEditing(title)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <TitleDialog
        open={editing !== null}
        onOpenChange={(next) => !next && setEditing(null)}
        title={editing}
        defaultKind="film"
        topics={topics}
        takenSlugs={titles.map((title) => title.slug)}
        onSaved={refresh}
      />
    </div>
  )
}

function StatCard({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Card>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-3xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted">{hint}</p>
    </Card>
  )
}
