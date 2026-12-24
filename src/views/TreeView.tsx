import '@xyflow/react/dist/style.css'
import dagre from '@dagrejs/dagre'
import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { ParamSelect } from '../components/Toolbar.tsx'
import { isLocked } from '../domain/availability.ts'
import { forFaction, statusOf, type Status } from '../domain/filter.ts'
import { ancestors, descendants, loyaltyOf, type QuestGraph } from '../domain/graph.ts'
import { prereqLabel } from '../domain/labels.ts'
import type { Quest } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useSituation } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useParam, useQuestHref } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

const WIDTH = 216
const HEIGHT = 58

type QuestNode = Node<{
  quest: Quest
  trader: string
  status: Status
  external: boolean
  faded: boolean
  open: boolean
  locked: boolean
}, 'quest'>

function QuestNodeView({ data }: NodeProps<QuestNode>) {
  const href = useQuestHref()
  const { t } = useI18n()
  const { quest, trader, status, external, faded, open, locked } = data
  const loyalty = loyaltyOf(quest)
  const classes = ['node', `is-${status}`, external && 'is-external', faded && 'is-faded', open && 'is-open', locked && 'is-locked']
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Link to={href(quest.slug)} preventScrollReset className={classes.filter(Boolean).join(' ')} title={quest.name}>
        <span className="node-name">{quest.name}</span>
        <span className="node-info">
          {trader}{loyalty && ` · ${t.loyalty(loyalty)}`}{quest.level > 0 && ` · ${t.levelShort(quest.level)}`}{quest.faction !== 'Any' && ` · ${quest.faction}`}
        </span>
      </Link>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </>
  )
}

type TitleNode = Node<{ text: string; count: number }, 'title'>

function TitleNodeView({ data }: NodeProps<TitleNode>) {
  return <h2 className="group-title node-title">{data.text} <span>{data.count}</span></h2>
}

const nodeTypes = { quest: QuestNodeView, title: TitleNodeView }

const GAP = 14
const TITLE_HEIGHT = 64

interface Group { key: string; loyalty?: number; quests: Quest[] }

/** Quests without any link, by loyalty level, the unexplained ones last. */
function groupByLoyalty(quests: Quest[]): Group[] {
  const levels = [...new Set(quests.map(loyaltyOf))].sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
  return levels.map((loyalty) => ({
    key: String(loyalty),
    loyalty,
    quests: quests.filter((q) => loyaltyOf(q) === loyalty),
  }))
}

/** Rows of quests under the chains, about as wide as them. */
function grid(groups: Group[], chains: Map<string, { x: number; y: number }>) {
  const placed = [...chains.values()]
  const right = Math.max(0, ...placed.map((p) => p.x + WIDTH))
  const total = groups.reduce((sum, g) => sum + g.quests.length, 0)
  const columns = Math.max(5, Math.floor((right + GAP) / (WIDTH + GAP)), Math.ceil(Math.sqrt(total / 2)))
  const positions = new Map<string, { x: number; y: number }>()
  const titles: Array<{ group: Group; position: { x: number; y: number } }> = []
  let y = placed.length ? Math.max(...placed.map((p) => p.y + HEIGHT)) + 56 : 0
  for (const group of groups) {
    titles.push({ group, position: { x: 0, y } })
    y += TITLE_HEIGHT
    group.quests.forEach((q, i) => positions.set(q.slug, {
      x: (i % columns) * (WIDTH + GAP),
      y: y + Math.floor(i / columns) * (HEIGHT + GAP),
    }))
    y += Math.ceil(group.quests.length / columns) * (HEIGHT + GAP) + 28
  }
  return { positions, titles }
}

/** Positions depend only on which quests are shown, so ticking one never moves the graph. */
function layout(slugs: Set<string>, graph: QuestGraph) {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR', nodesep: GAP, ranksep: 120 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const slug of slugs) g.setNode(slug, { width: WIDTH, height: HEIGHT })
  for (const slug of slugs) {
    for (const r of graph.bySlug.get(slug)!.requires) if (slugs.has(r.quest)) g.setEdge(r.quest, slug)
  }
  dagre.layout(g)
  return new Map([...slugs].map((slug) => {
    const { x, y } = g.node(slug)
    return [slug, { x: x - WIDTH / 2, y: y - HEIGHT / 2 }]
  }))
}

