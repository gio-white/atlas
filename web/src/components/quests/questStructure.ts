import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

import {
  getGoalTree,
  getMainQuests,
  getSideQuestsView,
  getSideQuestTree,
  type QuestKind,
} from '@/lib/api'
import {
  buildStructure,
  keyFromHash,
  type ProjectStructure,
  questKey,
  type StructureNode,
} from '@/lib/quests'

import { errorMessage } from './useQuestView'

/** The whole project, read from the same views the screens use. */
export async function loadQuestStructure(): Promise<ProjectStructure> {
  const [main, side] = await Promise.all([getMainQuests(), getSideQuestsView()])
  const goalIds = [
    ...main.ambitions.flatMap((section) => section.goals.map((goal) => goal.id)),
    ...main.independent_goals.map((goal) => goal.id),
  ]
  const [goalTrees, sideTrees] = await Promise.all([
    Promise.all(goalIds.map((id) => getGoalTree(id))),
    Promise.all(side.side_quests.map((quest) => getSideQuestTree(quest.id))),
  ])
  return buildStructure(main, goalTrees, sideTrees, side.standalone_tasks)
}

function findNode(nodes: StructureNode[], key: string): StructureNode | null {
  for (const item of nodes) {
    if (item.key === key) return item
    const below = findNode(item.children, key)
    if (below !== null) return below
  }
  return null
}

/**
 * One item and everything under it, for the Tree view. Loads only while `enabled`, and again
 * when `version` (the page's data) changes, so the tree follows edits on the page.
 */
export function useQuestSubtree(
  item: { kind: QuestKind; id: number },
  version: unknown,
  enabled: boolean,
): { node: StructureNode | null; error: string | null } {
  const [node, setNode] = useState<StructureNode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const key = questKey(item)
  useEffect(() => {
    void version
    if (!enabled) return
    let cancelled = false
    loadQuestStructure()
      .then((structure) => {
        if (cancelled) return
        setNode(findNode([...structure.main, ...structure.side], key))
        setError(null)
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(errorMessage(caught, "Couldn't load the tree."))
      })
    return () => {
      cancelled = true
    }
  }, [key, version, enabled])
  return { node, error }
}

/**
 * A `#kind-id` address (a node picked in the Tree view) scrolls that item into view on the page
 * and outlines it (`data-quest-selected`) until the address changes.
 */
export function useHashTarget(version: unknown): void {
  const { hash } = useLocation()
  useEffect(() => {
    void version
    const key = keyFromHash(hash)
    if (key === null) return
    const target = document.getElementById(key)
    if (target === null) return
    target.setAttribute('data-quest-selected', '')
    target.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    return () => target.removeAttribute('data-quest-selected')
  }, [hash, version])
}
