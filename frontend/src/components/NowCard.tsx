import type { Analogy, Concept, Graph, KState } from '../types'
import { KIND_NAME, KindIcon, kindOf, mmss } from '../utils/kinds'

interface Props {
  graph: Graph; concept: Concept | null; knowledge: Record<string, KState>
  analogy: Analogy | null; analogyLoading: boolean
  onPick: (c: Concept) => void; onExplain: (c: Concept) => void; onCompare?: (c: Concept) => void
}

/** What the talk is discussing right now: type, summary, what it replaces, and an analogy in the user's terms. */
export default function NowCard({ graph, concept: c, knowledge, analogy, analogyLoading, onPick, onExplain, onCompare }: Props) {
  if (!c) return (
    <section className="panel p-4 border-t-[3px] !border-t-accent">
      <div className="label">Now discussing</div>
      <p className="text-[14px] text-slate-300 mt-2 leading-snug">Press play. The idea being discussed shows here, with what it replaces and an analogy to what you already know.</p>
    </section>)
  const order = [...graph.concepts].sort((a, b) => a.start_s - b.start_s)
  const i = order.findIndex(x => x.id === c.id)
  const prev = i > 0 ? order[i - 1] : null, next = i >= 0 && i < order.length - 1 ? order[i + 1] : null
  const sup = graph.supersedes.find(s => s.concept_id === c.id)
  const st = knowledge[c.id]
  const mine = analogy && analogy.concept_id === c.id ? analogy : null
  return (
    <section className="panel p-4 border-t-[3px] !border-t-accent shrink-0">
      <div className="flex items-center gap-2 text-xs text-slate-300 min-w-0">
        {prev && <button className="truncate max-w-[30%] hover:text-slate-100" title={`Previous: ${prev.label}`} onClick={() => onPick(prev)}>‹ {prev.label}</button>}
        <b className="text-accent tracking-[0.08em] shrink-0">NOW DISCUSSING</b>
        {next && <button className="truncate max-w-[30%] hover:text-slate-100 ml-auto" title={`Next: ${next.label}`} onClick={() => onPick(next)}>{next.label} ›</button>}
      </div>
      <div className="flex gap-3 items-center mt-2">
        <div className="w-[72px] h-[50px] shrink-0 rounded-lg bg-accent/10 border border-accent/20 grid place-items-center text-accent"><KindIcon kind={c.kind} size={24} stroke={1.8} /></div>
        <div className="min-w-0">
          <div className="text-[11px] font-bold tracking-[0.08em] text-accent flex items-center gap-2">{KIND_NAME[kindOf(c.kind)].toUpperCase()} · {mmss(c.start_s)}
            {st === 'known' && <span className="text-known">✓ YOU KNOW</span>}{st === 'want' && <span className="text-want">★ YOU WANTED</span>}</div>
          <h2 className="text-[19px] font-bold leading-tight tracking-tight">{c.label}</h2>
          {c.summary && <p className="text-[13.5px] text-slate-300 leading-snug mt-0.5 line-clamp-2">{c.summary}</p>}
        </div>
      </div>
      {sup && (
        <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)_20px_minmax(0,1fr)] items-center gap-1.5 text-[13px] font-semibold">
          <span className="px-2.5 py-1.5 rounded-md border border-dashed border-warn bg-warn/10 text-warn" title={sup.note}><span className="block text-[11px] tracking-[0.08em]">BEFORE</span><span className="line-clamp-1">{sup.legacy_label}</span></span>
          <svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true"><path d="M2 7h14M11 2l5 5-5 5" stroke="#aab4c2" strokeWidth="2" fill="none" /></svg>
          <span className="px-2.5 py-1.5 rounded-md border border-accent bg-accent/10 text-accent"><span className="block text-[11px] tracking-[0.08em]">NOW</span><span className="line-clamp-1">{c.label}</span></span>
        </div>)}
      <div className="mt-2.5 rounded-lg bg-ink-950/50 border border-white/5 px-3 py-2 text-[13px] leading-snug">
        {mine && !mine.anchor_label ? <span className="text-slate-300">Tell us about you in “Your topics”, or mark a topic you know (✓), to get this explained in your terms.</span>
          : mine ? <><b className="text-known">In your terms{mine.anchor_label && mine.anchor_label !== 'your work' ? `, like ${mine.anchor_label}` : ''}:</b> {mine.text}</>
          : analogyLoading ? <span className="text-slate-300">Finding a bridge from what you know…</span>
          : <button className="text-accent font-semibold hover:underline" onClick={() => onExplain(c)}>Explain this in terms I know →</button>}
      </div>
      {onCompare && <button className="mt-1.5 text-[13px] text-slate-300 hover:text-slate-50 font-semibold" onClick={() => onCompare(c)}>⇄ Compare with another idea</button>}
    </section>)
}
