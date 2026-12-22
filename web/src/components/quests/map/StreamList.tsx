import { ChevronDown } from 'lucide-react'
import { useEffect, useRef } from 'react'
import {
  type Detail,
  isDraft,
  type MapNode,
  modeOf,
  type News,
  type Shown,
  shownChildren,
  warmthOf,
} from '@/lib/questMap'
import { useMediaQuery } from '@/lib/useMediaQuery'

import { celebrate } from './effects'
import { NodeDot, NodeFacts, nodeName, Pieces, Pips, TickButton } from './MapParts'

type ListProps = {
  root: MapNode
  detail: Detail
  selected: MapNode | null
  /** What was just finished, to celebrate it once. */
  news: News | null
  onSelect: (node: MapNode) => void
  onToggle: (node: MapNode) => void
  onTick: (node: MapNode) => void
}

/**
 * The same map where there is no room for columns (a phone, a narrow window): the streams run
 * up the left side into the ambition at the top. The page scrolls, and the goal you are in stays
 * under the header with its open milestone under it, like headings, until their branch has gone by.
 */
export function StreamList(props: ListProps) {
  const { root, selected, news } = props
  const still = useMediaQuery('(prefers-reduced-motion: reduce)')
  const list = useRef<HTMLDivElement>(null)

  // An address or the pane can choose an item that is far down the page.
  const chosen = selected?.key
  useEffect(() => {
    if (chosen === undefined) return
    const row = list.current?.querySelector(`[data-key="${chosen}"]`)
    if (row === null || row === undefined) return
    const { top, bottom } = row.getBoundingClientRect()
    if (bottom > 120 && top < window.innerHeight * 0.6) return
    row.scrollIntoView?.({ block: 'center' })
  }, [chosen])

  useEffect(() => {
    if (news === null || still) return
    return celebrate(news.done, {
      line: () => null,
      dot: (node) => list.current?.querySelector(`[data-key="${node.key}"] .map-dot`) ?? null,
      sky: null,
    })
  }, [news, still])

  return (
    <div ref={list} className="map-list">
      {root.kind !== 'own' && (
        <Row node={root} {...props}>
          <Card node={root} {...props} />
        </Row>
      )}
      <Rows node={root} {...props} />
    </div>
  )
}

function Rows({ node, ...props }: ListProps & { node: MapNode }) {
  const children = shownChildren(node, props.detail)
  if (children.length === 0) return null
  return (
    <ul data-under={node.kind}>
      {children.map((child) => (
        <li
          key={child.key}
          data-kind={child.kind}
          data-state={child.kind === 'more' ? undefined : child.state}
          data-warmth={warmthOf(child.kind === 'more' ? child.parent : child) ?? undefined}
          data-next={child.key === props.root.next ? '' : undefined}
          data-draft={child.kind !== 'more' && isDraft(child) ? '' : undefined}
        >
          <span
            aria-hidden
            className="map-bend"
            data-lit={child.kind !== 'more' && (child.progress ?? 0) > 0 ? '' : undefined}
          />
          <Row node={child} {...props}>
            {child.kind === 'more' ? (
              <button
                type="button"
                className="map-more"
                aria-expanded={child.open}
                aria-description={`In ${child.parent.title}`}
                onClick={() => props.onToggle(child.parent)}
              >
                <Pips more={child} />
              </button>
            ) : child.kind === 'task' ? (
              <div className="map-task">
                <TickButton node={child} onTick={props.onTick} />
                <button
                  type="button"
                  aria-label={nodeName(child)}
                  aria-pressed={props.selected?.key === child.key}
                  className="map-title"
                  onClick={() => props.onSelect(child)}
                >
                  {child.title}
                </button>
                {child.key === props.root.next && <span className="map-next">Next step</span>}
              </div>
            ) : (
              <Card node={child} {...props} />
            )}
          </Row>
          {child.kind !== 'more' && child.kind !== 'task' && <Rows node={child} {...props} />}
        </li>
      ))}
    </ul>
  )
}

function Row({ node, selected, children }: ListProps & { node: Shown; children: React.ReactNode }) {
  return (
    <div
      className="map-row"
      data-key={node.key}
      data-warmth={warmthOf(node.kind === 'more' ? node.parent : node) ?? undefined}
      data-kind={node.kind}
      data-state={node.kind === 'more' ? undefined : node.state}
      data-selected={selected?.key === node.key ? '' : undefined}
    >
      {children}
    </div>
  )
}

function Card({ node, detail, selected, onSelect, onToggle }: ListProps & { node: MapNode }) {
  const open = modeOf(node, detail) === 'open'
  return (
    <>
      <button
        type="button"
        className="map-card"
        aria-label={nodeName(node)}
        aria-pressed={selected?.key === node.key}
        onClick={() => onSelect(node)}
      >
        <NodeDot node={node} />
        <span className="map-label">
          <span className="map-title">{node.title}</span>
          <NodeFacts node={node} />
          {node.kind === 'milestone' && <Pieces node={node} />}
        </span>
      </button>
      {node.kind !== 'ambition' && node.children.length > 0 && !isDraft(node) && (
        <button
          type="button"
          className="map-fold"
          aria-expanded={open}
          aria-label={open ? `Show less of ${node.title}` : `Show everything in ${node.title}`}
          onClick={() => onToggle(node)}
        >
          <ChevronDown className="size-4" aria-hidden />
        </button>
      )}
    </>
  )
}
