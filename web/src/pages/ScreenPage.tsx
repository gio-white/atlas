import { Settings2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { Sparkline } from '@/components/home/Charts'
import { EmptyState, PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import {
  Comparison,
  HourHeatmap,
  JUDGMENT_BG,
  JUDGMENT_LABEL,
  ScoreRing,
  StackedJudgmentBars,
} from '@/components/screen/Charts'
import { ShareBars } from '@/components/stats/Bars'
import { PeriodBar, usePeriod } from '@/components/stats/PeriodBar'
import { Badge } from '@/components/ui/badge'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ApiError, getScreenDashboard, type Period, type ScreenDashboard } from '@/lib/api'
import { useAsOf } from '@/lib/asOf'
import { shortDay } from '@/lib/dates'
import { formatDeltaFraction, formatMinutes } from '@/lib/format'
import { lastUpdatedLabel } from '@/lib/freshness'
import { viewKey } from '@/lib/pageViews'
import { addDays } from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'
import { useRememberedView } from '@/lib/viewCache'

const JUDGMENT_ORDER = ['useful', 'neutral', 'waste'] as const

export const SCORE_EXPLANATION =
  'How much of your screen time went to apps you count as Good. Neutral time counts for half.'

const PREVIOUS: Record<Period, string> = {
  day: 'the day before',
  week: 'last week',
  month: 'last month',
}

/** Prism → Screen time: the score and each day first, then where the time went, in the colours
 * of Good, Neutral and Bad, then devices, hours and the trend. */
export function ScreenPage() {
  const asOf = useAsOf()
  const period = usePeriod()
  const [dash, setDash] = useRememberedView<ScreenDashboard>(viewKey.screen(period, asOf))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setError(null)
    getScreenDashboard(period, asOf)
      .then((next) => {
        if (!cancelled) setDash(next)
      })
      .catch((caught: unknown) => {
        if (cancelled) return
        setError(caught instanceof ApiError ? caught.message : "Couldn't load screen time.")
        setDash(null)
      })
    return () => {
      cancelled = true
    }
  }, [asOf, period, setDash])

  if (error !== null) return <PageUnavailable title="Screen time" message={error} />
  if (dash === null) return <PageLoading />

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Screen time" />
      {dash.last_recorded_at === null ? (
        <EmptyState
          title="No screen time data yet"
          hint="It will appear here once a data source is connected."
        />
      ) : (
        <>
          <PeriodBar note={lastUpdatedLabel(dash.last_recorded_at)} />
          {dash.total === null ? (
            <EmptyState
              title="No screen time in this period"
              hint="Step back to an earlier period, or pick a longer one."
            />
          ) : (
            <ScreenDisplay dash={dash} period={period} />
          )}
        </>
      )}
      <SetupLink />
    </div>
  )
}

/** A week always has its seven places, so a day keeps its own as the week fills. */
function wholePeriod({ daily, range_start: start }: ScreenDashboard, period: Period) {
  if (period !== 'week') return daily
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index)
    return (
      daily.find((day) => day.date === date) ?? { date, total: 0, useful: 0, neutral: 0, waste: 0 }
    )
  })
}

