import { useState } from 'react'
import { api, unavailable } from '../api'
import type { Concept, DiffResult } from '../types'

interface Props { sessionId: string; concepts: Concept[]; onDelta: (d: DiffResult['graph_delta']) => void }

export default function ConceptDiffPanel({ sessionId, concepts, onDelta }: Props) {
  const [a, setA] = useState(''); const [b, setB] = useState('')
  const [res, setRes] = useState<DiffResult | null>(null)
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const [hidden, setHidden] = useState(false)
  const [card, setCard] = useState<string | null>(null)
  const [visOff, setVisOff] = useState(false)
  const resolve = (v: string) => concepts.find(c => c.label.toLowerCase() === v.trim().toLowerCase() || c.id === v.trim())?.id ?? v.trim()

  const run = async () => {
    if (!a.trim() || !b.trim()) return
    setBusy(true); setErr('')
    const r = await api<DiffResult>('/api/concept/diff', { session_id: sessionId, a: resolve(a), b: resolve(b) })
    setBusy(false)
    if (unavailable(r)) { setHidden(true); return }
    if (!r.ok || !r.data) { setErr('Diff failed — try again'); return }
    setRes(r.data); setCard(null)
    if (!visOff) {
      const v = await api<{ url: string }>('/api/visual-card', { session_id: sessionId, kind: 'diff', ref: `${resolve(a)}|${resolve(b)}` })
      if (unavailable(v)) setVisOff(true); else if (v.ok && v.data?.url) setCard(v.data.url)
    }
    if (r.data.graph_delta) onDelta(r.data.graph_delta)
  }
  if (hidden) return null
  return (
    <section className="panel p-3 flex flex-col min-h-0 h-full">
      <span className="label mb-2 flex items-center gap-2"><i className="not-italic w-5 h-5 rounded-full bg-accent text-ink-950 grid place-items-center text-xs font-bold">6</i>Compare two concepts <span className="normal-case tracking-normal font-normal text-slate-300">(optional)</span></span>
      <datalist id="concept-list">{concepts.map(c => <option key={c.id} value={c.label} />)}</datalist>
      <div className="grid grid-cols-[1fr_auto_1fr_auto] gap-2 items-center">
        <input list="concept-list" className="input" placeholder="Concept A" value={a} onChange={e => setA(e.target.value)} />
        <span className="text-slate-400 text-xs">vs</span>
        <input list="concept-list" className="input" placeholder="Concept B" value={b} onChange={e => setB(e.target.value)} />
        <button className="btn btn-primary" disabled={busy || !a || !b} onClick={run}>{busy ? '…' : 'Diff'}</button>
      </div>
      {err && <p className="text-xs text-warn mt-1">{err}</p>}
      <div className="flex-1 min-h-0 overflow-y-auto mt-2 space-y-2 pr-1 text-[11.5px]">
        {res && (<div className="pop space-y-2">
          <div><div className="label text-known">Shared foundation</div><p className="text-slate-300 leading-snug">{res.shared_foundation}</p></div>
          <div><div className="label text-accent">Key differences</div>
            <div className="mt-1 rounded-lg overflow-hidden border border-white/5">
              {(res.differences ?? []).map((d, i) => (
                <div key={i} className="grid grid-cols-[80px_1fr_1fr] gap-2 px-2 py-1 odd:bg-ink-900/60">
                  <b className="text-slate-400">{d.aspect}</b><span>{d.a}</span><span>{d.b}</span></div>))}
            </div></div>
          <div><div className="label text-want">Trade-offs</div>
            <ul className="list-disc ml-4 text-slate-300">{(res.tradeoffs ?? []).map((t, i) => <li key={i}>{t}</li>)}</ul></div>
          <div><div className="label text-cyan2">Graph delta</div>
            <p className="text-slate-400">+{res.graph_delta?.add_nodes?.length ?? 0} nodes, +{res.graph_delta?.add_edges?.length ?? 0} edges applied to the live graph (dashed outline).</p></div>
          {card && <img src={card} alt="Diff visual card" className="w-full rounded-lg border border-white/10" onError={() => setCard(null)} />}
          {res.source && <div className="text-xs text-slate-400">source: {res.source}</div>}
        </div>)}
      </div>
    </section>
  )
}
