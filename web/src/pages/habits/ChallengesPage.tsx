import { Plus, Trophy } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { BadgeEmblem } from '@/components/challenges/BadgeEmblem'
import { CatalogCard } from '@/components/challenges/CatalogCard'
import { ChallengeCard } from '@/components/challenges/ChallengeCard'
import { JoinDialog } from '@/components/challenges/JoinDialog'
import { EditChallengeDialog, OwnChallengeDialog } from '@/components/challenges/OwnChallengeDialog'
import { HabitsHeader } from '@/components/habits/HabitsHeader'
import { PageError, PageLoading } from '@/components/PageState'
import { useHeaderAdd } from '@/components/shell/useHeaderAdd'
import { Button } from '@/components/ui/button'
import {
  ApiError,
  abandonChallenge,
  type CatalogEntry,
  type Challenge,
  deleteChallenge,
} from '@/lib/api'
import { useAsOf } from '@/lib/asOf'
import { TIER_LABEL } from '@/lib/challenges'
import { notifyHabitsChanged } from '@/lib/habits'
import { type ChallengesLoaded, loadChallengesPage, viewKey } from '@/lib/pageViews'
import { useRememberedView } from '@/lib/viewCache'

type Loaded = ChallengesLoaded

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">{title}</h2>
      {children}
    </section>
  )
}

/**
 * Habits → Challenges: time-limited events made of habits and running totals. Yours first
 * (running, then upcoming), then the catalog to join, then your badges from finished ones. A
 * challenge's habits are ordinary habits, ticked on the Habits page; joining makes them (or
 * counts yours), and they are archived when it ends.
 */
export function ChallengesPage() {
  const asOf = useAsOf()
  const [params] = useSearchParams()
  const on = params.get('on')
  const search = on === null ? '' : new URLSearchParams({ on }).toString()
  const [loaded, setLoaded] = useRememberedView<Loaded>(viewKey.challenges(asOf))
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [joining, setJoining] = useState<CatalogEntry | null>(null)
  const [making, setMaking] = useState(false)
  useHeaderAdd([{ label: 'Challenge', icon: Trophy, onSelect: () => setMaking(true) }])
  const [editing, setEditing] = useState<Challenge | null>(null)

  const load = useCallback((): Promise<Loaded> => loadChallengesPage(asOf), [asOf])

  useEffect(() => {
    let cancelled = false
    load()
      .then((next) => {
        if (!cancelled) {
          setLoaded(next)
          setError(null)
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof ApiError ? caught.message : 'Couldn’t load your challenges.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [load, setLoaded])

  async function reload() {
    setLoaded(await load())
    notifyHabitsChanged()
  }

  async function act(work: () => Promise<unknown>, failure: string) {
    setActionError(null)
    try {
      await work()
      await reload()
    } catch (caught: unknown) {
      setActionError(caught instanceof ApiError ? caught.message : failure)
    }
  }

  let body: ReactNode
  if (error !== null) body = <PageError message={error} />
  else if (loaded === null) body = <PageLoading />
  else {
    const { view, catalog } = loaded
    const current = view.challenges.filter((item) =>
      ['running', 'waiting', 'upcoming'].includes(item.state),
    )
    const past = view.challenges.filter((item) => ['finished', 'abandoned'].includes(item.state))
    const card = (challenge: Challenge) => (
      <ChallengeCard
        key={challenge.id}
        challenge={challenge}
        search={search}
        onEdit={() => setEditing(challenge)}
        onAbandon={() => act(() => abandonChallenge(challenge.id), 'Couldn’t abandon it.')}
        onDelete={() => act(() => deleteChallenge(challenge.id), 'Couldn’t delete it.')}
      />
    )
    body = (
      <div className="flex flex-col gap-8">
        {actionError !== null && <PageError message={actionError} />}
        <Section title="Your challenges">
          {current.length === 0 ? (
            <p className="text-sm text-muted">
              Nothing under way. Join one below, or make your own.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">{current.map(card)}</div>
          )}
        </Section>
        <Section title="Join a challenge">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {catalog.map((entry) => (
              <CatalogCard key={entry.key} entry={entry} onJoin={() => setJoining(entry)} />
            ))}
          </div>
        </Section>
        {past.length > 0 && (
          <Section title="Badges">
            <ul className="flex flex-wrap gap-4" aria-label="Badges earned">
              {past.map((challenge) => (
                <li
                  key={challenge.id}
                  className="flex w-24 flex-col items-center gap-1 text-center"
                >
                  <BadgeEmblem
                    badge={challenge.badge}
                    tier={challenge.tier}
                    earned={challenge.state === 'finished' && challenge.tier !== null}
                    size={64}
                  />
                  <span className="text-xs font-medium text-ink">{challenge.title}</span>
                  <span className="text-2xs text-muted">
                    {challenge.state === 'abandoned'
                      ? 'Abandoned'
                      : challenge.tier === null
                        ? 'No tier'
                        : TIER_LABEL[challenge.tier]}
                  </span>
                </li>
              ))}
            </ul>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">{past.map(card)}</div>
          </Section>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <HabitsHeader
        title="Challenges"
        action={
          <Button size="sm" onClick={() => setMaking(true)}>
            <Plus className="size-4" aria-hidden />
            Your own
          </Button>
        }
      />
      {body}
      <JoinDialog
        entry={joining}
        today={asOf}
        onOpenChange={(open) => !open && setJoining(null)}
        onJoined={() => void reload()}
      />
      <OwnChallengeDialog
        open={making}
        today={asOf}
        onOpenChange={setMaking}
        onSaved={() => void reload()}
      />
      <EditChallengeDialog
        challenge={editing}
        onOpenChange={(open) => !open && setEditing(null)}
        onSaved={() => void reload()}
      />
    </div>
  )
}