function ScreenDisplay({ dash, period }: { dash: ScreenDashboard; period: Period }) {
  const delta = formatDeltaFraction(dash.delta_fraction)
  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-6">
      <Card className="flex flex-col gap-5 md:col-span-2 lg:col-span-2">
        <CardTitle>Score</CardTitle>
        <div className="flex items-center gap-4">
          <ScoreRing score={dash.score} band={dash.score_band} />
          <p className="min-w-0 text-xs text-muted">{SCORE_EXPLANATION}</p>
        </div>
        <dl className="mt-auto flex flex-col gap-2.5 text-sm">
          <Figure
            label="Total"
            note={delta === null ? undefined : `${delta} from ${PREVIOUS[period]}`}
          >
            {formatMinutes(dash.total)}
          </Figure>
          {period !== 'day' && (
            <>
              <Figure label="Daily average">{formatMinutes(dash.daily_average)}</Figure>
              {dash.longest_day !== null && (
                <Figure label="Longest day" note={shortDay(dash.longest_day.date)}>
                  {formatMinutes(dash.longest_day.minutes)}
                </Figure>
              )}
            </>
          )}
        </dl>
      </Card>

      <Card className="md:col-span-2 lg:col-span-4">
        <CardHeader className="flex-wrap">
          <CardTitle>{period === 'day' ? 'This day' : 'Each day'}</CardTitle>
          <ul className="flex flex-wrap gap-x-3 text-xs text-muted">
            {JUDGMENT_ORDER.map((judgment) => (
              <li key={judgment} className="flex items-center gap-1.5">
                <span aria-hidden className={cn('size-2 rounded-full', JUDGMENT_BG[judgment])} />
                {JUDGMENT_LABEL[judgment]}
              </li>
            ))}
          </ul>
        </CardHeader>
        <StackedJudgmentBars days={wholePeriod(dash, period)} now={dash.as_of} />
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Top apps</CardTitle>
        </CardHeader>
        <ShareBars
          label="Top apps"
          empty="No apps in this period."
          rows={dash.apps.map((app) => ({
            slug: app.slug,
            name: app.name,
            value: app.minutes,
            text: formatMinutes(app.minutes),
            detail: app.category_name,
            bar: JUDGMENT_BG[app.judgment],
          }))}
        />
      </Card>
      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Categories</CardTitle>
        </CardHeader>
        <ShareBars
          label="Categories"
          empty="No categories in this period."
          rows={dash.categories.map((category) => ({
            slug: category.slug,
            name: category.name,
            value: category.minutes,
            text: formatMinutes(category.minutes),
            detail: JUDGMENT_LABEL[category.judgment],
            bar: JUDGMENT_BG[category.judgment],
          }))}
        />
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Devices</CardTitle>
        </CardHeader>
        <ShareBars
          label="Devices"
          empty="No devices in this period."
          rows={dash.devices.map((device) => ({
            slug: device.slug,
            name: device.name,
            value: device.minutes,
            text: formatMinutes(device.minutes),
            bar: 'bg-cyan',
          }))}
        />
      </Card>
      <Card className="lg:col-span-4">
        <CardHeader>
          <CardTitle>Hours</CardTitle>
          <CardDescription>Sessions with a start and end time</CardDescription>
        </CardHeader>
        <HourHeatmap hours={dash.hours} period={period} />
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader className="flex-wrap">
          <CardTitle>Against {PREVIOUS[period]}</CardTitle>
        </CardHeader>
        <Comparison points={dash.comparison} previousLabel={PREVIOUS[period]} />
      </Card>
      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Last 8 weeks</CardTitle>
          <CardDescription>Daily average</CardDescription>
        </CardHeader>
        <div className="text-cyan">
          <Sparkline
            values={dash.trend.map((point) => point.daily_average ?? 0)}
            className="h-24 w-full"
          />
        </div>
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Insights</CardTitle>
        </CardHeader>
        {dash.insights.length === 0 ? (
          <p className="text-sm text-muted">Nothing to flag in this period.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {dash.insights.map((insight) => (
              <li key={insight.kind} className="rounded-2xl bg-[var(--quiet-fill)] p-3">
                <p className="text-sm font-medium">{insight.summary}</p>
                <p className="mt-1 text-sm text-muted">{insight.prescription}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Caps</CardTitle>
        </CardHeader>
        {dash.budgets.length === 0 ? (
          <p className="text-sm text-muted">No caps set. Add one in Settings.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {dash.budgets.map((budget) => (
              <li key={budget.slug} className="flex items-center justify-between gap-2">
                <span>{budget.name}</span>
                <Badge tone={budget.satisfied ? 'good' : 'bad'} className="normal-case">
                  {formatMinutes(budget.current_value)} / {formatMinutes(budget.target_value)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function Figure({ label, note, children }: { label: string; note?: string; children: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-semibold text-ink tabular-nums">
        {children}
        {note !== undefined && <span className="block text-xs font-normal text-muted">{note}</span>}
      </dd>
    </div>
  )
}

/** Configuration lives in Settings, apart from the data shown here. This is the way to it. */
function SetupLink() {
  const [params] = useSearchParams()
  const on = params.get('on')
  const search = on === null ? '' : new URLSearchParams({ on }).toString()
  return (
    <p>
      <Link
        to={{ pathname: '/settings/screen-time', search }}
        className="inline-flex items-center gap-2 text-sm font-medium text-accent hover:underline"
      >
        <Settings2 className="size-4" aria-hidden />
        Set up apps, categories and caps
      </Link>
    </p>
  )
}
