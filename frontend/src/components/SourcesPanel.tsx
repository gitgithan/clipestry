import type { Graph } from '../types'

const KIND: Record<string, { label: string; cls: string }> = {
  RESEARCH_PAPER: { label: 'paper', cls: 'bg-violet-500/20 text-violet-300' },
  ENGINEERING_BLOG: { label: 'blog', cls: 'bg-cyan-500/20 text-cyan-300' },
  OSS_PROJECT: { label: 'open source', cls: 'bg-emerald-500/20 text-emerald-300' },
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Lists everything the timeline only shows as thin markers: where each idea came from, and what the talk replaces. */
export default function SourcesPanel({ graph, onSeek }: { graph: Graph; onSeek: (s: number, conceptId?: string) => void }) {
  const label = (id: string) => graph.concepts.find(c => c.id === id)?.label ?? id
  const lin = [...graph.lineage].sort((a, b) => a.at_s - b.at_s)
  const sup = [...graph.supersedes].sort((a, b) => a.at_s - b.at_s)
  return (
    <div className="panel p-3 space-y-3">
      {(graph.match || (graph.notes?.length ?? 0) > 0) && (
        <details className="text-[11px] text-slate-400">
          <summary className="cursor-pointer text-[10px] uppercase tracking-widest text-slate-500">How this talk was chosen{graph.match ? ` · match ${Math.round(graph.match.score * (graph.match.score <= 1 ? 100 : 1))}%` : ''}</summary>
          <ul className="list-disc ml-4 mt-1.5 space-y-0.5">
            {(graph.match?.reasons ?? []).map((r, i) => <li key={'r' + i}>{r}</li>)}
            {(graph.notes ?? []).map((n, i) => <li key={'n' + i} className="text-slate-500">{n}</li>)}
          </ul>
        </details>)}
      <div>
        <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-1.5">Where the ideas came from · {lin.length}</div>
        {lin.length === 0 && <p className="text-[11px] text-slate-500">No earlier papers, blogs or projects found for this talk.</p>}
        <ul className="space-y-1.5">
          {lin.map(l => {
            const k = KIND[l.kind] ?? { label: l.kind.toLowerCase(), cls: 'bg-slate-500/20 text-slate-300' }
            return (
              <li key={l.id} className="text-[12px] leading-snug">
                <span className={`text-[10px] px-1.5 py-0.5 rounded mr-1.5 ${k.cls}`}>{k.label}</span>
                {l.url && /^https?:\/\//i.test(l.url) ? <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">{l.title}</a> : <span className="text-slate-200">{l.title}</span>}
                {l.year ? <span className="text-slate-500"> ({l.year})</span> : null}
                <div className="text-[11px] text-slate-500 ml-1">behind <b className="text-slate-300 font-medium">{label(l.concept_id)}</b> ·{' '}
                  <button className="text-accent hover:underline" onClick={() => onSeek(l.at_s, l.concept_id)}>jump to {mmss(l.at_s)}</button></div>
              </li>)
          })}
        </ul>
        {lin.length > 0 && <p className="text-[10px] text-slate-600 mt-1.5">Found by Gemini with Google Search grounding; links are not independently verified.</p>}
      </div>
      <div>
        <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-1.5">What this talk replaces · {sup.length}</div>
        {sup.length === 0 && <p className="text-[11px] text-slate-500">Nothing marked as superseded.</p>}
        <ul className="space-y-1.5">
          {sup.map(s => (
            <li key={s.id} className="text-[12px] leading-snug">
              <span className="text-[10px] px-1.5 py-0.5 rounded mr-1.5 bg-rose-500/20 text-rose-300">replaces</span>
              <span className="text-slate-200">{s.legacy_label}</span>
              <span className="text-slate-500"> → </span><b className="text-slate-300 font-medium">{label(s.concept_id)}</b>
              {s.note ? <div className="text-[11px] text-slate-500 ml-1">{s.note}</div> : null}
              <button className="text-[11px] text-accent hover:underline ml-1" onClick={() => onSeek(s.at_s, s.concept_id)}>jump to {mmss(s.at_s)}</button>
            </li>))}
        </ul>
        {sup.length > 0 && <p className="text-[10px] text-slate-600 mt-1.5">Model judgement from the video; no source quote is attached yet.</p>}
      </div>
    </div>
  )
}
