import type { Concept, Edge, KState } from '../types'
import { KindIcon } from '../utils/kinds'

interface Props {
  concepts: Concept[]; edges: Edge[]; knowledge: Record<string, KState>; center: Concept | null
  follow: boolean; onFollow: (f: boolean) => void; onPick: (c: Concept) => void; onFull: () => void
}
const MAX = 2  // per side: few enough that lines never cross and labels stay readable without zoom

/** Map around the current idea: what it builds on (left) and what it leads to (right), at most 2 each. */
export default function MiniMap({ concepts, edges, knowledge, center, follow, onFollow, onPick, onFull }: Props) {
  const byId = new Map(concepts.map(c => [c.id, c]))
  const rank = (c: Concept) => (knowledge[c.id] === 'want' ? 0 : knowledge[c.id] === 'known' ? 1 : 2) * 1e6 + Math.abs(c.start_s - (center?.start_s ?? 0))
  const side = (ids: string[]) => {
    const list = [...new Set(ids)].map(id => byId.get(id)).filter((c): c is Concept => !!c && c.id !== center?.id).sort((a, b) => rank(a) - rank(b))
    return { shown: list.slice(0, MAX), more: Math.max(0, list.length - MAX) }
  }
  // Conceptual order, the same as the full map: "source BUILDS_ON target" means source builds on target, so the target is the foundation. A plain RELATES
  // link has no direction, so it goes by when the idea comes up in the talk.
  const mine = center ? edges.filter(e => (e.source === center.id || e.target === center.id) && e.source !== e.target) : []
  const at = (id: string) => byId.get(id)?.start_s ?? 0
  const before: string[] = [], after: string[] = []
  for (const e of mine) {
    const other = e.source === center!.id ? e.target : e.source
    if (e.relation === 'BUILDS_ON') (e.source === center!.id ? before : after).push(other)
    else if (e.relation === 'RELATES') (at(other) < center!.start_s ? before : after).push(other)
  }
  const left = side(before)
  const right = side(after)
  const node = (c: Concept) => {
    const st = knowledge[c.id]
    return (
      <button key={c.id} onClick={() => onPick(c)} title={`${c.label}: click to jump here`}
        className={`min-w-0 max-w-[50%] flex items-center gap-1.5 px-2 py-1 rounded-md border bg-ink-700 text-[12px] font-semibold tracking-normal leading-tight text-left hover:border-accent ${st === 'known' ? 'border-known text-known' : st === 'want' ? 'border-want text-want' : 'border-white/15 text-slate-200'}`}>
        <KindIcon kind={c.kind} size={13} /><span className="truncate">{c.label}</span>
      </button>)
  }
  const chips = (s: { shown: Concept[]; more: number }, empty: string) => (
    <div className="flex items-center gap-1.5 min-w-0">
      {s.shown.map(node)}
      {s.more > 0 && <button onClick={onFull} className="shrink-0 px-1.5 py-1 rounded-md border border-dashed border-white/20 text-[12px] font-semibold text-slate-300 hover:text-slate-100" title="See them on the full map">+{s.more}</button>}
      {s.shown.length === 0 && <span className="text-[12px] text-slate-400">{empty}</span>}
    </div>)
  return (
    <section className="panel px-3 py-2 shrink-0" aria-label="Around this idea">
      <div className="flex items-center gap-2.5">
        <h2 className="text-[13px] font-bold">Around this idea</h2><span className="flex-1" />
        <button className="flex items-center gap-1.5 text-xs font-semibold text-slate-300" onClick={() => onFollow(!follow)} title="Follow the talk: recentre on whatever is being discussed">
          <span className={`w-[26px] h-[15px] rounded-full relative transition ${follow ? 'bg-accent' : 'bg-white/20'}`}><i className={`absolute top-[2px] w-[11px] h-[11px] rounded-full bg-white transition-all ${follow ? 'right-[2px]' : 'left-[2px]'}`} /></span>Follow the talk</button>
        <button className="text-xs font-semibold text-accent hover:underline" onClick={onFull}>Full map <kbd className="px-1 rounded bg-white/10 border border-white/20 font-mono">M</kbd></button>
      </div>
      {center ? (
        <div className="grid grid-cols-[66px_minmax(0,1fr)] gap-x-2 gap-y-1 mt-1.5 items-center text-[11px] font-bold tracking-[0.06em] text-slate-300">
          <span>BUILDS ON</span>{chips(left, 'nothing earlier')}
          <span>LEADS TO</span>{chips(right, 'nothing later')}
        </div>
      ) : <p className="text-[13px] text-slate-300 mt-1">What the current idea builds on and leads to.</p>}
    </section>)
}
