import { useEffect, useMemo, useState } from 'react'
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, useReactFlow, type Node, type Edge as RFEdge, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { KindIcon, KIND_NAME, kindOf } from '../utils/kinds'
import type { Analogy, Concept, Edge, KState, Supersede } from '../types'
import { LOOM } from '../theme'
import { TRIGGERS } from '../utils/triggers'

interface NData extends Record<string, unknown> {
  concept: Concept; state: KState; active: boolean; hot: boolean; legacy: Supersede[]; isNew: boolean; now: boolean; speaking: boolean
}

function ConceptNode({ data }: NodeProps<Node<NData>>) {
  const { concept, state, active, hot, legacy, isNew, now, speaking } = data
  const ring = state === 'known' ? 'border-known/70' : state === 'want' ? 'border-want/80' : 'border-white/15'
  return (
    <div className={`relative w-[150px] rounded-xl border bg-ink-700/95 px-3 py-2 transition-all duration-300 ${ring}
      ${active ? 'shadow-glow scale-105 !border-accent' : ''} ${hot ? 'pulse-ring !border-accent' : ''} ${isNew ? 'border-dashed' : ''}
      ${speaking ? 'glow-speak scale-110 !border-cyan2 z-20' : now ? 'glow-now scale-110 !border-accent z-10' : ''}`}>
      {(speaking || now) && (
        <div className={`absolute -bottom-5 left-0 text-[13px] font-bold tracking-wider px-1.5 py-0.5 rounded-full ${speaking ? 'bg-cyan2 text-ink-950' : 'bg-accent text-ink-950'}`}>
          {speaking ? '🔊 SPEAKING' : '● NOW'}
        </div>)}
      <Handle type="target" position={Position.Left} className="!bg-slate-500 !w-1.5 !h-1.5 !border-0" />
      <div className="flex items-center gap-1.5">
        <span className={`w-1.5 h-1.5 rounded-full ${state === 'known' ? 'bg-known' : state === 'want' ? 'bg-want' : 'bg-slate-600'}`} />
        <span title={KIND_NAME[kindOf(concept.kind)]} role="img" aria-label={KIND_NAME[kindOf(concept.kind)]}><KindIcon kind={concept.kind} size={13} color={LOOM.muted} /></span>
      </div>
      <div className="text-[14px] font-semibold leading-tight mt-0.5 text-slate-100">{concept.label}</div>
      {legacy.length > 0 && (
        <div className="text-[12px] font-semibold leading-tight mt-0.5 text-warn truncate" title={`Supersedes ${legacy.map(l => l.legacy_label).join(', ')}`}>
          <s aria-label={`Supersedes ${legacy[0].legacy_label}`}>{legacy[0].legacy_label}</s>{legacy.length > 1 ? ` +${legacy.length - 1}` : ''}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!bg-slate-500 !w-1.5 !h-1.5 !border-0" />
    </div>
  )
}
const nodeTypes = { concept: ConceptNode }

/** Smoothly centres the map on the concept being discussed/spoken (lives inside <ReactFlow> to reach its viewport). */
function Follow({ id, pos }: { id: string | null; pos: Record<string, { x: number; y: number }> }) {
  const rf = useReactFlow()
  useEffect(() => {
    if (!id || !pos[id]) return
    void rf.setCenter(pos[id].x + 75, pos[id].y + 30, { zoom: Math.max(rf.getZoom(), 0.7), duration: 600 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  return null
}

interface Props {
  concepts: Concept[]; edges: Edge[]; supersedes: Supersede[]
  knowledge: Record<string, KState>
  nowId?: string | null; speakingId?: string | null; followId?: string | null
  activeIds: Set<string>; hotIds: Set<string>; hotEdges: Set<string>; newIds: Set<string>
  selected: Concept | null; analogy: Analogy | null; analogyLoading: boolean
  onNodeClick: (c: Concept) => void; onCloseCard: () => void
}

const REL_COLOR: Record<string, string> = { RELATES: LOOM.relates, BUILDS_ON: TRIGGERS.UPDATES_PRIOR_BELIEF.color, SUPERSEDES: TRIGGERS.LEGACY_SUPERSEDED.color }

/** Conceptual order: "source BUILDS_ON target" means source builds on target, so the foundation is the target. The map is drawn foundation first, so a
 *  BUILDS_ON link is turned round to run from the foundation to the idea that builds on it, and foundations sit on the left. A RELATES link has no direction, so it is drawn from the idea that comes earlier in the talk to the later one. Links to the
 *  legacy things a talk supersedes are left as they are. */
export function conceptualOrder(concepts: Concept[], edges: Edge[]): Edge[] {
  const at = new Map(concepts.map(c => [c.id, c.start_s]))
  return edges.map(e => {
    const flip = e.relation === 'BUILDS_ON' ? true
      : e.relation === 'RELATES' && at.has(e.source) && at.has(e.target) && (at.get(e.source) as number) > (at.get(e.target) as number)
    return flip ? { ...e, source: e.target, target: e.source } : e
  })
}

export default function ConceptGraph2D(p0: Props) {
  const edgesInOrder = useMemo(() => conceptualOrder(p0.concepts, p0.edges), [p0.concepts, p0.edges])
  const p = { ...p0, edges: edgesInOrder }
  // Dependency-free layered layout: columns by BFS depth over directed edges (fallback: level), rows by start time.
  const pos = useMemo(() => {
    const ids = new Set(p.concepts.map(c => c.id))
    const indeg: Record<string, number> = {}; const out: Record<string, string[]> = {}
    p.concepts.forEach(c => { indeg[c.id] = 0; out[c.id] = [] })
    p.edges.forEach(e => { if (ids.has(e.source) && ids.has(e.target) && e.source !== e.target) { out[e.source].push(e.target); indeg[e.target]++ } })
    const depth: Record<string, number> = {}
    const q = p.concepts.filter(c => indeg[c.id] === 0).map(c => c.id)
    q.forEach(id => (depth[id] = 0))
    for (let i = 0; i < q.length; i++) for (const n of out[q[i]]) {
      if (depth[n] === undefined || depth[n] < depth[q[i]] + 1) { if (depth[q[i]] + 1 < 6) depth[n] = depth[q[i]] + 1 }
      if (!q.includes(n) && q.length < 400) q.push(n)
    }
    const cols: Record<number, Concept[]> = {}
    p.concepts.forEach(c => { const d = depth[c.id] ?? Math.max(0, (c.level ?? 1) - 1); (cols[d] ??= []).push(c) })
    const res: Record<string, { x: number; y: number }> = {}
    Object.entries(cols).forEach(([d, list]) => {
      list.sort((a, b) => a.start_s - b.start_s)
      list.forEach((c, i) => { res[c.id] = { x: Number(d) * 230, y: i * 100 + (Number(d) % 2) * 40 } })
    })
    return res
  }, [p.concepts, p.edges])

  const [follow, setFollow] = useState(true)

  const nodes: Node<NData>[] = useMemo(() => p.concepts.map(c => ({
    id: c.id, type: 'concept', position: pos[c.id] ?? { x: 0, y: 0 },
    data: { concept: c, state: p.knowledge[c.id] ?? 'neutral', active: p.activeIds.has(c.id), hot: p.hotIds.has(c.id), now: p.nowId === c.id, speaking: p.speakingId === c.id,
      legacy: p.supersedes.filter(s => s.concept_id === c.id), isNew: p.newIds.has(c.id) },
  })), [p.concepts, pos, p.knowledge, p.activeIds, p.hotIds, p.supersedes, p.newIds, p.nowId, p.speakingId])

  const ids = new Set(p.concepts.map(c => c.id))
  const edges: RFEdge[] = useMemo(() => p.edges.filter(e => ids.has(e.source) && ids.has(e.target)).map(e => {
    const hot = p.hotEdges.has(e.id)
    const live = hot || (p.activeIds.has(e.source) && p.activeIds.has(e.target))
    const col = hot ? LOOM.white : live ? LOOM.accent : REL_COLOR[e.relation] ?? LOOM.relates
    return {
      id: e.id, source: e.source, target: e.target, animated: live || e.relation === 'SUPERSEDES',
      label: e.relation === 'SUPERSEDES' ? 'SUPERSEDES' : undefined,
      labelStyle: { fill: TRIGGERS.LEGACY_SUPERSEDED.color, fontSize: 9, fontWeight: 700 }, labelBgStyle: { fill: LOOM.panel },
      style: { stroke: col, strokeWidth: hot ? 3 : live ? 2.2 : 1.4, strokeDasharray: e.relation === 'RELATES' ? '4 4' : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color: col, width: 14, height: 14 },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [p.edges, p.concepts, p.hotEdges, p.activeIds])

  return (
    <div className="relative w-full h-full">
      <ReactFlow key={p.concepts.length > 0 ? 'g' : 'e'} nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.15, minZoom: 0.8 }}
        onNodeClick={(_, n) => p.onNodeClick((n.data as NData).concept)} nodesDraggable proOptions={{ hideAttribution: true }} minZoom={0.5}>
        <Background color={LOOM.line} gap={22} />
        <Controls showInteractive={false} />
        <Follow id={follow ? p.followId ?? null : null} pos={pos} />
      </ReactFlow>
      <button className={`btn !py-1 !text-[13px] absolute right-3 bottom-3 ${follow ? 'btn-primary' : ''}`} onClick={() => setFollow(f => !f)}
        title="Glide the map to the concept being discussed or spoken">⌖ Follow the talk: {follow ? 'on' : 'off'}</button>
      <div className="absolute z-10 left-14 bottom-3 flex flex-col gap-1 max-w-[calc(100%-280px)] text-xs text-slate-300 pointer-events-none panel px-2.5 py-1.5">
        <p className="text-slate-300" data-testid="map-note">Read left to right: foundations on the left, the ideas that build on them to the right. A solid arrow points from a foundation to what builds on it. A dashed line is a plain link, drawn from the idea that comes up first in the talk. Orange marks something the talk replaces. The order is the model's reading of the talk, so check it against the video.</p>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
        <span><i className="inline-block w-3 border-t border-dashed border-slate-500 align-middle" /> relates</span>
        <span><i className="inline-block w-3 border-t border-cyan2 align-middle" /> builds on</span>
        <span><i className="inline-block w-3 border-t border-warn align-middle" /> supersedes</span>
        <span><s className="text-warn">old name</s> replaced</span>
        {(['CONCEPT', 'TECHNIQUE', 'SERVICE'] as const).map(k => <span key={k} className="inline-flex items-center gap-1"><KindIcon kind={k} size={12} color={LOOM.muted} />{KIND_NAME[k].toLowerCase()}</span>)}
        <span className="text-accent">● now in video</span>
        <span className="text-cyan2">🔊 being spoken</span>
        </div>
      </div>
      {p.selected && (
        <div className="absolute right-3 top-3 w-72 max-h-[calc(100%-280px)] overflow-y-auto panel p-3 pop border-accent/60">
          <div className="flex justify-between items-start gap-2">
            <div><div className="label">Analogy card</div><div className="text-sm font-semibold">{p.selected.label}</div></div>
            <button className="text-slate-300 hover:text-slate-50 text-xs" onClick={p.onCloseCard}>✕</button>
          </div>
          {p.selected.summary && <p className="text-[13px] text-slate-400 mt-1.5">{p.selected.summary}</p>}
          <div className="mt-2 rounded-lg bg-ink-900/80 border border-white/5 p-2">
            {p.analogyLoading ? <span className="text-[13px] text-slate-300" role="status"><span aria-hidden="true" className="inline-block w-3 h-3 mr-1.5 align-[-2px] rounded-full border-2 border-accent border-t-transparent animate-spin motion-reduce:animate-none" />Finding a bridge from what you know…</span>
              : p.analogy ? (<>
                {p.analogy.anchor_label && <div className="text-xs text-known mb-1">≈ like {p.analogy.anchor_label}</div>}
                <p className="text-[14px] leading-snug text-slate-200">{p.analogy.text}</p></>)
              : <span className="text-[13px] text-slate-300">Mark a concept you know to get a personalized analogy.</span>}
          </div>
        </div>
      )}
    </div>
  )
}
