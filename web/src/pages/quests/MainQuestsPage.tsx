import { Compass, Flag, Map as MapIcon, Maximize, Minimize, Plus, Table2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { Segmented } from '@/components/glass/Segmented'
import { PageHeader, PageLoading, PageUnavailable } from '@/components/PageState'
import { GoalSteps } from '@/components/quests/GoalSteps'
import '@/components/quests/map/map.css'
import { completeItem } from '@/components/quests/CompletionControl'
import { MapPane } from '@/components/quests/map/MapPane'
import { NodeRing } from '@/components/quests/map/MapParts'
import { MapTable } from '@/components/quests/map/MapTable'
import { Moment } from '@/components/quests/map/Moment'
import { StreamList } from '@/components/quests/map/StreamList'
import { StreamMap } from '@/components/quests/map/StreamMap'
import { QuestFormDialog } from '@/components/quests/QuestFormDialog'
import { OpenTaskProvider } from '@/components/quests/TaskDrawer'
import { errorMessage, useQuestView } from '@/components/quests/useQuestView'
import { useHeaderAdd } from '@/components/shell/useHeaderAdd'
import { Button } from '@/components/ui/button'
import { getQuestMap, updateQuestTask } from '@/lib/api'
import { devicePreference } from '@/lib/devicePreference'
import {
  buildMap,
  type Detail,
  foldedOrNot,
  type GoalDraft,
  LEVELS,
  type Level,
  type MapNode,
  type News,
  newsBetween,
  OWN_KEY,
  revealing,
  rootOf,
  toggled,
  withDraft,
} from '@/lib/questMap'
import { keyFromHash } from '@/lib/quests'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'

/** Wide enough for the map's columns, and for the details beside them. */
const COLUMNS = '(min-width: 900px)'
const DOCKED = '(min-width: 1180px)'

type View = 'map' | 'table'

/** Whether the map fills the Quests tab, with the bar and the details over it. */
const fillsTab = devicePreference('atlas.quest-map.fills-tab', (stored) => stored === 'true')
/** What lies over a map that fills the tab: the bar, and the details when they are open. */
const BAR_OVER = { top: 58, right: 0 }
const BAR_AND_PANE_OVER = { top: 58, right: 388 }

const VIEWS = [
  { id: 'map', label: 'Map', icon: <MapIcon className="size-4" />, iconOnly: true },
  { id: 'table', label: 'Table', icon: <Table2 className="size-4" />, iconOnly: true },
] as const

/**
 * Main quests: one ambition at a time as a map of streams, or everything as a nested table, with
 * the details of the chosen item beside it. The chosen item is in the address (`#goal-4`), so a
 * link to an ambition, goal, milestone, chapter, or task opens here with it chosen.
 */
export function MainQuestsPage() {
  const { data, error, reload } = useQuestView(
    getQuestMap,
    "Couldn't load your main quests.",
    'quest-map',
  )
  const { hash, search } = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const view: View = params.get('view') === 'table' ? 'table' : 'map'
  const columns = useMediaQuery(COLUMNS)
  const roomy = useMediaQuery(DOCKED)
  const filled = fillsTab.use() && columns
  const docked = roomy && !filled

  const [rootKey, setRootKey] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail>({ level: 'next', branches: new Map() })
  const [creating, setCreating] = useState<{ ambitionId: number | null } | null>(null)
  const [draft, setDraft] = useState<GoalDraft | null>(null)
  const [newAmbition, setNewAmbition] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  // Only what you finish here is celebrated, not what changed elsewhere since the last visit.
  const acted = useRef(false)
  const refresh = useCallback(() => {
    acted.current = true
    void reload()
  }, [reload])
  useEffect(() => {
    void reload()
  }, [reload])

  const tree = useMemo(() => (data === null ? null : buildMap(data)), [data])
  const [news, setNews] = useState<News | null>(null)
  const closeNews = useCallback(() => setNews(null), [])
  const last = useRef(tree)
  useEffect(() => {
    const before = last.current
    last.current = tree
    if (tree === null || before === null || before === tree || !acted.current) return
    acted.current = false
    setNews(newsBetween(before, tree))
  }, [tree])

  const hashKey = keyFromHash(hash)
  const addressed = hashKey === null ? null : (tree?.byKey.get(hashKey) ?? null)
  const missing = tree !== null && hashKey !== null && addressed === null
  const roots = tree?.roots ?? []
  const root =
    (addressed !== null ? rootOf(addressed) : roots.find((item) => item.key === rootKey)) ??
    roots[0] ??
    null
  // Beside the map the pane is always open, so choosing something never changes the map's width:
  // with nothing chosen it shows the ambition.
  const selected = addressed ?? (docked ? root : null)

  const choose = useCallback(
    (node: MapNode | null) => {
      setProblem(null)
      setCreating(null)
      setDraft(null)
      if (node !== null) setRootKey(rootOf(node).key)
      navigate(
        {
          search,
          hash: node === null || node.key === OWN_KEY ? '' : node.key,
        },
        { replace: true },
      )
    },
    [navigate, search],
  )

  // An address, the pane, or the table can choose something the map keeps folded: open its
  // branch once, when it is chosen, so you can still fold it afterwards.
  const revealed = useRef<string | null>(null)
  useEffect(() => {
    const key = addressed?.key ?? null
    if (key === revealed.current) return
    revealed.current = key
    if (addressed !== null) {
      setRootKey(rootOf(addressed).key)
      setDetail((before) => revealing(addressed, before))
    }
  }, [addressed])

  const startGoal = useCallback((ambitionId: number | null) => {
    setDraft(null)
    setCreating({ ambitionId })
  }, [])
  const here = root?.kind === 'ambition' ? root.id : null
  useHeaderAdd([
    { label: 'Goal', icon: Flag, onSelect: () => startGoal(here) },
    { label: 'Ambition', icon: Compass, onSelect: () => setNewAmbition(true) },
  ])

  async function tick(node: MapNode) {
    setProblem(null)
    try {
      await updateQuestTask(node.id, { status: node.state === 'done' ? 'todo' : 'completed' })
    } catch (caught) {
      setProblem(errorMessage(caught, "Couldn't update the task."))
    } finally {
      refresh()
    }
  }

  async function finish(node: MapNode) {
    if (node.kind === 'task' || node.kind === 'own') return
    setProblem(null)
    try {
      await completeItem(node.kind, node.id)
    } catch (caught) {
      setProblem(errorMessage(caught, `Couldn't complete “${node.title}”.`))
    } finally {
      refresh()
    }
  }

  const openTask = useCallback(
    (id: number) => {
      const node = tree?.byKey.get(`task-${id}`)
      if (node !== undefined) choose(node)
    },
    [tree, choose],
  )

  useEffect(() => {
    const open = addressed !== null || creating !== null
    if (!open && !filled) return
    const onKey = (event: KeyboardEvent) => {
      // A menu or a dialog over the pane closes first.
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('[role="dialog"], [role="menu"]') !== null) return
      if (open) choose(null)
      else fillsTab.write(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [addressed, creating, choose, filled])

  // While a goal is being written, the map is the one it will grow on.
  const shownRoot = useMemo(() => {
    if (tree === null || root === null || draft === null) return root
    const on = tree.roots.find((item) =>
      draft.ambitionId === null ? item.kind === 'own' : item.key === `ambition-${draft.ambitionId}`,
    )
    return on === undefined ? root : withDraft(on, draft)
  }, [tree, root, draft])

  if (error !== null && data === null) {
    return <PageUnavailable title="Main quests" message={error} />
  }
  if (data === null || tree === null) return <PageLoading />

  const map = {
    detail,
    selected: creating === null ? selected : null,
    onToggle: (node: MapNode) => setDetail((before) => toggled(node, before)),
    onTick: (node: MapNode) => void tick(node),
  }
  const pane =
    creating !== null ? (
      <GoalSteps
        key={String(creating.ambitionId)}
        ambitionId={creating.ambitionId}
        onDraft={setDraft}
        onCancel={() => {
          setCreating(null)
          setDraft(null)
        }}
        onCreated={async (goalId) => {
          await reload()
          setCreating(null)
          setDraft(null)
          navigate({ search, hash: `goal-${goalId}` }, { replace: true })
        }}
      />
    ) : selected !== null ? (
      <OpenTaskProvider onOpen={openTask}>
        <MapPane
          node={selected}
          map={data}
          onSelect={choose}
          onChanged={refresh}
          onNewGoal={startGoal}
          onClose={docked && selected.parent === null ? null : () => choose(null)}
        />
      </OpenTaskProvider>
    ) : null

  return (
    <div
      className="quest-map"
      data-view={view}
      data-columns={columns || undefined}
      data-filled={filled || undefined}
    >
      <PageHeader title="Main quests" />
      {root === null || shownRoot === null ? (
        <Glass
          variant="panel"
          radius={32}
          className="flex flex-col items-start gap-3 rounded-card p-6"
        >
          {creating === null ? (
            <>
              <h3 className="text-xl font-semibold text-ink">No main quests yet</h3>
              <p className="max-w-prose text-sm text-muted">
                Start with an ambition, a broad direction, or go straight to a goal you want to
                reach. Everything you add under it grows into a map.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => setNewAmbition(true)}>
                  New ambition
                </Button>
                <Button type="button" variant="outline" onClick={() => startGoal(null)}>
                  New goal
                </Button>
              </div>
            </>
          ) : (
            <div className="w-full max-w-lg">{pane}</div>
          )}
        </Glass>
      ) : (
        <>
          <div className="map-bar">
            <RootPicker
              roots={roots}
              chosen={view === 'map' ? (draft === null ? root.key : null) : null}
              hidden={view === 'table'}
              onChoose={(node) => {
                setRootKey(node.key)
                choose(node.kind === 'own' || !docked ? null : node)
              }}
              onAdd={() => setNewAmbition(true)}
            />
            <Segmented
              label="Level of detail"
              kind="choice"
              className="map-levels"
              options={LEVELS}
              // Nothing is marked once branches were opened or folded one by one.
              value={detail.branches.size > 0 ? ('mixed' as Level) : detail.level}
              onChange={(level) => setDetail({ level, branches: new Map() })}
            />
            <Segmented
              label="View"
              options={VIEWS}
              value={view}
              onChange={(next: View) => {
                const to = new URLSearchParams(params)
                if (next === 'table') to.set('view', 'table')
                else to.delete('view')
                navigate({ search: to.toString(), hash }, { replace: true })
              }}
            />
            {columns && (
              <button
                type="button"
                className="map-fill switch-well"
                aria-pressed={filled}
                aria-label="Fill the tab"
                title={filled ? 'Back beside the details (Esc)' : 'Fill the tab'}
                onClick={() => {
                  // The details of the whole ambition would only cover the map that just grew.
                  if (!filled && addressed !== null && addressed.parent === null) choose(null)
                  fillsTab.write(!filled)
                }}
              >
                {filled ? (
                  <Minimize className="size-4" aria-hidden />
                ) : (
                  <Maximize className="size-4" aria-hidden />
                )}
              </button>
            )}
          </div>
          {(problem !== null || missing) && (
            <p role={problem === null ? 'status' : 'alert'} className="map-notice text-sm text-ink">
              {problem ?? 'That item is archived or no longer exists.'}
            </p>
          )}
          <Glass variant="panel" radius={32} className="map-panel rounded-card">
            {news !== null && (
              <Moment news={news} onFinish={(node) => void finish(node)} onClose={closeNews} />
            )}
            {view === 'table' ? (
              <MapTable
                {...map}
                roots={roots}
                onSelect={choose}
                onFold={(node) => setDetail((before) => foldedOrNot(node, before))}
              />
            ) : shownRoot.children.length === 0 ? (
              <div className="m-auto flex max-w-sm flex-col items-center gap-3 p-6 text-center">
                <h3 className="text-xl font-semibold text-ink">{shownRoot.title}</h3>
                <p className="text-sm text-muted">
                  Nothing leads here yet. An ambition can stay a direction, or grow its first
                  branch.
                </p>
                <Button type="button" onClick={() => startGoal(here)}>
                  <Plus className="size-4" aria-hidden />
                  New goal
                </Button>
              </div>
            ) : columns ? (
              <StreamMap
                key={shownRoot.key}
                root={shownRoot}
                news={news}
                onSelect={choose}
                over={!filled ? undefined : pane === null ? BAR_OVER : BAR_AND_PANE_OVER}
                {...map}
              />
            ) : (
              <StreamList root={shownRoot} news={news} onSelect={choose} {...map} />
            )}
          </Glass>
          {pane !== null && (
            <Glass
              as="aside"
              variant="panel"
              radius={32}
              aria-label="Details"
              className={cn('map-pane rounded-card', !docked && 'map-pane-over')}
            >
              <div className="map-pane-scroll">{pane}</div>
            </Glass>
          )}
        </>
      )}
      <QuestFormDialog
        open={newAmbition}
        onOpenChange={setNewAmbition}
        kind="ambition"
        onSaved={async (saved) => {
          await reload()
          navigate({ search, hash: `ambition-${saved.id}` }, { replace: true })
        }}
      />
    </div>
  )
}

/** One button per ambition, with its ring, then the goals on their own. */
function RootPicker({
  roots,
  chosen,
  hidden,
  onChoose,
  onAdd,
}: {
  roots: MapNode[]
  chosen: string | null
  /** The table shows every ambition; the picker keeps its place, so nothing moves. */
  hidden: boolean
  onChoose: (node: MapNode) => void
  onAdd: () => void
}) {
  return (
    <fieldset className={cn('map-roots', hidden && 'invisible')}>
      <legend className="sr-only">Ambition</legend>
      {roots.map((node) => (
        <button
          key={node.key}
          type="button"
          aria-pressed={node.key === chosen}
          onClick={() => onChoose(node)}
        >
          {node.kind === 'ambition' && (
            <span className="map-mini" data-kind="ambition">
              <NodeRing value={node.progress} stroke={16} />
            </span>
          )}
          {node.title}
        </button>
      ))}
      <button type="button" aria-label="New ambition" onClick={onAdd}>
        <Plus className="size-4" aria-hidden />
      </button>
    </fieldset>
  )
}
