import { shortDay } from '@/lib/dates'
import { canSave, LATE_MS, reachable, readSaved, SAVED_MARK, save } from '@/lib/offline'
import { asYouLeftIt, habitName, sendOrKeep, type Waiting } from '@/lib/waiting'

export type ValueType = 'bool' | 'count' | 'quantity' | 'duration' | 'rating' | 'text'
export type Aggregation = 'sum' | 'last' | 'mean' | 'max' | 'min'
export type Direction = 'higher_is_better' | 'lower_is_better' | 'neutral'
export type Period = 'day' | 'week' | 'month'
export type Comparator = 'at_least' | 'at_most' | 'exactly'
/** How often a habit is due (docs/domain/habits.md). */
export type HabitFrequency = 'every_day' | 'specific_days' | 'times_a_week' | 'times_a_month'
/** Ticked by you, or read from a source (sleep, screen time, planned sessions). */
type HabitCheck = 'manual' | 'data'
export type HabitSource =
  | 'wake_time'
  | 'bedtime'
  | 'time_asleep'
  | 'screen_bad_apps'
  | 'screen_category'
  | 'screen_app'
  | 'screen_total'
  | 'sessions_planned'
export type HabitThreshold = 'at_least' | 'at_most' | 'before' | 'after'
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'anytime'
type Source = 'cli' | 'api' | 'import' | 'phone'

/** How a metric came to exist. Only `manual` ones are set up by hand; `screen` ones are written by
 * device data. */
type MetricOrigin = 'manual' | 'habit' | 'screen' | 'journal'

export type Metric = {
  id: number
  slug: string
  origin: MetricOrigin
  name: string
  value_type: ValueType
  unit: string | null
  aggregation: Aggregation
  direction: Direction
  archived_at: string | null
}

export type Entry = {
  id: number
  metric: string
  occurred_on: string
  occurred_at: string | null
  value_num: number | null
  value_bool: boolean | null
  value_text: string | null
  note: string | null
  source: Source
  created_at: string
}

/** A rule version: the one in force today. A data rule's `value` is minutes (a duration) or
 * minutes after midnight (a time of day). */
export type HabitRule = {
  starts_on: string
  frequency: HabitFrequency
  check: HabitCheck
  weekdays: number[] | null
  times: number | null
  source: HabitSource | null
  source_ref: string | null
  /** The category's or app's name, for a rule on one. */
  source_ref_name: string | null
  threshold: HabitThreshold | null
  value: number | null
}

export type Habit = {
  id: number
  slug: string
  name: string
  time_of_day: TimeOfDay
  first_day: string
  archived_at: string | null
  /** Your own flag from the habit's menu; never part of how a day is judged. */
  flag?: HabitFlag | null
  rule: HabitRule
}

/** How you've flagged a habit (docs/domain/habits.md, Flags). */
export type HabitFlag = 'priority' | 'watch' | 'steady'

/** One day of one habit (docs/domain/habits.md, Day results). `value` is a data habit's
 * reading: minutes, or a time of day in minutes after midnight (negative for a session planned the
 * day before). */
export type HabitDayStatus =
  | 'not_scheduled'
  | 'upcoming'
  | 'frozen'
  | 'done'
  | 'not_done'
  | 'open'
  | 'in_progress'
  | 'waiting'
  | 'blank'
export type HabitDayReason =
  | 'no_data'
  | 'data_incomplete'
  | 'waiting_for_data'
  | 'over_limit'
  | 'set_by_you'
  | 'frozen'

export type HabitDayResult = {
  day: string
  status: HabitDayStatus
  reason: HabitDayReason | null
  value: number | null
}

export type HabitStreak = { count: number; period: Period }

/** A weekly or monthly habit's Done days and target in the period holding the day. */
export type HabitProgress = { period: Period; done: number; target: number }

export type HabitDayRow = {
  habit: Habit
  result: HabitDayResult
  streak: HabitStreak
  progress: HabitProgress | null
}

/** The Day tab: the day's scheduled active habits, Morning first, and its Monday–Sunday week. */
export type HabitsDay = {
  day: string
  done: number
  total: number
  week: { day: string; done: number; total: number }[]
  rows: HabitDayRow[]
}

/** The Week tab: every active habit's Monday–Sunday, and Habits kept for this week so far and
 * the same days of last week. */
/** How a habit's week is going against its target. */
export type HabitPace = 'kept' | 'on_track' | 'behind' | 'missed'

/** A habit's target for a week or a month: its scheduled days summed for a daily habit, else
 * its weeks' or month's targets. `expected` is what a steady pace would have done by now;
 * `left` the Done days still possible. */
export type HabitTarget = {
  period: Period
  done: number
  target: number
  expected: number
  left: number
  pace: HabitPace
  /** Done days past the target: a habit of 5 a week done 6 times has 1. */
  extra: number
}

/** Habits kept in one week or month (to the As of day for the current one). */
export type HabitSpanKept = {
  start: string
  end: string
  done: number
  target: number
  share: number | null
}

export type HabitSpanRow = {
  habit: Habit
  /** Every day of the week or month. */
  days: HabitDayResult[]
  streak: HabitStreak
  progress: HabitProgress | null
  /** Null when the week or month asks nothing of the habit. */
  target: HabitTarget | null
  best_streak: number
  kept: HabitKept
  /** The same days of the week or month before. */
  kept_previous: HabitKept
  kept_last_4_weeks: HabitKept
  /** The last 8 weeks or 6 months, oldest first. */
  trend: HabitSpanKept[]
}

/** What the Habits page shows: a week or a month of every active habit with its target and
 * pace, and the figures for the stats under the calendar, for all habits and for each one. */
export type HabitSpan = 'week' | 'month'

export type HabitsSpanView = {
  span: HabitSpan
  as_of: string
  start: string
  end: string
  rows: HabitSpanRow[]
  kept: HabitKept
  kept_previous: HabitKept
  kept_last_4_weeks: HabitKept
  /** Each day: scheduled, unfrozen habits and how many were done. */
  days: { day: string; done: number; total: number }[]
  /** The last 8 weeks or 6 months, oldest first; the last is the current one. */
  trend: HabitSpanKept[]
}

export type HabitKept = { done: number; target: number; share: number | null }

type HabitPeriodState = 'kept' | 'missed' | 'running' | 'waiting' | 'frozen' | 'upcoming'

/** One period of a habit: a day, a Monday–Sunday week, or a calendar month. */
type HabitPeriod = {
  period: Period
  start: string
  end: string
  target: number
  done: number
  state: HabitPeriodState
}

/** One habit's page: streaks, Kept last 4 weeks, 12 weeks of history, the last 14 days (newest
 * first), and its freezes (its own and those for every habit). */
export type HabitDetail = {
  habit: Habit
  as_of: string
  current_streak: HabitStreak
  best_streak: number
  kept_last_4_weeks: HabitKept
  history: HabitPeriod[]
  recent: HabitDayResult[]
  freezes: HabitFreeze[]
  /** Your day notes within `recent`, oldest first. */
  notes: HabitNote[]
}

/** A short note you wrote about one day of a habit. */
export type HabitNote = { day: string; text: string; updated_at: string }

/** A freeze for one habit (`habit` is its slug) or for every habit (`habit` null). */
export type HabitFreeze = {
  id: number
  habit: string | null
  start_on: string
  end_on: string
  reason: string | null
  created_at: string
}

export type ScreenJudgment = 'useful' | 'waste' | 'neutral'
type ScreenScoreBand = 'good' | 'ok' | 'poor'
type ScreenInsightKind =
  | 'weekend_spike'
  | 'waste_share'
  | 'late_night'
  | 'improving'
  | 'sequence'
  | 'budget'
export type ScreenBudgetTargetKind = 'judgment' | 'category' | 'total'

type ScreenJudgmentTotals = {
  useful: number | null
  waste: number | null
  neutral: number | null
  total: number | null
}

export type ScreenBudget = {
  id: number
  slug: string
  name: string
  target_kind: ScreenBudgetTargetKind
  target_slug: string
  period: Period
  target_value: number
  comparator: Comparator
  active_from: string
  active_to: string | null
}

export type ScreenBudgetStatus = {
  slug: string
  name: string
  target_kind: ScreenBudgetTargetKind
  target_slug: string
  period: Period
  target_value: number
  comparator: Comparator
  current_value: number | null
  satisfied: boolean
  scheduled: boolean
  current_streak: number
  longest_streak: number
  adherence: number | null
  as_of: string
}

type ScreenAppShare = {
  slug: string
  name: string
  category: string
  category_name: string
  judgment: ScreenJudgment
  minutes: number
  share: number
}

type ScreenCategoryShare = {
  slug: string
  name: string
  judgment: ScreenJudgment
  minutes: number
  share: number
  apps: ScreenAppShare[]
}

type ScreenDeviceShare = {
  slug: string
  name: string
  minutes: number
  share: number
}

export type ScreenDayBar = {
  date: string
  useful: number
  waste: number
  neutral: number
  total: number
}

type ScreenComparisonPoint = {
  current: number
  previous: number
}

type ScreenTrendPoint = {
  week_start: string
  daily_average: number | null
}

