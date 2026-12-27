import { Plus, X } from 'lucide-react'
import { type FormEvent, useEffect, useId, useState } from 'react'

import { loadQuestTargets } from '@/components/quests/OrganizePicker'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import {
  ApiError,
  type Challenge,
  type ChallengeDifficulty,
  type ChallengeTotalInput,
  createChallenge,
  type Habit,
  listHabits,
  listMetrics,
  type Metric,
  updateChallenge,
} from '@/lib/api'
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  lastDay,
  parseTiers,
  TIER_LABEL,
  TIER_ORDER,
  tierColor,
} from '@/lib/challenges'
import type { QuestTarget } from '@/lib/quests'
import { cn } from '@/lib/utils'

import { BADGE_ICONS, BADGE_NAMES } from './BadgeEmblem'

type NewHabitRow = {
  key: number
  name: string
  frequency: 'every_day' | 'times_a_week'
  times: string
}
type TotalRow = {
  key: number
  kind: 'session_minutes' | 'metric_sum'
  label: string
  target: string
  metric: string
  item: string
}

let nextRow = 0

/** A stable key for a row you add, so React keeps each row's inputs as rows come and go. */
function rowKey(): number {
  nextRow += 1
  return nextRow
}

const EMPTY_TOTAL: Omit<TotalRow, 'key'> = {
  kind: 'session_minutes',
  label: '',
  target: '',
  metric: '',
  item: '',
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label} {hint !== undefined && <span className="font-normal text-muted">({hint})</span>}
      </label>
      {children}
    </div>
  )
}

/**
 * Make your own challenge: a name, a badge, how hard it is, its days, and the tiers you set
 * (no defaults: Bronze first, up to Diamond). It counts habits you have, new habits made for it
 * (archived when it ends), and running totals: session time (every session, or one quest item's)
 * or a metric's sum.
 */