export default function TreeView() {
  const { quests, traders, graph, traderBySlug } = useData()
  const { progress, faction, availableOnly } = useProgress()
  const now = useSituation()
  const { t } = useI18n()
  const { get, set } = useParam()
  const open = get('quete')
  const focus = graph.bySlug.get(get('chaine'))
  const trader = get('marchand') || traders[0]!.slug

  const { slugs, isolated } = useMemo(() => {
    if (focus) {
      return {
        slugs: new Set([focus.slug, ...ancestors(graph, focus.slug), ...descendants(graph, focus.slug)]),
        isolated: [] as Quest[],
      }
    }
    const mine = forFaction(quests, faction)
    const allowed = new Set(mine.map((q) => q.slug))
    const slugs = new Set<string>()
    const isolated: Quest[] = []
    for (const q of mine) {
      if (trader !== 'tous' && q.trader !== trader) continue
      const before = q.requires.map((r) => r.quest).filter((s) => allowed.has(s))
      const after = (graph.unlocks.get(q.slug) ?? []).map((u) => u.slug).filter((s) => allowed.has(s))
      if (!before.length && !after.length) { isolated.push(q); continue }
      // Direct neighbours from other traders are kept so no link is cut.
      for (const s of [q.slug, ...before, ...after]) slugs.add(s)
    }
    return { slugs, isolated }
  }, [focus, graph, quests, faction, trader])

  const { positions, titles } = useMemo(() => {
    const chains = layout(slugs, graph)
    const alone = grid(groupByLoyalty(isolated), chains)
    return { positions: new Map([...chains, ...alone.positions]), titles: alone.titles }
  }, [slugs, isolated, graph])

  const lit = useMemo(
    () => (open && positions.has(open) ? new Set([open, ...ancestors(graph, open), ...descendants(graph, open)]) : null),
    [open, positions, graph],
  )

  const nodes = useMemo(() => [...positions].map(([slug, position]): QuestNode => {
    const quest = graph.bySlug.get(slug)!
    return {
      id: slug,
      type: 'quest',
      position,
      width: WIDTH,
      height: HEIGHT,
      data: {
        quest,
        trader: traderBySlug.get(quest.trader)?.name ?? quest.trader,
        status: statusOf(progress, quest),
        external: !focus && trader !== 'tous' && quest.trader !== trader,
        faded: !!lit && !lit.has(slug),
        open: slug === open,
        locked: availableOnly && isLocked(now, quest),
      },
    }
  }), [positions, graph, traderBySlug, progress, focus, trader, lit, open, availableOnly, now])

  const titleNodes = useMemo(() => titles.map(({ group, position }): TitleNode => ({
    id: `title:${group.key}`,
    type: 'title',
    position,
    width: 600,
    height: TITLE_HEIGHT,
    data: { text: group.loyalty ? t.loyaltyTitle(group.loyalty) : t.tree.isolated, count: group.quests.length },
    selectable: false,
  })), [titles, t])

  const edges = useMemo(() => [...slugs].flatMap((slug) =>
    graph.bySlug.get(slug)!.requires.filter((r) => slugs.has(r.quest)).map((r): Edge => {
      const label = prereqLabel(t, r.status)
      const on = lit?.has(slug) && lit.has(r.quest)
      const color = on ? 'var(--amber)' : 'var(--edge)'
      return {
        id: `${r.quest}>${slug}`,
        source: r.quest,
        target: slug,
        label: label ?? undefined,
        style: { stroke: color, strokeDasharray: label ? '5 4' : undefined, opacity: lit && !on ? 0.3 : 1 },
        markerEnd: { type: MarkerType.ArrowClosed, color },
        zIndex: on ? 1 : 0,
      }
    })), [slugs, graph, lit, t])

  return (
    <div className="content tree">
      <h1>{focus ? t.tree.chainOf(focus.name) : t.tree.title}</h1>
      <div className="toolbar">
        {focus
          ? <button className="button" onClick={() => set({ chaine: null, marchand: focus.trader })}>
              {t.tree.whole(traderBySlug.get(focus.trader)?.name ?? focus.trader)}
            </button>
          : <ParamSelect label={t.filters.trader} param="marchand" options={[
              ...traders
                .filter((tr) => quests.some((q) => q.trader === tr.slug))
                .map((tr): [string, string] => [tr.slug, tr.name]),
              ['tous', t.filters.allTraders],
            ]} />}
        <p className="hint">
          {t.quests(positions.size)}. {t.tree.help}
          {!focus && trader !== 'tous' && ` ${t.tree.external}`}
          {isolated.length > 0 && ` ${t.tree.isolatedHelp}`}
        </p>
      </div>
      {positions.size > 0 ? (
        <div className="graph">
          <ReactFlow<QuestNode | TitleNode>
            key={focus?.slug ?? `${trader}-${faction}`}
            nodes={[...nodes, ...titleNodes]}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ maxZoom: 1, minZoom: 0.45 }}
            minZoom={0.1}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            onlyRenderVisibleElements
          >
            <Background gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      ) : <p className="empty">{t.tree.none}</p>}
    </div>
  )
}
