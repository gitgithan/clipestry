import type { ReactNode } from 'react'
import type { Graph } from '../types'
import { mmss } from '../utils/format'
import { LOOM } from '../theme'
import { TRIGGERS } from '../utils/triggers'

// Told apart by fill first: Paper solid, Blog outlined, Code dark.
const DOC = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={LOOM.ground} strokeWidth="2.1" strokeLinejoin="round" aria-hidden="true"><path d="M6 2.5h8l4 4v15H6z" /><path d="M9 11h6M9 14.5h6M9 18h4" /></svg>
const FEED = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={TRIGGERS.UPDATES_PRIOR_BELIEF.color} strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14" /><circle cx="6" cy="18" r="1.6" fill={TRIGGERS.UPDATES_PRIOR_BELIEF.color} /></svg>
const KIND: Record<string, { label: string; tile: string; icon: ReactNode }> = {
  RESEARCH_PAPER: { label: 'Paper', tile: 'bg-cyan2', icon: DOC },
  ENGINEERING_BLOG: { label: 'Blog', tile: 'bg-ink-950 border-2 border-cyan2', icon: FEED },
  OSS_PROJECT: { label: 'Code', tile: 'bg-slate-100', icon: <span className="font-mono text-[11px] font-bold text-ink-950">&lt;/&gt;</span> },
}

/** Lists everything the timeline only shows as thin markers: where each idea came from, and what the talk replaces. */
export default function SourcesPanel({ graph, onSeek }: { graph: Graph; onSeek: (s: number, conceptId?: string) => void }) {
  const label = (id: string) => graph.concepts.find(c => c.id === id)?.label ?? id
  const lin = [...graph.lineage].sort((a, b) => a.at_s - b.at_s)
  const sup = [...graph.supersedes].sort((a, b) => a.at_s - b.at_s)
  return (
    <div className="space-y-3">
      {(graph.match || (graph.notes?.length ?? 0) > 0) && (
        <details className="text-[13px] text-slate-400">
          <summary className="cursor-pointer text-[13px] text-slate-200 hover:text-slate-50">Why this video was matched to the talk{graph.match ? ` · match ${Math.round(graph.match.score * (graph.match.score <= 1 ? 100 : 1))}%` : ''}</summary>
          <ul className="list-disc ml-4 mt-1.5 space-y-0.5 max-w-[70ch]">
            {(graph.match?.reasons ?? []).map((r, i) => <li key={'r' + i}>{r}</li>)}
            {(graph.notes ?? []).map((n, i) => <li key={'n' + i} className="text-slate-300">{n}</li>)}
          </ul>
        </details>)}
      <div>
        <div className="text-xs uppercase tracking-widest text-slate-300 mb-1.5">Where the ideas came from · {lin.length}</div>
        {lin.length === 0 && <p className="text-[13px] text-slate-300">No earlier papers, blogs or projects found for this talk.</p>}
        <ul className="space-y-1.5">
          {lin.map(l => {
            const k = KIND[l.kind] ?? { label: l.kind.toLowerCase(), tile: 'bg-black/10', icon: <span /> }
            return (
              <li key={l.id} className="text-[14px] leading-snug grid grid-cols-[30px_minmax(0,1fr)] gap-x-2.5 items-start">
                <span className={`w-[30px] h-[30px] rounded-md grid place-items-center row-span-2 box-border ${k.tile}`} title={k.label}>{k.icon}</span>
                <span><b className="text-xs font-bold text-slate-300 mr-1.5">{k.label}{l.year ? ` · ${l.year}` : ''}</b>
                {l.url && /^https?:\/\//i.test(l.url) ? <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">{l.title}</a> : <span className="text-slate-200">{l.title}</span>}</span>
                <div className="text-[13px] text-slate-300">behind <b className="text-slate-300 font-medium">{label(l.concept_id)}</b> ·{' '}
                  <button className="text-accent hover:underline" onClick={() => onSeek(l.at_s, l.concept_id)}>jump to {mmss(l.at_s)}</button></div>
              </li>)
          })}
        </ul>
        {lin.length > 0 && <p className="text-xs text-slate-400 mt-1.5">Found by Gemini with Google Search grounding; links are not independently verified.</p>}
      </div>
      <div>
        <div className="text-xs uppercase tracking-widest text-slate-300 mb-1.5">What this talk replaces · {sup.length}</div>
        {sup.length === 0 && <p className="text-[13px] text-slate-300">Nothing marked as superseded.</p>}
        <ul className="space-y-1.5">
          {sup.map(s => (
            <li key={s.id} className="text-[14px] leading-snug">
              <span className="text-xs font-bold px-1.5 py-0.5 rounded mr-1.5 border border-dashed border-warn bg-warn/10 text-warn">replaces</span>
              <span className="text-slate-200">{s.legacy_label}</span>
              <span className="text-slate-300"> → </span><b className="text-slate-300 font-medium">{label(s.concept_id)}</b>
              {s.note ? <div className="text-[13px] text-slate-300 ml-1">{s.note}</div> : null}
              <button className="text-[13px] text-accent hover:underline ml-1" onClick={() => onSeek(s.at_s, s.concept_id)}>jump to {mmss(s.at_s)}</button>
            </li>))}
        </ul>
        {sup.length > 0 && <p className="text-xs text-slate-400 mt-1.5">Model judgement from the video; no source quote is attached yet.</p>}
      </div>
    </div>
  )
}