type ScreenLongestDay = {
  date: string
  minutes: number
}

type ScreenInsight = {
  kind: ScreenInsightKind
  summary: string
  prescription: string
}

export type ScreenDashboard = {
  period: Period
  as_of: string
  range_start: string
  range_end: string
  previous_start: string
  previous_end: string
  total: number | null
  daily_average: number | null
  longest_day: ScreenLongestDay | null
  delta_minutes: number | null
  delta_fraction: number | null
  score: number | null
  score_band: ScreenScoreBand | null
  judgments: ScreenJudgmentTotals
  apps: ScreenAppShare[]
  categories: ScreenCategoryShare[]
  devices: ScreenDeviceShare[]
  daily: ScreenDayBar[]
  comparison: ScreenComparisonPoint[]
  hours: number[][]
  trend: ScreenTrendPoint[]
  insights: ScreenInsight[]
  budgets: ScreenBudgetStatus[]
  last_recorded_at: string | null
}

export type ScreenCategory = {
  id: number
  slug: string
  name: string
  judgment: ScreenJudgment
  archived_at: string | null
}

export type ScreenApp = {
  id: number
  slug: string
  name: string
  category: string
  metric: string
  archived_at: string | null
}

export type ScreenDevice = {
  id: number
  slug: string
  name: string
  /** Everything up to this moment has arrived from the device (UTC); null until it says so. */
  complete_through: string | null
  archived_at: string | null
}

export type SleepStage = 'awake' | 'rem' | 'light' | 'deep'

export type SleepStageMinutes = Record<SleepStage, number>

type SleepSegment = {
  stage: SleepStage
  start_offset: number
  end_offset: number
}

export type SleepNight = {
  date: string
  session_id: number | null
  started_at: string
  ended_at: string
  bed_offset: number
  wake_offset: number
  in_bed_minutes: number
  asleep_minutes: number
  stages: SleepStageMinutes
  segments: SleepSegment[]
}

export type SleepView = {
  as_of: string
  range_start: string
  range_end: string
  /** Minutes asleep to reach: your sleep habit's, or 7h. */
  goal: number
  night: SleepNight | null
  days: { date: string; night: SleepNight | null }[]
  nights_logged: number
  average_asleep: number | null
  average_bed_offset: number | null
  average_wake_offset: number | null
  average_stages: SleepStageMinutes | null
  bed_spread: number | null
  wake_spread: number | null
  last_recorded_at: string | null
}

export type JournalDay = {
  as_of: string
  text: string | null
  entry_id: number | null
}

export type LibraryKind =
  | 'film'
  | 'series'
  | 'anime'
  | 'video'
  | 'podcast'
  | 'book'
  | 'music'
  | 'other'
export type LibraryStatus = 'queued' | 'in_progress' | 'done' | 'dropped'

export type LibraryTopic = {
  id: number
  slug: string
  name: string
  archived_at: string | null
}

type LibraryTopicRef = {
  slug: string
  name: string
}

export type LibraryTitle = {
  slug: string
  name: string
  kind: LibraryKind
  creator: string | null
  recommended_by: string | null
  status: LibraryStatus
  started_on: string | null
  finished_on: string | null
  progress: string | null
  note: string | null
  rating: number | null
  link: string | null
  topics: LibraryTopicRef[]
  image: string | null
  created_at: string | null
}

export type LibraryLinkSuggestion = {
  link: string
  name: string | null
  kind: LibraryKind | null
  creator: string | null
  image_url: string | null
  existing: string | null
}

type LibraryKindCount = {
  kind: LibraryKind
  count: number
  share: number
}

type LibraryTopicCount = {
  slug: string
  name: string
  count: number
  share: number
}

type LibraryShelves = {
  queued: LibraryTitle[]
  in_progress: LibraryTitle[]
  done: LibraryTitle[]
  dropped: LibraryTitle[]
}

export type LibraryDashboard = {
  period: Period
  as_of: string
  range_start: string
  range_end: string
  finished_in_range: number
  started_in_range: number
  queued: number
  in_progress: number
  done: number
  dropped: number
  by_kind: LibraryKindCount[]
  by_topic: LibraryTopicCount[]
  recently_finished: LibraryTitle[]
  library: LibraryShelves
}

export type EntryCreate = {
  metric: string
  value?: boolean | number | string | null
  occurred_on?: string | null
  occurred_at?: string | null
  note?: string | null
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export const API_UNREACHABLE = "Couldn't reach your computer. Is it on, with Atlas running?"

export function queryString(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const encoded = search.toString()
  return encoded ? `?${encoded}` : ''
}

function errorDetail(payload: unknown, status: number, statusText: string): string {
  if (
    payload !== null &&
    typeof payload === 'object' &&
    'detail' in payload &&
    typeof payload.detail === 'string' &&
    payload.detail !== ''
  ) {
    return payload.detail
  }
  // A field the server could not accept comes back as a list of what is wrong with it.
  if (payload !== null && typeof payload === 'object' && 'detail' in payload) {
    const first: unknown = Array.isArray(payload.detail) ? payload.detail[0] : null
    if (first !== null && typeof first === 'object' && 'msg' in first) return String(first.msg)
  }
  if (status === 502 || status === 503 || status === 504) {
    return API_UNREACHABLE
  }
  return statusText || API_UNREACHABLE
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  // A FormData body sets its own multipart content type, boundary included.
  if (
    init?.body !== undefined &&
    !(init.body instanceof FormData) &&
    !headers.has('content-type')
  ) {
    headers.set('content-type', 'application/json')
  }
  const ask = () => fetch(path, { ...init, headers })
  const reading = init?.method === undefined || init.method === 'GET'
  let response: Response
  try {
    response = await (reading ? readSaved(path, ask) : ask())
  } catch {
    throw new ApiError(0, API_UNREACHABLE)
  }
  if (!reading) return answerOf(response)
  const fresh = !response.headers?.has(SAVED_MARK)
  const answer = await answerOf<T>(response, fresh ? (text) => void save(path, text) : undefined)
  return asYouLeftIt(path, answer)
}

/** What the server said, or an error for what it refused. `keep` gets the text as it came. */
async function answerOf<T>(response: Response, keep?: (text: string) => void): Promise<T> {
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null)
    throw new ApiError(response.status, errorDetail(payload, response.status, response.statusText))
  }
  if (response.status === 204) {
    return undefined as T
  }
  if (keep === undefined || !canSave()) return (await response.json()) as T
  const text = await response.text()
  keep(text)
  return JSON.parse(text) as T
}

/** A write that is kept on this device when the computer is away (`lib/waiting.ts`). */
function sendLater<T>(what: Omit<Waiting, 'id'>, standIn: T): Promise<T> {
  const { path, method, body } = what
  const headers = body === null ? undefined : { 'content-type': 'application/json' }
  return sendOrKeep<T>(what, standIn, answerOf, () => fetch(path, { method, body, headers })).catch(
    (caught: unknown) => {
      throw caught instanceof TypeError ? new ApiError(0, API_UNREACHABLE) : caught
    },
  )
}

export function listMetrics(includeArchived = false): Promise<Metric[]> {
  return request(`/metrics${queryString({ include_archived: includeArchived || undefined })}`)
}

export function listEntries(filters?: {
  metric?: string
  /** `false` leaves out entries written by device data (screen time) rather than typed. */
  include_automatic?: boolean
  start_on?: string
  end_on?: string
  limit?: number
}): Promise<Entry[]> {
  return request(`/entries${queryString(filters ?? {})}`)
}

export function listHabits(): Promise<Habit[]> {
  return request('/habits')
}

export function getHabitsDay(asOf?: string): Promise<HabitsDay> {
  return request(`/views/habits/day${queryString({ as_of: asOf })}`)
}

/** The Habits page's week (`span` week) or month (`span` month) holding `asOf`. */
export function getHabitsSpan(span: HabitSpan, asOf?: string): Promise<HabitsSpanView> {
  return request(`/views/habits/${span}${queryString({ as_of: asOf })}`)
}

/** One habit's page; `days` asks for a longer `recent` (14 by default, at most 91). */
export function getHabitDetail(slug: string, asOf?: string, days?: number): Promise<HabitDetail> {
  return request(`/views/habit/${encodeURIComponent(slug)}${queryString({ as_of: asOf, days })}`)
}

/** Write the note for one day of a habit; blank text removes it. */
export function setHabitNote(slug: string, day: string, text: string): Promise<HabitNote | null> {
  return sendLater<HabitNote | null>(
    {
      path: `/habits/${encodeURIComponent(slug)}/days/${day}/note`,
      method: 'PUT',
      body: JSON.stringify({ text }),
      label: `${habitName(slug)}, note for ${shortDay(day)}: ${text.trim() || 'removed'}`,
      note: { slug, day, text },
    },
    null,
  )
}

/** A rule as the API takes it: a habit you tick has no data fields. */
export type HabitRuleInput = {
  frequency: HabitFrequency
  check: HabitCheck
  weekdays: number[] | null
  times: number | null
  source: HabitSource | null
  source_ref: string | null
  threshold: HabitThreshold | null
  value: number | null
}