export function OwnChallengeDialog({
  open,
  today,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  today: string
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const id = useId()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [badge, setBadge] = useState('star')
  const [difficulty, setDifficulty] = useState<ChallengeDifficulty>('normal')
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(lastDay(today, 14))
  const [tiers, setTiers] = useState<string[]>([''])
  const [picked, setPicked] = useState<string[]>([])
  const [newHabits, setNewHabits] = useState<NewHabitRow[]>([])
  const [totals, setTotals] = useState<TotalRow[]>([])
  const [reward, setReward] = useState('')
  const [habits, setHabits] = useState<Habit[]>([])
  const [metrics, setMetrics] = useState<Metric[]>([])
  const [targets, setTargets] = useState<QuestTarget[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle('')
    setDescription('')
    setBadge('star')
    setDifficulty('normal')
    setStart(today)
    setEnd(lastDay(today, 14))
    setTiers([''])
    setPicked([])
    setNewHabits([])
    setTotals([])
    setReward('')
    setError(null)
    listHabits()
      .then((all) => setHabits(all.filter((habit) => habit.archived_at === null)))
      .catch(() => setHabits([]))
    listMetrics()
      .then((all) =>
        setMetrics(all.filter((metric) => !['rating', 'text'].includes(metric.value_type))),
      )
      .catch(() => setMetrics([]))
    loadQuestTargets()
      .then(setTargets)
      .catch(() => setTargets([]))
  }, [open, today])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (title.trim() === '') {
      setError('Give the challenge a name.')
      return
    }
    if (start === '' || end === '' || end < start) {
      setError('Pick a start, and an end on or after it.')
      return
    }
    const parsed = parseTiers(tiers)
    if ('error' in parsed) {
      setError(parsed.error)
      return
    }
    const fresh = newHabits.filter((row) => row.name.trim() !== '')
    const totalInputs: ChallengeTotalInput[] = []
    for (const row of totals) {
      const target = Number(row.target)
      if (row.label.trim() === '' || !(target > 0)) {
        setError('Each running total needs a name and a target above 0.')
        return
      }
      if (row.kind === 'metric_sum' && row.metric === '') {
        setError('Pick the metric a total adds up.')
        return
      }
      const item = targets.find((target) => `${target.kind}:${target.id}` === row.item)
      totalInputs.push({
        kind: row.kind,
        label: row.label.trim(),
        target: row.kind === 'session_minutes' ? target * 60 : target,
        metric: row.kind === 'metric_sum' ? row.metric : null,
        item:
          row.kind === 'session_minutes' && item !== undefined
            ? { kind: item.kind, id: item.id }
            : null,
      })
    }
    if (picked.length === 0 && fresh.length === 0 && totalInputs.length === 0) {
      setError('Add at least one habit or running total.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await createChallenge({
        title: title.trim(),
        description: description.trim() === '' ? null : description.trim(),
        reward: reward.trim() === '' ? null : reward.trim(),
        badge,
        difficulty,
        tiers: parsed.tiers,
        starts_on: start,
        ends_on: end,
        habits: picked,
        new_habits: fresh.map((row) => ({
          name: row.name.trim(),
          rule: {
            frequency: row.frequency,
            check: 'manual',
            weekdays: null,
            times: row.frequency === 'times_a_week' ? Math.max(1, Number(row.times) || 1) : null,
            source: null,
            source_ref: null,
            threshold: null,
            value: null,
          },
        })),
        totals: totalInputs,
      })
      onSaved()
      onOpenChange(false)
    } catch (caught: unknown) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t save. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Your own challenge</DialogTitle>
          <DialogDescription>
            You set its days and its tiers. Every day counts: freezes don’t apply.
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <Field id={`${id}-title`} label="Name">
            <Input
              id={`${id}-title`}
              className="h-11"
              placeholder="No sugar fortnight"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <Field id={`${id}-description`} label="Description" hint="optional">
            <Input
              id={`${id}-description`}
              className="h-11"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium text-ink">Badge</legend>
            <div className="flex flex-wrap gap-1.5">
              {BADGE_NAMES.map((name) => {
                const Icon = BADGE_ICONS[name]
                return (
                  <label
                    key={name}
                    className={cn(
                      'inline-flex size-10 cursor-pointer items-center justify-center rounded-full border has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent',
                      badge === name
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-line text-muted',
                    )}
                  >
                    <input
                      type="radio"
                      name={`${id}-badge`}
                      value={name}
                      checked={badge === name}
                      onChange={() => setBadge(name)}
                      className="sr-only"
                      aria-label={name}
                    />
                    <Icon className="size-5" aria-hidden />
                  </label>
                )
              })}
            </div>
          </fieldset>
          <div className="grid grid-cols-3 gap-3">
            <Field id={`${id}-difficulty`} label="Difficulty">
              <Select
                id={`${id}-difficulty`}
                className="h-11"
                value={difficulty}
                onChange={(event) => setDifficulty(event.target.value as ChallengeDifficulty)}
              >
                {DIFFICULTIES.map((value) => (
                  <option key={value} value={value}>
                    {DIFFICULTY_LABEL[value]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id={`${id}-start`} label="Starts">
              <Input
                id={`${id}-start`}
                type="date"
                className="h-11"
                value={start}
                onChange={(event) => {
                  setStart(event.target.value)
                  if (end < event.target.value) setEnd(event.target.value)
                }}
              />
            </Field>
            <Field id={`${id}-end`} label="Ends">
              <Input
                id={`${id}-end`}
                type="date"
                className="h-11"
                min={start}
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium text-ink">
              Tiers <span className="font-normal text-muted">(% of the challenge done)</span>
            </legend>
            {tiers.map((value, index) => {
              const tier = TIER_ORDER[index]
              return (
                <div key={tier} className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="size-2.5 rotate-45 rounded-[2px]"
                    style={{ background: tierColor(tier) }}
                  />
                  <label htmlFor={`${id}-tier-${tier}`} className="w-20 text-sm text-ink">
                    {TIER_LABEL[tier]}
                  </label>
                  <Input
                    id={`${id}-tier-${tier}`}
                    inputMode="numeric"
                    className="h-10 w-24"
                    placeholder={String(Math.min(100, 70 + index * 10))}
                    value={value}
                    onChange={(event) =>
                      setTiers((current) =>
                        current.map((item, at) => (at === index ? event.target.value : item)),
                      )
                    }
                  />
                  <span className="text-sm text-muted">%</span>
                  {index === tiers.length - 1 && index > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${TIER_LABEL[tier]}`}
                      onClick={() => setTiers((current) => current.slice(0, -1))}
                    >
                      <X className="size-4" aria-hidden />
                    </Button>
                  )}
                </div>
              )
            })}
            {tiers.length < TIER_ORDER.length && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => setTiers((current) => [...current, ''])}
              >
                <Plus className="size-4" aria-hidden />
                Add {TIER_LABEL[TIER_ORDER[tiers.length]]}
              </Button>
            )}
          </fieldset>
          {habits.length > 0 && (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1.5 text-sm font-medium text-ink">
                Your habits that count
              </legend>
              {habits.map((habit) => (
                <label
                  key={habit.slug}
                  className="flex min-h-9 items-center gap-2 text-sm text-ink"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--accent-strong)]"
                    checked={picked.includes(habit.slug)}
                    onChange={(event) =>
                      setPicked((current) =>
                        event.target.checked
                          ? [...current, habit.slug]
                          : current.filter((slug) => slug !== habit.slug),
                      )
                    }
                  />
                  {habit.name}
                </label>
              ))}
            </fieldset>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium text-ink">
              New habits <span className="font-normal text-muted">(archived when it ends)</span>
            </legend>
            {newHabits.map((row, index) => (
              <div key={row.key} className="flex items-center gap-2">
                <Input
                  aria-label="Habit name"
                  className="h-10 flex-1"
                  placeholder="Cold shower"
                  value={row.name}
                  onChange={(event) =>
                    setNewHabits((current) =>
                      current.map((item, at) =>
                        at === index ? { ...item, name: event.target.value } : item,
                      ),
                    )
                  }
                />
                <Select
                  aria-label="How often"
                  className="h-10 w-36"
                  value={row.frequency}
                  onChange={(event) =>
                    setNewHabits((current) =>
                      current.map((item, at) =>
                        at === index
                          ? { ...item, frequency: event.target.value as NewHabitRow['frequency'] }
                          : item,
                      ),
                    )
                  }
                >
                  <option value="every_day">Every day</option>
                  <option value="times_a_week">Times a week</option>
                </Select>
                {row.frequency === 'times_a_week' && (
                  <Input
                    aria-label="Times a week"
                    inputMode="numeric"
                    className="h-10 w-14"
                    value={row.times}
                    onChange={(event) =>
                      setNewHabits((current) =>
                        current.map((item, at) =>
                          at === index ? { ...item, times: event.target.value } : item,
                        ),
                      )
                    }
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Remove habit"
                  onClick={() => setNewHabits((current) => current.filter((_, at) => at !== index))}
                >
                  <X className="size-4" aria-hidden />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() =>
                setNewHabits((current) => [
                  ...current,
                  { key: rowKey(), name: '', frequency: 'every_day', times: '3' },
                ])
              }
            >
              <Plus className="size-4" aria-hidden />
              New habit
            </Button>
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium text-ink">Running totals</legend>
            {totals.map((row, index) => {
              const set = (patch: Partial<TotalRow>) =>
                setTotals((current) =>
                  current.map((item, at) => (at === index ? { ...item, ...patch } : item)),
                )
              return (
                <div
                  key={row.key}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2"
                >
                  <Select
                    aria-label="What adds up"
                    className="h-10 w-36"
                    value={row.kind}
                    onChange={(event) =>
                      set({ kind: event.target.value as TotalRow['kind'], metric: '', item: '' })
                    }
                  >
                    <option value="session_minutes">Session time</option>
                    <option value="metric_sum">A metric</option>
                  </Select>
                  <Input
                    aria-label="Total name"
                    className="h-10 min-w-0 flex-1"
                    placeholder={row.kind === 'session_minutes' ? 'Deep work' : 'Push-ups'}
                    value={row.label}
                    onChange={(event) => set({ label: event.target.value })}
                  />
                  <Input
                    aria-label={row.kind === 'session_minutes' ? 'Target in hours' : 'Target'}
                    inputMode="decimal"
                    className="h-10 w-20"
                    placeholder={row.kind === 'session_minutes' ? '20' : '1000'}
                    value={row.target}
                    onChange={(event) => set({ target: event.target.value })}
                  />
                  <span className="text-xs text-muted">
                    {row.kind === 'session_minutes'
                      ? 'hours'
                      : (metrics.find((metric) => metric.slug === row.metric)?.unit ?? '')}
                  </span>
                  {row.kind === 'session_minutes' ? (
                    <Select
                      aria-label="Which sessions count"
                      className="h-10 basis-full"
                      value={row.item}
                      onChange={(event) => set({ item: event.target.value })}
                    >
                      <option value="">Every session</option>
                      {targets.map((target) => (
                        <option
                          key={`${target.kind}:${target.id}`}
                          value={`${target.kind}:${target.id}`}
                        >
                          {target.context === ''
                            ? target.title
                            : `${target.context} › ${target.title}`}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Select
                      aria-label="Metric"
                      className="h-10 basis-full"
                      value={row.metric}
                      onChange={(event) => set({ metric: event.target.value })}
                    >
                      <option value="">Pick a metric</option>
                      {metrics.map((metric) => (
                        <option key={metric.slug} value={metric.slug}>
                          {metric.name}
                        </option>
                      ))}
                    </Select>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setTotals((current) => current.filter((_, at) => at !== index))}
                  >
                    Remove
                  </Button>
                </div>
              )
            })}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() =>
                setTotals((current) => [...current, { ...EMPTY_TOTAL, key: rowKey() }])
              }
            >
              <Plus className="size-4" aria-hidden />
              Running total
            </Button>
          </fieldset>
          <Field id={`${id}-reward`} label="Reward" hint="optional">
            <Input
              id={`${id}-reward`}
              className="h-11"
              placeholder="A weekend away"
              value={reward}
              onChange={(event) => setReward(event.target.value)}
            />
          </Field>
          {error !== null && (
            <p className="text-sm text-bad" role="alert">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Create challenge
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Change a challenge's name, description, or reward; the rest is set once it starts. */
export function EditChallengeDialog({
  challenge,
  onOpenChange,
  onSaved,
}: {
  challenge: Challenge | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const id = useId()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [reward, setReward] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (challenge === null) return
    setTitle(challenge.title)
    setDescription(challenge.description ?? '')
    setReward(challenge.reward ?? '')
    setError(null)
  }, [challenge])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (challenge === null) return
    if (title.trim() === '') {
      setError('Give the challenge a name.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updateChallenge(challenge.id, {
        title: title.trim(),
        description: description.trim() === '' ? null : description.trim(),
        reward: reward.trim() === '' ? null : reward.trim(),
      })
      onSaved()
      onOpenChange(false)
    } catch (caught: unknown) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t save. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={challenge !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit challenge</DialogTitle>
          <DialogDescription>
            Its days, tiers, and what counts are set; the name and reward are yours to change.
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <Field id={`${id}-title`} label="Name">
            <Input
              id={`${id}-title`}
              className="h-11"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <Field id={`${id}-description`} label="Description" hint="optional">
            <Input
              id={`${id}-description`}
              className="h-11"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
          <Field id={`${id}-reward`} label="Reward" hint="optional">
            <Input
              id={`${id}-reward`}
              className="h-11"
              value={reward}
              onChange={(event) => setReward(event.target.value)}
            />
          </Field>
          {error !== null && (
            <p className="text-sm text-bad" role="alert">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
