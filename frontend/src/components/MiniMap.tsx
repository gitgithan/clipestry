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
  const left = side(center ? edges.filter(e => e.target === center.id).map(e => e.source) : [])
  const right = side(center ? edges.filter(e => e.source === center.id).map(e => e.target) : [])
  const node = (c: Concept) => {
    const st = knowledge[c.id]
    return (
      <button key={c.id} onClick={() => onPick(c)} title={`${c.label}: click to jump here`}
        className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md border bg-ink-700 text-[12px] font-semibold leading-tight text-left hover:border-accent ${st === 'known' ? 'border-known text-known' : st === 'want' ? 'border-want text-want' : 'border-white/15 text-slate-200'}`}>
        <KindIcon kind={c.kind} size={13} /><span className="line-clamp-2">{c.label}</span>
      </button>)
  }
  const col = (s: { shown: Concept[]; more: number }, empty: string) => (
    <div className="flex flex-col gap-1.5 justify-center min-h-[80px]">
      {s.shown.map(node)}
      {s.more > 0 && <button onClick={onFull} className="px-2 py-1 rounded-md border border-dashed border-white/20 text-[12px] font-semibold text-slate-300 hover:text-slate-100">+{s.more} more</button>}
      {s.shown.length === 0 && <span className="text-[12px] text-slate-400 text-center">{empty}</span>}
    </div>)
  const wire = (n: number, flip: boolean) => {
    const ys = n === 1 ? [40] : n >= 2 ? [20, 60] : []
    return (
      <svg width="18" height="80" viewBox="0 0 18 80" aria-hidden="true" className="self-center">
        {ys.map(y => <path key={y} d={flip ? `M0 40 C 10 40, 8 ${y}, 18 ${y}` : `M0 ${y} C 10 ${y}, 8 40, 18 40`} stroke="#6b7585" strokeWidth="1.5" fill="none" />)}
      </svg>)
  }
  return (
    <section className="panel px-3.5 pt-2.5 pb-3 shrink-0">
      <div className="flex items-center gap-2.5">
        <h2 className="text-[14px] font-bold">Map around this idea</h2><span className="flex-1" />
        <button className="flex items-center gap-1.5 text-xs font-semibold text-slate-300" onClick={() => onFollow(!follow)} title="Follow the talk: recentre on whatever is being discussed">
          <span className={`w-[26px] h-[15px] rounded-full relative transition ${follow ? 'bg-accent' : 'bg-white/20'}`}><i className={`absolute top-[2px] w-[11px] h-[11px] rounded-full bg-white transition-all ${follow ? 'right-[2px]' : 'left-[2px]'}`} /></span>Follow the talk</button>
        <button className="text-xs font-semibold text-accent hover:underline" onClick={onFull}>Full map <kbd className="px-1 rounded bg-white/10 border border-white/20 font-mono">M</kbd></button>
      </div>
      {center ? (<>
        <div className="grid grid-cols-[minmax(0,1fr)_18px_minmax(0,1.1fr)_18px_minmax(0,1fr)] mt-1.5 text-[11px] font-bold tracking-[0.08em] text-slate-300">
          <span>BUILDS ON</span><span /><span /><span /><span className="text-right">LEADS TO</span></div>
        <div className="grid grid-cols-[minmax(0,1fr)_18px_minmax(0,1.1fr)_18px_minmax(0,1fr)] items-center">
          {col(left, 'nothing earlier')}
          {wire(left.shown.length + (left.more ? 1 : 0), false)}
          <div className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-ink-700/95 border-2 border-accent shadow-[0_0_0_4px_rgba(91,155,255,.22)] text-[13px] font-bold leading-tight text-slate-100">
            <KindIcon kind={center.kind} size={14} color="#5b9bff" /><span className="line-clamp-3">{center.label}</span></div>
          {wire(right.shown.length + (right.more ? 1 : 0), true)}
          {col(right, 'nothing later')}
        </div>
      </>) : <p className="text-[13px] text-slate-300 mt-2">Shows the current idea with what it builds on and leads to.</p>}
    </section>)
}