export function createHabit(body: {
  name: string
  time_of_day: TimeOfDay
  rule: HabitRuleInput
  first_day?: string
}): Promise<Habit> {
  return request('/habits', { method: 'POST', body: JSON.stringify(body) })
}

/** Rename, move, or change the rule; a rule change applies from today or to all past days. */
export function updateHabit(
  slug: string,
  body: {
    name?: string
    time_of_day?: TimeOfDay
    rule?: HabitRuleInput
    apply?: 'from_today' | 'all_days'
  },
): Promise<Habit> {
  return request(`/habits/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function archiveHabit(slug: string): Promise<Habit> {
  return request(`/habits/${encodeURIComponent(slug)}/archive`, { method: 'POST' })
}

/** Flag a habit Priority, Watch, or Steady; `null` clears its flag. */
export function setHabitFlag(slug: string, flag: HabitFlag | null): Promise<Habit> {
  const path = `/habits/${encodeURIComponent(slug)}/flag`
  return flag === null
    ? request(path, { method: 'DELETE' })
    : request(path, { method: 'PUT', body: JSON.stringify({ flag }) })
}

/** Restore an archived habit; the days it was archived are frozen. */
export function restoreHabit(slug: string): Promise<Habit> {
  return request(`/habits/${encodeURIComponent(slug)}/restore`, { method: 'POST' })
}

/** Delete a habit with its rule versions, marks, own freezes, and quest links. */
export function deleteHabit(slug: string): Promise<void> {
  return request(`/habits/${encodeURIComponent(slug)}`, { method: 'DELETE' })
}

/** Answer a habit's day: Done or Not done, set by you. */
export function setHabitDay(
  slug: string,
  day: string,
  result: 'done' | 'not_done',
): Promise<{ day: string; result: 'done' | 'not_done' | null }> {
  return sendLater(
    {
      path: `/habits/${encodeURIComponent(slug)}/days/${day}`,
      method: 'PUT',
      body: JSON.stringify({ result }),
      label: `${habitName(slug)}: ${result === 'done' ? 'done' : 'not done'}, ${shortDay(day)}`,
      habit: { slug, day, result },
    },
    { day, result },
  )
}

/** Remove the day's answer: untick a habit you tick, or use the data again. */
export function clearHabitDay(slug: string, day: string): Promise<void> {
  return sendLater<void>(
    {
      path: `/habits/${encodeURIComponent(slug)}/days/${day}`,
      method: 'DELETE',
      body: null,
      label: `${habitName(slug)}: tick removed, ${shortDay(day)}`,
      habit: { slug, day, result: null },
    },
    undefined,
  )
}

export function listFreezes(habit?: string): Promise<HabitFreeze[]> {
  return request(`/freezes${queryString({ habit })}`)
}

export function createFreeze(body: {
  habit?: string
  start_on?: string
  end_on?: string
  reason?: string
}): Promise<HabitFreeze> {
  return request('/freezes', { method: 'POST', body: JSON.stringify(body) })
}

export function deleteFreeze(id: number): Promise<void> {
  return request(`/freezes/${id}`, { method: 'DELETE' })
}

export function getScreenDashboard(period: Period, asOf?: string): Promise<ScreenDashboard> {
  return request(`/screen/dashboard${queryString({ period, as_of: asOf })}`)
}

/** Each day's screen time from `start` to `end`, the dashboard's daily bars for any span. */
export function getScreenDaily(start: string, end: string): Promise<ScreenDashboard['daily']> {
  return request(`/screen/daily${queryString({ start, end })}`)
}

export function listScreenCategories(includeArchived = false): Promise<ScreenCategory[]> {
  return request(
    `/screen/categories${queryString({ include_archived: includeArchived || undefined })}`,
  )
}

export function createScreenCategory(body: {
  slug: string
  judgment: ScreenJudgment
  name?: string | null
}): Promise<ScreenCategory> {
  return request('/screen/categories', { method: 'POST', body: JSON.stringify(body) })
}

export function listScreenApps(includeArchived = false): Promise<ScreenApp[]> {
  return request(`/screen/apps${queryString({ include_archived: includeArchived || undefined })}`)
}

export function createScreenApp(body: {
  slug: string
  category: string
  name?: string | null
}): Promise<ScreenApp> {
  return request('/screen/apps', { method: 'POST', body: JSON.stringify(body) })
}

export function listScreenDevices(includeArchived = false): Promise<ScreenDevice[]> {
  return request(
    `/screen/devices${queryString({ include_archived: includeArchived || undefined })}`,
  )
}

export function createScreenDevice(body: {
  slug: string
  name?: string | null
}): Promise<ScreenDevice> {
  return request('/screen/devices', { method: 'POST', body: JSON.stringify(body) })
}

export function updateScreenCategory(
  slug: string,
  body: { name?: string | null; judgment?: ScreenJudgment | null },
): Promise<ScreenCategory> {
  return request(`/screen/categories/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function updateScreenApp(
  slug: string,
  body: { name?: string | null; category?: string | null },
): Promise<ScreenApp> {
  return request(`/screen/apps/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function listScreenBudgets(): Promise<ScreenBudget[]> {
  return request('/screen/budgets')
}

export function createScreenBudget(body: {
  slug: string
  name?: string | null
  target_kind: ScreenBudgetTargetKind
  target_slug: string
  period: Period
  target_value: number
  comparator: Comparator
  active_from?: string | null
}): Promise<ScreenBudget> {
  return request('/screen/budgets', { method: 'POST', body: JSON.stringify(body) })
}

export function updateScreenBudget(
  slug: string,
  body: {
    name?: string | null
    target_value?: number | null
    comparator?: Comparator | null
    active_to?: string | null
  },
): Promise<ScreenBudget> {
  return request(`/screen/budgets/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function getLibraryDashboard(period: Period, asOf?: string): Promise<LibraryDashboard> {
  return request(`/library/dashboard${queryString({ period, as_of: asOf })}`)
}

export function listLibraryTopics(includeArchived = false): Promise<LibraryTopic[]> {
  return request(
    `/library/topics${queryString({ include_archived: includeArchived || undefined })}`,
  )
}

export function listLibraryTitles(filters?: {
  kind?: LibraryKind
  status?: LibraryStatus
  topic?: string
}): Promise<LibraryTitle[]> {
  return request(
    `/library/titles${queryString({
      kind: filters?.kind,
      status: filters?.status,
      topic: filters?.topic,
    })}`,
  )
}

export function createLibraryTitle(body: {
  slug: string
  kind: LibraryKind
  name?: string | null
  creator?: string | null
  recommended_by?: string | null
  status?: LibraryStatus
  started_on?: string | null
  finished_on?: string | null
  progress?: string | null
  note?: string | null
  rating?: number | null
  link?: string | null
  topics?: string[]
  image_url?: string | null
}): Promise<LibraryTitle> {
  return request('/library/titles', { method: 'POST', body: JSON.stringify(body) })
}

export function updateLibraryTitle(
  slug: string,
  body: {
    name?: string
    kind?: LibraryKind
    creator?: string | null
    recommended_by?: string | null
    status?: LibraryStatus
    started_on?: string | null
    finished_on?: string | null
    progress?: string | null
    note?: string | null
    rating?: number | null
    link?: string | null
    topics?: string[]
    image_url?: string | null
  },
): Promise<LibraryTitle> {
  return request(`/library/titles/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function lookupLibraryLink(url: string): Promise<LibraryLinkSuggestion> {
  return request('/library/lookup', { method: 'POST', body: JSON.stringify({ url }) })
}

export function deleteLibraryTitle(slug: string): Promise<void> {
  return request(`/library/titles/${encodeURIComponent(slug)}`, { method: 'DELETE' })
}

export async function uploadLibraryImage(slug: string, file: File): Promise<LibraryTitle> {
  const body = new FormData()
  body.append('file', file)
  let response: Response
  try {
    response = await fetch(`/library/titles/${encodeURIComponent(slug)}/image`, {
      method: 'PUT',
      body,
    })
  } catch {
    throw new ApiError(0, API_UNREACHABLE)
  }
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null)
    throw new ApiError(response.status, errorDetail(payload, response.status, response.statusText))
  }
  return (await response.json()) as LibraryTitle
}

export function getSleepView(asOf?: string, days?: number): Promise<SleepView> {
  return request(`/sleep/view${queryString({ as_of: asOf, days })}`)
}

export function getJournal(asOf?: string): Promise<JournalDay> {
  return request(`/journal${queryString({ as_of: asOf })}`)
}

export function logEntry(body: EntryCreate): Promise<Entry> {
  return request('/entries', { method: 'POST', body: JSON.stringify(body) })
}

export function amendEntry(
  id: number,
  body: Partial<Pick<EntryCreate, 'value' | 'occurred_on' | 'occurred_at' | 'note'>>,
): Promise<Entry> {
  return request(`/entries/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
}

export function deleteEntry(id: number): Promise<void> {
  return request(`/entries/${id}`, { method: 'DELETE' })
}

export function createMetric(body: {
  /** Left out, the slug is made from the name. */
  slug?: string
  value_type: ValueType
  aggregation: Aggregation
  name?: string | null
  unit?: string | null
  direction?: Direction
}): Promise<Metric> {
  return request('/metrics', { method: 'POST', body: JSON.stringify(body) })
}

export function updateMetric(
  slug: string,
  body: { name?: string; unit?: string | null; direction?: Direction },
): Promise<Metric> {
  return request(`/metrics/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function archiveMetric(slug: string): Promise<Metric> {
  return request(`/metrics/${encodeURIComponent(slug)}/archive`, { method: 'POST' })
}

// --- Quests (docs/domain/quests.md, docs/domain/time-blocks.md) ------------------------------
// Every quest entity uses its integer id. Q2 and Q3 build on these; add nothing here for them.

export type QuestKind = 'ambition' | 'goal' | 'milestone' | 'side_quest' | 'chapter' | 'task'
export type ParentKind = 'ambition' | 'goal' | 'milestone' | 'chapter' | 'side_quest'
export type PromoteKind = Exclude<QuestKind, 'task'>
export type QuestStatus = 'active' | 'completed' | 'archived'
export type TaskStatus = 'todo' | 'in_progress' | 'completed'
export type TaskPriority = 'low' | 'normal' | 'high'
type ChapterState = 'empty' | 'not_started' | 'in_progress' | 'completed'
/** `missed`: the session's time came and it did not happen ("Didn't happen"). */
export type TimeBlockStatus = 'scheduled' | 'completed' | 'cancelled' | 'missed'

export type ItemRef = { kind: QuestKind; id: number; title: string }

export type TimeBlock = {
  id: number
  task_id: number
  start_at: string
  end_at: string
  status: TimeBlockStatus
  provider: 'internal'
  external_event_id: string | null
  created_at: string
  updated_at: string
  minutes: number
  unconfirmed: boolean
  overlaps: boolean
}

export type QuestTask = {
  id: number
  title: string
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  estimate_minutes: number | null
  due_on: string | null
  weight: number | null
  weight_share: number | null
  position: number
  parent: ItemRef | null
  path: ItemRef[]
  inbox: boolean
  standalone: boolean
  organized_at: string | null
  started_at: string | null
  completed_at: string | null
  archived_at: string | null
  created_at: string
  updated_at: string
  planned_minutes: number
  block_count: number
}

export type QuestTaskDetail = QuestTask & { blocks: TimeBlock[] }

type QuestState = {
  id: number
  title: string
  description: string | null
  position: number
  archived_at: string | null
  created_at: string
  updated_at: string
  path: ItemRef[]
  /** 0–1, or null when nothing is under it yet ("Not broken down yet"). */
  progress: number | null
  done_tasks: number
  total_tasks: number
  planned_minutes: number
  eligible: boolean
  open_children: ItemRef[]
  next_action: QuestTask | null
}

type PaceState = 'ahead' | 'on_pace' | 'behind' | 'overdue'

/** Whether a dated item keeps up with a straight line from its start to its date (server rule). */
export type Pace = {
  state: PaceState
  /** Days ahead or behind (overdue: days past the date); 0 when on pace. */
  days: number
  /** Days from today to the date; negative once it has passed. */
  days_left: number
  expected: number
}

type Completable = QuestState & {
  status: QuestStatus
  completed_at: string | null
  completed_with_open_items: boolean
}

export type Ambition = Completable & {
  target_on: string | null
  weight: number | null
  goal_count: number
  task_count: number
}

export type QuestGoal = Completable & {
  ambition_id: number | null
  success_description: string | null
  due_on: string | null
  weight: number | null
  weight_share: number | null
  milestone_count: number
  task_count: number
  pace: Pace | null
}

export type QuestMilestone = Completable & {
  goal_id: number
  due_on: string | null
  weight: number | null
  weight_share: number | null
  chapter_count: number
  task_count: number
  pace: Pace | null
}

export type SideQuest = Completable & {
  due_on: string | null
  chapter_count: number
  task_count: number
  pace: Pace | null
}

export type Chapter = QuestState & {
  milestone_id: number | null
  side_quest_id: number | null
  weight: number | null
  weight_share: number | null
  state: ChapterState
  task_count: number
}

export type ChapterTree = { chapter: Chapter; tasks: QuestTask[] }
export type MilestoneTree = {
  milestone: QuestMilestone
  chapters: ChapterTree[]
  tasks: QuestTask[]
}
type AmbitionSection = { ambition: Ambition; goals: QuestGoal[]; tasks: QuestTask[] }
export type MainQuests = { ambitions: AmbitionSection[]; independent_goals: QuestGoal[] }
export type GoalTree = { goal: QuestGoal; milestones: MilestoneTree[]; tasks: QuestTask[] }
/** How an item counts toward one item above it: its share, and what finishing it adds (0–1). */
export type AboveItem = { item: ItemRef; share: number; adds: number }
/** How recently a goal was worked on. `quiet_days` counts from then, or from its creation. */
export type GoalActivity = {
  last_worked_on: string | null
  quiet_days: number
  warmth: 'warm' | 'cold' | null
}
export type AmbitionTree = { ambition: Ambition; goals: GoalTree[]; tasks: QuestTask[] }
/** The whole main quest hierarchy; `items` is keyed `kind-id` for goals, milestones and tasks. */
export type QuestMap = {
  ambitions: AmbitionTree[]
  independent_goals: GoalTree[]
  items: Record<string, { above: AboveItem[]; activity: GoalActivity | null }>
}
export type SideQuestTree = { side_quest: SideQuest; chapters: ChapterTree[]; tasks: QuestTask[] }
export type SideQuests = { side_quests: SideQuest[]; standalone_tasks: QuestTask[] }
export type Inbox = {
  count: number
  tasks: QuestTask[]
  /** Sessions that ended without an answer, on any day. */
  unanswered: number
}
export type ScheduledBlock = { block: TimeBlock; task: QuestTask }
/** A goal pinned to Home: its road, how it moves, and what this week holds for it. */
export type PinnedGoal = {
  goal: QuestGoal
  milestones: QuestMilestone[]
  activity: GoalActivity
  /** What finishing its next task adds to its progress, 0…1. */
  next_adds: number | null
  /** This week's sessions, cancelled ones left out. */
  sessions: ScheduledBlock[]
  /** Minutes of finished sessions in each of the last six weeks, this week last. */
  weeks: { start: string; minutes: number }[]
  planned_minutes: number
  done_minutes: number
  /** Progress gained since Monday, 0…1. */
  gained: number | null
  started_on: string
  /** When it is done at the pace of the last six weeks; null when nothing moved. */
  forecast: { on: string; days_late: number | null } | null
}
/** The goals on Home (`chosen` is false while you pinned none and the first ones show), the other
 * active goals, and the ambitions the shown ones feed. */
export type PinnedGoals = {
  chosen: boolean
  pinned: PinnedGoal[]
  others: QuestGoal[]
  ambitions: Ambition[]
}
export type TodayQuests = {
  date: string
  blocks: ScheduledBlock[]
  unconfirmed: ScheduledBlock[]
  due_today: QuestTask[]
  up_next: QuestTask[]
}
/** Why a task is in Needs a new time: its last session was never confirmed (`unconfirmed`),
 * didn't happen (`missed`), or it has no session and its due date has passed (`overdue`). */
export type RescheduleReason = 'unconfirmed' | 'missed' | 'overdue'
export type RescheduleItem = {
  task: QuestTask
  reason: RescheduleReason
  block: TimeBlock | null
}
/** One local day's sessions in minutes: all that hold time, and the ones done. */
export type PlanDay = { date: string; planned_minutes: number; done_minutes: number }
/**
 * A week of sessions; the next actions that have no upcoming session (`not_scheduled`); every
 * open organized task with no upcoming session (`unscheduled`); and past work that needs a new
 * time (`to_reschedule`); and every session waiting for an answer (`unconfirmed`). Those four lists
 * ignore the week shown. `due` holds the open tasks due in the week, `days` the time per day.
 */
export type Plan = {
  start: string
  end: string
  blocks: ScheduledBlock[]
  not_scheduled: QuestTask[]
  unscheduled: QuestTask[]
  to_reschedule: RescheduleItem[]
  unconfirmed: ScheduledBlock[]
  due: QuestTask[]
  days: PlanDay[]
}
export type PromoteResult = { kind: PromoteKind; id: number; title: string }

type ContainerFields = {
  title?: string
  description?: string | null
  position?: number
}
type Archivable = { archived?: boolean }

export type AmbitionCreate = ContainerFields & {
  title: string
  target_on?: string | null
  weight?: number | null
}
export type AmbitionUpdate = Omit<AmbitionCreate, 'title'> & { title?: string } & Archivable
export type GoalCreate = ContainerFields & {
  title: string
  success_description?: string | null
  due_on?: string | null
  ambition_id?: number | null
  weight?: number | null
}
export type GoalUpdate = Omit<GoalCreate, 'title'> & { title?: string } & Archivable
export type MilestoneCreate = ContainerFields & {
  title: string
  goal_id: number
  due_on?: string | null
  weight?: number | null
}
export type MilestoneUpdate = Partial<MilestoneCreate> & Archivable
export type SideQuestCreate = ContainerFields & { title: string; due_on?: string | null }
export type SideQuestUpdate = Partial<SideQuestCreate> & Archivable
export type ChapterCreate = ContainerFields & {
  title: string
  milestone_id?: number | null
  side_quest_id?: number | null
  weight?: number | null
}
export type ChapterUpdate = Partial<ChapterCreate> & Archivable

export type TaskCreate = {
  title: string
  description?: string | null
  parent_kind?: ParentKind | null
  parent_id?: number | null
  standalone?: boolean
  priority?: TaskPriority
  estimate_minutes?: number | null
  due_on?: string | null
  weight?: number | null
  position?: number
}
export type TaskUpdate = {
  title?: string
  description?: string | null
  status?: TaskStatus
  priority?: TaskPriority
  estimate_minutes?: number | null
  due_on?: string | null
  weight?: number | null
  position?: number
  archived?: boolean
}
export type TaskOrganize =
  | { parent_kind: ParentKind; parent_id: number; standalone?: false }
  | { standalone: true }
export type TaskPromote = {
  kind: PromoteKind
  parent_kind?: ParentKind | null
  parent_id?: number | null
}
export type TaskFilters = {
  parent_kind?: ParentKind
  parent_id?: number
  status?: TaskStatus
  inbox?: boolean
  standalone?: boolean
  due_on?: string
  include_archived?: boolean
}

function send<T>(path: string, method: string, body?: unknown): Promise<T> {
  return request(path, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

function archivedQuery(includeArchived?: boolean): string {
  return queryString({ include_archived: includeArchived || undefined })
}

export function listAmbitions(includeArchived?: boolean): Promise<Ambition[]> {
  return request(`/ambitions${archivedQuery(includeArchived)}`)
}
export function createAmbition(body: AmbitionCreate): Promise<Ambition> {
  return send('/ambitions', 'POST', body)
}
export function updateAmbition(id: number, body: AmbitionUpdate): Promise<Ambition> {
  return send(`/ambitions/${id}`, 'PATCH', body)
}
export function completeAmbition(id: number, override = false): Promise<Ambition> {
  return send(`/ambitions/${id}/complete`, 'POST', { override })
}
export function reopenAmbition(id: number): Promise<Ambition> {
  return send(`/ambitions/${id}/reopen`, 'POST')
}
export function createQuestGoal(body: GoalCreate): Promise<QuestGoal> {
  return send('/goals', 'POST', body)
}
export function updateQuestGoal(id: number, body: GoalUpdate): Promise<QuestGoal> {
  return send(`/goals/${id}`, 'PATCH', body)
}
export function completeQuestGoal(id: number, override = false): Promise<QuestGoal> {
  return send(`/goals/${id}/complete`, 'POST', { override })
}
export function reopenQuestGoal(id: number): Promise<QuestGoal> {
  return send(`/goals/${id}/reopen`, 'POST')
}

export function createMilestone(body: MilestoneCreate): Promise<QuestMilestone> {
  return send('/milestones', 'POST', body)
}
export function updateMilestone(id: number, body: MilestoneUpdate): Promise<QuestMilestone> {
  return send(`/milestones/${id}`, 'PATCH', body)
}
/**
 * Percentage weights for every task in a milestone or side quest (chapters included), by task
 * id, adding up to 100; `null` clears them all (an even split).
 */
export function setTaskWeights(
  parent: { kind: 'milestone' | 'side_quest'; id: number },
  weights: Record<number, number> | null,
): Promise<{ tasks: QuestTask[] }> {
  const base = parent.kind === 'milestone' ? 'milestones' : 'side-quests'
  return send(`/${base}/${parent.id}/task-weights`, 'PUT', { weights })
}
export function completeMilestone(id: number, override = false): Promise<QuestMilestone> {
  return send(`/milestones/${id}/complete`, 'POST', { override })
}
export function reopenMilestone(id: number): Promise<QuestMilestone> {
  return send(`/milestones/${id}/reopen`, 'POST')
}
export function createSideQuest(body: SideQuestCreate): Promise<SideQuest> {
  return send('/side-quests', 'POST', body)
}
export function updateSideQuest(id: number, body: SideQuestUpdate): Promise<SideQuest> {
  return send(`/side-quests/${id}`, 'PATCH', body)
}
export function completeSideQuest(id: number, override = false): Promise<SideQuest> {
  return send(`/side-quests/${id}/complete`, 'POST', { override })
}
export function reopenSideQuest(id: number): Promise<SideQuest> {
  return send(`/side-quests/${id}/reopen`, 'POST')
}

export function createChapter(body: ChapterCreate): Promise<Chapter> {
  return send('/chapters', 'POST', body)
}
export function updateChapter(id: number, body: ChapterUpdate): Promise<Chapter> {
  return send(`/chapters/${id}`, 'PATCH', body)
}

export function listQuestTasks(filters?: TaskFilters): Promise<QuestTask[]> {
  return request(`/tasks${queryString({ ...filters })}`)
}
export function createQuestTask(body: TaskCreate): Promise<QuestTaskDetail> {
  return send('/tasks', 'POST', body)
}
/** Adds a title to the Inbox, now or when the computer answers. */
export async function addToInbox(title: string): Promise<void> {
  await sendLater<unknown>(
    { path: '/tasks', method: 'POST', body: JSON.stringify({ title }), label: `Task: ${title}` },
    null,
  )
}
export function getQuestTask(id: number): Promise<QuestTaskDetail> {
  return request(`/tasks/${id}`)
}
export function updateQuestTask(id: number, body: TaskUpdate): Promise<QuestTaskDetail> {
  return send(`/tasks/${id}`, 'PATCH', body)
}
export function organizeTask(id: number, body: TaskOrganize): Promise<QuestTaskDetail> {
  return send(`/tasks/${id}/organize`, 'POST', body)
}
export function promoteTask(id: number, body: TaskPromote): Promise<PromoteResult> {
  return send(`/tasks/${id}/promote`, 'POST', body)
}
export function createTimeBlock(body: {
  task_id: number
  start_at: string
  end_at: string
}): Promise<TimeBlock> {
  return send('/time-blocks', 'POST', body)
}
export function updateTimeBlock(
  id: number,
  body: { start_at?: string; end_at?: string },
): Promise<TimeBlock> {
  return send(`/time-blocks/${id}`, 'PATCH', body)
}
export function deleteTimeBlock(id: number): Promise<void> {
  return send(`/time-blocks/${id}`, 'DELETE')
}
export function completeTimeBlock(id: number): Promise<TimeBlock> {
  return send(`/time-blocks/${id}/complete`, 'POST')
}
export function cancelTimeBlock(id: number): Promise<TimeBlock> {
  return send(`/time-blocks/${id}/cancel`, 'POST')
}

/** Didn't happen: only for a session that has started. Unlike cancel, it counts as not kept. */
export function missTimeBlock(id: number): Promise<TimeBlock> {
  return send(`/time-blocks/${id}/miss`, 'POST')
}

/** Back to planned: undoes an answer, or brings a cancelled session back. */
export function reopenTimeBlock(id: number): Promise<TimeBlock> {
  return send(`/time-blocks/${id}/reopen`, 'POST')
}

/** Plan a past session again: the old one becomes didn't happen and the new one is returned. */
export function rescheduleTimeBlock(
  id: number,
  body: { start_at: string; end_at: string },
): Promise<TimeBlock> {
  return send(`/time-blocks/${id}/reschedule`, 'POST', body)
}

export function listTimeBlocks(start: string, end: string): Promise<TimeBlock[]> {
  return request(`/time-blocks${queryString({ start, end })}`)
}

export function getMainQuests(includeArchived?: boolean): Promise<MainQuests> {
  return request(`/views/main-quests${archivedQuery(includeArchived)}`)
}
export function getPinnedGoals(asOf: string): Promise<PinnedGoals> {
  return request(`/views/pinned-goals?as_of=${asOf}`)
}
/** Pin these goals to Home, first one on top; every other is unpinned. */
export function pinGoals(goalIds: number[]): Promise<void> {
  return request('/goals/pinned', { method: 'PUT', body: JSON.stringify({ goal_ids: goalIds }) })
}
export function getQuestMap(): Promise<QuestMap> {
  return request('/views/quest-map')
}
export function getGoalTree(id: number, includeArchived?: boolean): Promise<GoalTree> {
  return request(`/views/goals/${id}${archivedQuery(includeArchived)}`)
}
export function getSideQuestsView(includeArchived?: boolean): Promise<SideQuests> {
  return request(`/views/side-quests${archivedQuery(includeArchived)}`)
}
export function getSideQuestTree(id: number, includeArchived?: boolean): Promise<SideQuestTree> {
  return request(`/views/side-quests/${id}${archivedQuery(includeArchived)}`)
}
export function getInbox(): Promise<Inbox> {
  return request('/views/inbox')
}
export function getTodayQuests(asOf?: string): Promise<TodayQuests> {
  return request(`/views/today${queryString({ as_of: asOf })}`)
}
export function getPlan(start: string, end: string): Promise<Plan> {
  return request(`/views/plan${queryString({ start, end })}`)
}

// --- Google Calendar -----------------------------------------------------------------------

export type CalendarSource = {
  id: number
  name: string
  /** Google's colour for the calendar, `#rrggbb`. */
  color: string
  primary: boolean
  visible: boolean
  position: number
}
/** Sending sessions to Google. `pending` counts changes Google was not told yet; `allowed` is
 * whether Google has given permission for the Atlas calendar. */
export type CalendarSending = {
  enabled: boolean
  allowed: boolean
  pending: number
  sent_at: string | null
  error: string | null
  needs_sign_in: boolean
}
/** `configured`: the server has an OAuth client. `account`: the connected Google account. */
export type Calendars = {
  configured: boolean
  account: string | null
  redirect_uri: string
  calendars: CalendarSource[]
  sessions: CalendarSending
}
export type CalendarEvent = {
  calendar_id: number
  uid: string
  title: string
  start_at: string
  end_at: string
  all_day: boolean
  location: string | null
}
export type CalendarEvents = {
  start: string
  end: string
  events: CalendarEvent[]
  errors: { calendar_id: number | null; message: string }[]
}

export function getCalendars(): Promise<Calendars> {
  return request('/calendars')
}
export function setCalendarVisible(id: number, visible: boolean): Promise<CalendarSource> {
  return send(`/calendars/${id}`, 'PATCH', { visible })
}
export function syncCalendars(): Promise<Calendars> {
  return send('/calendars/sync', 'POST')
}
export function getCalendarEvents(
  start: string,
  end: string,
  refresh?: boolean,
): Promise<CalendarEvents> {
  return request(`/calendars/events${queryString({ start, end, refresh: refresh || undefined })}`)
}
/** The Google consent page to send the browser to; Google comes back to `returnTo`.
 * `sendSessions` also asks to keep an Atlas calendar, and turns sending on once allowed. */
export function connectGoogle(returnTo: string, sendSessions: boolean): Promise<{ url: string }> {
  return send('/calendars/google/connect', 'POST', {
    return_to: returnTo,
    send_sessions: sendSessions,
  })
}
export function setSendingSessions(enabled: boolean): Promise<Calendars> {
  return send('/calendars/google/sessions', 'PUT', { enabled })
}
export function disconnectGoogle(): Promise<void> {
  return send('/calendars/google', 'DELETE')
}

/** This week so far (local Monday to the end of `as_of`), for Home. Every number is computed
 * by the API from its section's own rules. */
export type WeekSoFar = {
  as_of: string
  week_start: string
  sessions_kept: number
  sessions_total: number
  habits_kept: number
  habits_judged: number
  habits_kept_share: number | null
  sleep_average_minutes: number | null
  sleep_nights: number
  screen_score: number | null
}

export function getWeekSoFar(asOf?: string): Promise<WeekSoFar> {
  return request(`/views/week-so-far${queryString({ as_of: asOf })}`)
}

/** One Monday-to-`as_of` window of This week; minutes for sleep and screen time. */
export type WeekNumbers = {
  as_of: string
  week_start: string
  sessions_kept: number
  sessions_total: number
  tasks_completed: number
  milestones_completed: number
  habits_kept: number
  habits_judged: number
  habits_kept_share: number | null
  sleep_average_minutes: number | null
  /** Minutes from local midnight; negative is the evening before. */
  sleep_average_bedtime: number | null
  sleep_average_wake: number | null
  sleep_nights: number
  sleep_missing_nights: number
  screen_total: number | null
  screen_daily_average: number | null
  screen_score: number | null
  screen_good: number | null
  screen_neutral: number | null
  screen_bad: number | null
  titles_finished: number
}

/** An active habit on This week with its part of Habits kept (Done, capped, over the target). */
type WeekHabit = {
  slug: string
  name: string
  done: number
  target: number
}

/** One day of the week, for the cards' seven bars. */
export type WeekDay = {
  day: string
  sessions_kept: number
  sessions_total: number
  habits_done: number
  habits_total: number
  sleep_minutes: number | null
  screen_good: number
  screen_neutral: number
  screen_bad: number
  titles_finished: number
}

export type ThisWeek = {
  as_of: string
  week_start: string
  week_end: string
  complete: boolean
  current: WeekNumbers
  previous: WeekNumbers
  habits: WeekHabit[]
  /** Monday to the As of day; the page draws the days still to come as empty places. */
  days: WeekDay[]
}

export function getThisWeek(asOf?: string): Promise<ThisWeek> {
  return request(`/views/this-week${queryString({ as_of: asOf })}`)
}

// --- Calendar (docs/domain/calendar-view.md) -------------------------------------------------------

/** One day in numbers; a day after today holds only its planned sessions. */
export type DayFigures = WeekDay & {
  sessions_planned: number
  session_minutes: number
  tasks_completed: number
}

/** One day in full: its figures and the names behind them. */
export type DayDetail = {
  figures: DayFigures
  bed_offset: number | null
  wake_offset: number | null
  habits: { slug: string; name: string; status: HabitDayStatus }[]
  sessions: { block: TimeBlock; title: string }[]
  tasks_completed: string[]
  tasks_due: string[]
  milestones_completed: string[]
  titles_finished: { slug: string; name: string }[]
}

/** Every day from `start` to `end`, at most a leap year. */
export function getDays(start: string, end: string): Promise<DayFigures[]> {
  return request(`/views/days${queryString({ start, end })}`)
}

export function getDay(day: string): Promise<DayDetail> {
  return request(`/views/days/${day}`)
}

// --- Challenges (docs/domain/challenges.md) --------------------------------------------------

export type ChallengeDifficulty = 'easy' | 'normal' | 'hard' | 'epic'
export type ChallengeTier = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond'
type ChallengeState = 'upcoming' | 'running' | 'waiting' | 'finished' | 'abandoned'
type ChallengeTotalKind = 'session_minutes' | 'metric_sum'

/** A tier's threshold in percent of completion. */
export type TierStep = { tier: ChallengeTier; threshold: number }

type ChallengeHabit = {
  slug: string
  name: string
  archived: boolean
  made_for_challenge: boolean
  done: number
  target: number
  expected: number
  completion: number | null
}

export type ChallengeTotal = {
  id: number
  kind: ChallengeTotalKind
  label: string
  value: number
  target: number
  expected: number
  completion: number | null
  /** `min` for session time, else the metric's unit. */
  unit: string | null
  metric: string | null
  item: ItemRef | null
}

/** One challenge, with everything computed for the As of day. */
export type Challenge = {
  id: number
  template: string | null
  /** Who set it: the catalog's author, or null for your own. */
  author: string | null
  title: string
  description: string | null
  badge: string
  difficulty: ChallengeDifficulty
  tiers: TierStep[]
  reward: string | null
  starts_on: string
  ends_on: string
  days: number
  day: number
  days_left: number
  state: ChallengeState
  completion: number | null
  expected: number | null
  pace: HabitPace | null
  /** Finished: the tier earned. Running: the highest tier reached so far. */
  tier: ChallengeTier | null
  next_tier: TierStep | null
  habits: ChallengeHabit[]
  totals: ChallengeTotal[]
  /** Started: only title, description, and reward can change. */
  locked: boolean
  abandoned_at: string | null
  created_at: string
}

export type ChallengesView = { as_of: string; challenges: Challenge[] }

export type CatalogHabit = {
  key: string
  name: string
  frequency: HabitFrequency
  check: HabitCheck
  times: number | null
  weekdays: number[] | null
  source: HabitSource | null
  threshold: HabitThreshold | null
  value: number | null
  time_of_day: TimeOfDay
}

type CatalogTotal = {
  key: string
  kind: ChallengeTotalKind
  label: string
  target: number
  metric: string | null
  unit: string | null
}

export type CatalogEntry = {
  key: string
  title: string
  description: string
  author: string
  badge: string
  difficulty: ChallengeDifficulty
  days: number
  tiers: TierStep[]
  habits: CatalogHabit[]
  totals: CatalogTotal[]
  /** Your upcoming or running challenge from this entry. */
  joined: number | null
}

export function getChallengeCatalog(asOf?: string): Promise<CatalogEntry[]> {
  return request(`/challenge-catalog${queryString({ as_of: asOf })}`)
}

export function getChallenges(asOf?: string): Promise<ChallengesView> {
  return request(`/views/challenges${queryString({ as_of: asOf })}`)
}

// --- Prism ------------------------------------------------------------------------------------

/** How much an area matters, 0 (paused) to 5 (main), and its share of them all (0 to 1). */
export type AreaFocus = { area: string; name: string; focus: number; share: number; main: boolean }

export type SeasonPreset = {
  key: string
  name: string
  description: string
  days: number
  focus: AreaFocus[]
}

export type Season = {
  id: number
  preset: string | null
  name: string
  description: string | null
  starts_on: string
  /** Its last day: earlier than planned when another season follows sooner. */
  ends_on: string
  /** How long it was planned to last. */
  days: number
  state: 'upcoming' | 'running' | 'over'
  /** Which day of it this is, 0 before it starts. */
  day: number
  days_left: number
  focus: AreaFocus[]
}

export type AreaScore = {
  slug: string
  name: string
  /** Between whole steps while a new season's focus arrives. */
  focus: number
  /** Its share of the index, 0 to 1. */
  share: number
  /** Around 0 to 100, above with extra effort; null without enough data. */
  score: number | null
  base: number | null
  /** The points of `score` that come from extra effort. */
  extra: number | null
  /** Against 30 days before. */
  change: number | null
}

export type PrismDay = {
  day: string
  index: number | null
  areas: Record<string, number | null>
}

export type EnergyPartKind =
  | 'heart_rate_variability'
  | 'last_night'
  | 'resting_heart_rate'
  | 'week_sleep'
  | 'bedtime'
  | 'recent_effort'

export type EnergyPart = {
  kind: EnergyPartKind
  score: number
  share: number
  value: number
  /** What it is compared with: your usual, or what a full night takes. */
  usual: number
}

export type Energy = {
  as_of: string
  /** 0 to 100; null without last night's sleep. */
  level: number | null
  parts: EnergyPart[]
  missing: EnergyPartKind[]
}

export type EnergyView = Energy & { trend: { day: string; level: number | null }[] }

export type PrismView = {
  as_of: string
  season: Season | null
  index: number | null
  change: number | null
  areas: AreaScore[]
  /** Slug of the area with the lowest score. */
  lowest: string | null
  trend: PrismDay[]
  energy: Energy
  /** Habits, goals, and readings that count toward no area yet. */
  unlinked: number
}

export type AreaReading = 'asleep_minutes' | 'bad_app_minutes' | 'steps' | 'workout_minutes'

export type AreaThing = {
  habit: string | null
  goal: number | null
  reading: AreaReading | null
  /** The habit's or goal's; a reading is worded here (`lib/prism.ts`). */
  name: string | null
}

export type LinkChange = {
  importance?: number
  sub_area?: number | null
  target?: number | null
  every_days?: number | null
}

export type AreaLink = AreaThing & {
  id: number
  area: string
  sub_area: number | null
  importance: number
  target: number | null
  every_days: number | null
  usual: { target: number; every_days: number } | null
}

export type AreaLinkScore = AreaLink & {
  /** Its share of the area, 0 to 1. */
  share: number
  score: number | null
  /** Finished, or stopped: it still counts, less every day. */
  fading: boolean
}

export type AreaView = {
  as_of: string
  area: AreaScore
  archived: boolean
  links: AreaLinkScore[]
  sub_areas: { id: number; name: string; score: number | null }[]
  trend: { day: string; score: number | null }[]
}

/** An area as you set it up. An archived one keeps its past and leaves the figure. */
export type Area = {
  slug: string
  name: string
  position: number
  archived_at: string | null
  sub_areas: { id: number; name: string }[]
}

/** Something that counts nowhere yet; `area` is null when its name gives no hint. */
/** Something that counts toward no area. `left_out`: you said it doesn't have to. */
export type AreaSuggestion = AreaThing & { area: string | null; left_out: boolean }

export type SeasonScores = {
  season: Season
  start: PrismDay
  end: PrismDay
  average: number | null
}

export type SeasonCreate = {
  preset?: string
  name?: string
  description?: string
  focus?: Record<string, number>
  starts_on?: string
  days?: number
}

export function getPrism(asOf: string, days?: number): Promise<PrismView> {
  return request(`/views/prism${queryString({ as_of: asOf, days })}`)
}

export function getArea(slug: string, asOf: string): Promise<AreaView> {
  return request(`/views/prism/areas/${encodeURIComponent(slug)}${queryString({ as_of: asOf })}`)
}

export function getSeasonScores(asOf: string): Promise<SeasonScores[]> {
  return request(`/views/prism/seasons${queryString({ as_of: asOf })}`)
}

export function getEnergy(asOf: string, days?: number): Promise<EnergyView> {
  return request(`/views/energy${queryString({ as_of: asOf, days })}`)
}

export function listSeasonPresets(): Promise<SeasonPreset[]> {
  return request('/season-presets')
}

export function listSeasons(asOf: string): Promise<Season[]> {
  return request(`/seasons${queryString({ as_of: asOf })}`)
}

export function createSeason(body: SeasonCreate): Promise<Season> {
  return send('/seasons', 'POST', body)
}

export function changeSeason(
  id: number,
  change: Pick<SeasonCreate, 'name' | 'focus' | 'starts_on' | 'days'>,
): Promise<Season> {
  return send(`/seasons/${id}`, 'PATCH', change)
}

export function deleteSeason(id: number): Promise<void> {
  return send(`/seasons/${id}`, 'DELETE')
}

export function listAreaSuggestions(): Promise<AreaSuggestion[]> {
  return request('/area-links/suggestions')
}

/** Counts a thing toward `area`, with the usual importance. */
export function countIn(area: string, thing: Omit<AreaThing, 'name'>): Promise<AreaLink> {
  const { habit, goal, reading } = thing
  return send('/area-links', 'POST', { area, habit, goal, reading })
}

/** It counts nowhere, and Atlas stops asking about it. */
export function leaveOut({ habit, goal, reading }: Omit<AreaThing, 'name'>): Promise<void> {
  return send('/area-links/left-out', 'POST', { habit, goal, reading })
}

export function changeLink(link: number, change: LinkChange): Promise<AreaLink> {
  return send(`/area-links/${link}`, 'PATCH', change)
}

export function removeLink(link: number): Promise<void> {
  return send(`/area-links/${link}`, 'DELETE')
}

export function listAreas(): Promise<Area[]> {
  return request('/areas')
}

export function addArea(name: string): Promise<Area> {
  return send('/areas', 'POST', { name })
}

export function changeArea(
  slug: string,
  change: { name?: string; position?: number; archived?: boolean },
): Promise<Area> {
  return send(`/areas/${encodeURIComponent(slug)}`, 'PATCH', change)
}

export function addSubArea(area: string, name: string): Promise<Area> {
  return send(`/areas/${encodeURIComponent(area)}/sub-areas`, 'POST', { name })
}

export function renameSubArea(id: number, name: string): Promise<Area> {
  return send(`/sub-areas/${id}`, 'PATCH', { name })
}

export function deleteSubArea(id: number): Promise<void> {
  return send(`/sub-areas/${id}`, 'DELETE')
}

/** Everything Home shows, in one answer: each field is what the route it is named after gives. */
export type HomeAnswer = {
  today: TodayQuests
  sleep: SleepView
  screen: ScreenDashboard
  screen_days: ScreenDashboard['daily']
  habits_day: HabitsDay
  habits_week: HabitsSpanView
  freezes: HabitFreeze[]
  habits: Habit[]
  week: WeekSoFar
  challenges: ChallengesView
  quests: PinnedGoals
  /** Both with seven days of their trend. */
  prism: PrismView
  energy: EnergyView
}

/** The read `index.html` starts for Home before the app's code has arrived. */
type EarlyHome = { path: string; answer: Promise<Response> }

const homePath = (asOf: string) => `/views/home${queryString({ as_of: asOf })}`

let early: { path: string; home: Promise<HomeAnswer | null> } | null = null

/** That read's answer when it is for `asOf`: null when there is none or it failed. */
export function earlyHome(asOf: string): Promise<HomeAnswer | null> {
  const holder = globalThis as { atlasEarlyHome?: EarlyHome }
  const started = holder.atlasEarlyHome
  if (started !== undefined) {
    holder.atlasEarlyHome = undefined
    early = {
      path: started.path,
      home: started.answer
        .then((response) => (response.ok ? response : null))
        .catch(() => null)
        .then(async (response) => {
          if (response === null) return null
          const text = await response.text()
          void save(started.path, text)
          return asYouLeftIt(started.path, JSON.parse(text) as HomeAnswer)
        })
        .catch(() => null),
    }
  }
  return early?.path === homePath(asOf) ? early.home : Promise.resolve(null)
}

/** Home's answer. The early read is used once: later calls ask the server again. */
export async function getHome(asOf: string): Promise<HomeAnswer> {
  const started = earlyHome(asOf)
  early = null
  // A sleeping computer says nothing at all; the read below knows how to give up on it.
  const late = new Promise<'late'>((resolve) => setTimeout(() => resolve('late'), LATE_MS))
  let home = await Promise.race([started, late])
  if (home === 'late') home = !canSave() || (await reachable()) ? await started : null
  return home ?? request(homePath(asOf))
}

/** Join a catalog challenge. `use_habits` maps a catalog habit to one of yours, so it counts
 * instead of a new habit; `session_items` narrows a session total to one quest item. */
export function joinChallenge(
  key: string,
  body: {
    starts_on?: string
    reward?: string | null
    use_habits?: Record<string, string>
    session_items?: Record<string, { kind: QuestKind; id: number }>
  },
): Promise<Challenge> {
  return request(`/challenge-catalog/${encodeURIComponent(key)}/join`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export type ChallengeTotalInput = {
  kind: ChallengeTotalKind
  label: string
  target: number
  metric?: string | null
  item?: { kind: QuestKind; id: number } | null
}

export function createChallenge(body: {
  title: string
  description?: string | null
  reward?: string | null
  badge: string
  difficulty: ChallengeDifficulty
  tiers: number[]
  starts_on: string
  ends_on: string
  habits?: string[]
  new_habits?: { name: string; time_of_day?: TimeOfDay; rule: HabitRuleInput }[]
  totals?: ChallengeTotalInput[]
}): Promise<Challenge> {
  return request('/challenges', { method: 'POST', body: JSON.stringify(body) })
}

export function updateChallenge(
  id: number,
  body: Partial<{
    title: string
    description: string | null
    reward: string | null
    badge: string
    difficulty: ChallengeDifficulty
    tiers: number[]
    starts_on: string
    ends_on: string
  }>,
): Promise<Challenge> {
  return request(`/challenges/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
}

export function abandonChallenge(id: number): Promise<Challenge> {
  return request(`/challenges/${id}/abandon`, { method: 'POST' })
}

export function deleteChallenge(id: number): Promise<void> {
  return request(`/challenges/${id}`, { method: 'DELETE' })
}

// --- Capture -----------------------------------------------------------------------------------

type CaptureStatus = 'recorded' | 'transcribing' | 'parsing' | 'ready' | 'failed'
export type CaptureItemKind =
  | 'task'
  | 'note'
  | 'habit_tick'
  | 'metric_value'
  | 'goal'
  | 'side_quest'
  | 'ambition'
  | 'complete_task'
export type CaptureItemState = 'proposed' | 'auto_filed' | 'approved' | 'discarded'
export type PlaceKind =
  | 'ambition'
  | 'goal'
  | 'milestone'
  | 'chapter'
  | 'side_quest'
  | 'task'
  | 'habit'

export type CapturePlace = {
  kind: PlaceKind
  key: string
  label: string
  score: number | null
}

export type CaptureItem = {
  id: number
  capture_id: number
  position: number
  kind: CaptureItemKind
  state: CaptureItemState
  title: string
  body: string | null
  span: string | null
  when_words: string | null
  due_on: string | null
  start_time: string | null
  end_time: string | null
  priority: TaskPriority | null
  target: string | null
  target_label: string | null
  value: number | null
  place: CapturePlace | null
  candidates: CapturePlace[]
  corrections: string[]
  result_kind: string | null
  result_id: number | null
  decided_at: string | null
}

export type Capture = {
  id: number
  source: 'text' | 'voice'
  status: CaptureStatus
  transcript_raw: string
  transcript_clean: string | null
  parser: string | null
  error: string | null
  occurred_on: string
  created_at: string
  needs_review: boolean
  /** A voice capture still holding its recording (not yet turned into text). */
  has_audio: boolean
  audio_seconds: number | null
  language: string | null
  items: CaptureItem[]
}

export type CaptureItemUpdate = Partial<{
  kind: CaptureItemKind
  title: string
  body: string | null
  due_on: string | null
  start_time: string | null
  end_time: string | null
  priority: TaskPriority | null
  target: string | null
  value: number | null
  place_kind: PlaceKind | null
  place_key: string | null
}>

export function listCaptures(includeDone = false): Promise<Capture[]> {
  return request(`/captures${queryString({ include_done: includeDone || undefined })}`)
}
/** Null when it is kept on this device for now: Atlas splits it once the computer has it. */
export function createCapture(text: string): Promise<Capture | null> {
  return sendLater<Capture | null>(
    { path: '/captures', method: 'POST', body: JSON.stringify({ text }), label: `Note: ${text}` },
    null,
  )
}
/** Send a recording (16 kHz mono WAV); it is turned into text and split in the background. */
export function createVoiceCapture(audio: Blob, seconds: number): Promise<Capture> {
  const body = new FormData()
  body.append('file', audio, 'capture.wav')
  body.append('seconds', seconds.toFixed(1))
  return request('/captures/voice', { method: 'POST', body })
}
/** Said when you start speaking: the local models load while you talk. Nothing waits for it. */
export function warmCapture(): Promise<void> {
  return request('/captures/warm', { method: 'POST' })
}
/** Turn every recording kept while the speech server was down into text. */
export function convertWaitingRecordings(): Promise<{ converting: number }> {
  return send('/captures/convert-waiting', 'POST')
}
export function captureAudioUrl(id: number): string {
  return `/captures/${id}/audio`
}
export function getCapture(id: number): Promise<Capture> {
  return request(`/captures/${id}`)
}
export function retryCapture(id: number, text?: string): Promise<Capture> {
  return send(`/captures/${id}/retry`, 'POST', { text: text ?? null })
}
export function approveCapture(id: number): Promise<Capture> {
  return send(`/captures/${id}/approve-all`, 'POST')
}
export function discardCapture(id: number): Promise<Capture> {
  return send(`/captures/${id}/discard`, 'POST')
}
export function updateCaptureItem(id: number, body: CaptureItemUpdate): Promise<Capture> {
  return send(`/capture-items/${id}`, 'PATCH', body)
}
export function approveCaptureItem(id: number): Promise<Capture> {
  return send(`/capture-items/${id}/approve`, 'POST')
}
export function discardCaptureItem(id: number): Promise<Capture> {
  return send(`/capture-items/${id}/discard`, 'POST')
}
export function undoCaptureItem(id: number): Promise<Capture> {
  return send(`/capture-items/${id}/undo`, 'POST')
}

// --- Notes -------------------------------------------------------------------------------------

type NoteLink = { kind: PlaceKind; id: number; key: string; label: string }

export type Note = {
  id: number
  text: string
  occurred_on: string
  link: NoteLink | null
  capture_item_id: number | null
  created_at: string
  updated_at: string
}

export function listNotes(filters?: {
  linked?: boolean
  link_kind?: PlaceKind
  link_id?: number
}): Promise<Note[]> {
  return request(`/notes${queryString(filters ?? {})}`)
}
export function updateNote(
  id: number,
  body: Partial<{ text: string; link_kind: PlaceKind | null; link_id: number | null }>,
): Promise<Note> {
  return send(`/notes/${id}`, 'PATCH', body)
}
export function deleteNote(id: number): Promise<void> {
  return send(`/notes/${id}`, 'DELETE')
}

/** A daily figure Atlas keeps from Apple Health (docs/domain/phone.md). */
export type HealthKind =
  | 'steps'
  | 'resting_heart_rate'
  | 'heart_rate_variability'
  | 'weight'
  | 'active_minutes'
  | 'breathing_rate'
  | 'blood_oxygen'
  | 'skin_temperature'

/** Where most of the 30 days before fall. */
export type UsualRange = { low: number; high: number }

export type HealthFigure = {
  kind: HealthKind
  /** One per day of the range, oldest first; null where nothing was recorded. */
  values: (number | null)[]
  /** Over the finished days of the range. */
  average: number | null
  /** Null until there are seven days to go by. */
  usual: UsualRange | null
  /** Weight only: the last reading against the oldest of the 30 days before. */
  change: { by: number; days: number } | null
}

export type HealthView = {
  as_of: string
  days: string[]
  /** One per day, like the values. */
  nights: (SleepNight | null)[]
  average_asleep: number | null
  usual_asleep: UsualRange | null
  /** Only the kinds that ever arrived. */
  figures: HealthFigure[]
}

export function getHealthView(asOf: string, days: number): Promise<HealthView> {
  return request(`/health/view${queryString({ as_of: asOf, days })}`)
}

export type PhoneKey = {
  id: number
  name: string
  created_at: string
  last_used_at: string | null
}

/** What a delivery or a Health file brought, counting only what is new or changed. */
export type PhoneCounts = Partial<Record<'nights' | 'figures' | 'workouts' | 'screen_days', number>>

export type PhoneStatus = {
  keys: PhoneKey[]
  last_delivery: {
    received_at: string
    sender: string
    counts: PhoneCounts
    problems: string[]
  } | null
  nights: number
  screen_days: number
  workouts: number
  figures: {
    kind: HealthKind
    unit: string
    days: number
    latest_day: string
    latest_value: number
  }[]
  /** Nights and app sessions from anywhere else, such as the sample data. */
  other_nights: number
  other_screen_sessions: number
}

export type HealthHistory = {
  saved: boolean
  counts: PhoneCounts
  first_day: string | null
  last_day: string | null
  skipped: number
}

export function getPhone(): Promise<PhoneStatus> {
  return request('/phone')
}

/** `key` is the secret itself, given only in this answer. */
export function createPhoneKey(name: string): Promise<{ id: number; name: string; key: string }> {
  return request('/phone/keys', { method: 'POST', body: JSON.stringify({ name }) })
}

export function deletePhoneKey(id: number): Promise<void> {
  return request(`/phone/keys/${id}`, { method: 'DELETE' })
}

/** Reads the Health app's export file. Without `save` it only says what would be added. */
export function sendHealthHistory(file: File, save: boolean): Promise<HealthHistory> {
  return request(`/phone/history${queryString({ save })}`, {
    method: 'POST',
    body: file,
    headers: { 'content-type': 'application/zip' },
  })
}

export function deleteOtherData(): Promise<void> {
  return request('/phone/other-data', { method: 'DELETE' })
}

/** Something Claude changed, in words (docs/domain/claude.md). */
export type ClaudeChange = { id: number; made_at: string; words: string }

export function getClaudeChanges(): Promise<ClaudeChange[]> {
  return request('/claude/changes')
}
