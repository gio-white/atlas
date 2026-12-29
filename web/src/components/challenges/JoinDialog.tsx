import { type FormEvent, useEffect, useId, useState } from 'react'

import { loadQuestTargets } from '@/components/quests/OrganizePicker'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { ApiError, type CatalogEntry, type Habit, joinChallenge, listHabits } from '@/lib/api'
import { catalogHabitLine, daysLabel, lastDay } from '@/lib/challenges'
import { dayLabel } from '@/lib/dates'
import type { QuestTarget } from '@/lib/quests'

const NEW = ''
const EVERY = ''

/**
 * Join a catalog challenge: when it starts (today by default; it runs for its set number of
 * days), an optional reward, and for each habit it asks whether a new habit is made or one of
 * yours counts instead, so nothing is ticked twice. A session total can count one quest item's
 * sessions instead of every session.
 */
export function JoinDialog({
  entry,
  today,
  onOpenChange,
  onJoined,
}: {
  entry: CatalogEntry | null
  today: string
  onOpenChange: (open: boolean) => void
  onJoined: () => void
}) {
  const id = useId()
  const [start, setStart] = useState(today)
  const [reward, setReward] = useState('')
  const [useHabits, setUseHabits] = useState<Record<string, string>>({})
  const [items, setItems] = useState<Record<string, string>>({})
  const [habits, setHabits] = useState<Habit[]>([])
  const [targets, setTargets] = useState<QuestTarget[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const open = entry !== null
  const sessions = entry?.totals.filter((total) => total.kind === 'session_minutes') ?? []

  useEffect(() => {
    if (entry === null) return
    setStart(today)
    setReward('')
    setUseHabits({})
    setItems({})
    setError(null)
    listHabits()
      .then((all) => setHabits(all.filter((habit) => habit.archived_at === null)))
      .catch(() => setHabits([]))
    if (entry.totals.some((total) => total.kind === 'session_minutes')) {
      loadQuestTargets()
        .then(setTargets)
        .catch(() => setTargets([]))
    }
  }, [entry, today])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (entry === null) return
    if (start === '') {
      setError('Pick a start day.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const sessionItems: Record<string, { kind: QuestTarget['kind']; id: number }> = {}
      for (const [key, value] of Object.entries(items)) {
        if (value === EVERY) continue
        const target = targets.find((item) => `${item.kind}:${item.id}` === value)
        if (target !== undefined) sessionItems[key] = { kind: target.kind, id: target.id }
      }
      await joinChallenge(entry.key, {
        starts_on: start,
        reward: reward.trim() === '' ? null : reward.trim(),
        use_habits: Object.fromEntries(
          Object.entries(useHabits).filter(([, slug]) => slug !== NEW),
        ),
        session_items: sessionItems,
      })
      onJoined()
      onOpenChange(false)
    } catch (caught: unknown) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t join. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Join {entry?.title}</DialogTitle>
          <DialogDescription>
            {entry === null
              ? null
              : `${daysLabel(entry.days)}, ${start === '' ? '' : `${dayLabel(start)} to ${dayLabel(lastDay(start, entry.days))}`}. Every day counts: freezes don’t apply.`}
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-start`} className="text-sm font-medium text-ink">
              Starts
            </label>
            <Input
              id={`${id}-start`}
              type="date"
              className="h-11"
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
          </div>
          {entry?.habits.map((habit) => (
            <div key={habit.key} className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-habit-${habit.key}`} className="text-sm font-medium text-ink">
                {habit.name}{' '}
                <span className="font-normal text-muted">· {catalogHabitLine(habit)}</span>
              </label>
              <Select
                id={`${id}-habit-${habit.key}`}
                className="h-11"
                value={useHabits[habit.key] ?? NEW}
                onChange={(event) =>
                  setUseHabits((current) => ({ ...current, [habit.key]: event.target.value }))
                }
              >
                <option value={NEW}>Add it as a new habit</option>
                {habits.map((own) => (
                  <option key={own.slug} value={own.slug}>
                    Count my habit: {own.name}
                  </option>
                ))}
              </Select>
            </div>
          ))}
          {sessions.map((total) => (
            <div key={total.key} className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-total-${total.key}`} className="text-sm font-medium text-ink">
                {total.label} <span className="font-normal text-muted">· which sessions count</span>
              </label>
              <Select
                id={`${id}-total-${total.key}`}
                className="h-11"
                value={items[total.key] ?? EVERY}
                onChange={(event) =>
                  setItems((current) => ({ ...current, [total.key]: event.target.value }))
                }
              >
                <option value={EVERY}>Every session</option>
                {targets.map((target) => (
                  <option key={`${target.kind}:${target.id}`} value={`${target.kind}:${target.id}`}>
                    {target.context === '' ? target.title : `${target.context} › ${target.title}`}
                  </option>
                ))}
              </Select>
            </div>
          ))}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-reward`} className="text-sm font-medium text-ink">
              Reward <span className="font-normal text-muted">(optional)</span>
            </label>
            <Input
              id={`${id}-reward`}
              className="h-11"
              placeholder="New running shoes"
              value={reward}
              onChange={(event) => setReward(event.target.value)}
            />
          </div>
          {error !== null && (
            <p className="text-sm text-bad" role="alert">
              {error}
            </p>
          )}
          <DialogActions>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Join
            </Button>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  )
}
