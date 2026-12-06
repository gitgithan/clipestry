import { explain } from '../utils/limits'
import { useEffect, useRef, useState } from 'react'
import { api, unavailable } from '../api'
import type { Concept, DiffResult } from '../types'

interface Props { sessionId: string; concepts: Concept[]; onDelta: (d: DiffResult['graph_delta']) => void; initialA?: string }

export default function ConceptDiffPanel({ sessionId, concepts, onDelta, initialA }: Props) {
  const [a, setA] = useState(initialA ?? ''); const [b, setB] = useState('')
  useEffect(() => { if (initialA) { setA(initialA); setRes(null) } }, [initialA])
  const [res, setRes] = useState<DiffResult | null>(null)
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const [hidden, setHidden] = useState(false)
  const out = useRef<HTMLDivElement>(null)
  const name = (v: string) => concepts.find(c => c.id === v)?.label ?? v
  const resolve = (v: string) => concepts.find(c => c.label.toLowerCase() === v.trim().toLowerCase() || c.id === v.trim())?.id ?? v.trim()

  const run = async () => {
    if (!a.trim() || !b.trim()) return
    setBusy(true); setErr('')
    const r = await api<DiffResult>('/api/concept/diff', { session_id: sessionId, a: resolve(a), b: resolve(b) })
    setBusy(false)
    if (unavailable(r)) { setHidden(true); return }
    if (!r.ok || !r.data) { setErr(explain(r, 'The comparison did not run.')); return }
    setRes(r.data)
    window.setTimeout(() => out.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)   // the result opens below the fold
    if (r.data.graph_delta) onDelta(r.data.graph_delta)
  }
  if (hidden) return null
  return (
    <section className="flex flex-col">
      <p className="text-[13px] text-slate-300 mb-2 max-w-[75ch]">Pick two ideas from this talk to see what they share, how they differ and the trade-offs.</p>
      <div className="grid grid-cols-[1fr_auto_1fr_auto] gap-2 items-center">
        <select className="input" aria-label="First idea" value={a} onChange={e => { setA(e.target.value); setRes(null) }}><option value="">Choose an idea…</option>{[...concepts].sort((x, y) => x.label.localeCompare(y.label)).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <span className="text-slate-400 text-xs">vs</span>
        <select className="input" aria-label="Second idea" value={b} onChange={e => { setB(e.target.value); setRes(null) }}><option value="">Compare with…</option>{[...concepts].sort((x, y) => x.label.localeCompare(y.label)).filter(c => c.id !== a).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <button className="btn btn-primary" disabled={busy || !a || !b} onClick={run}>{busy ? 'Comparing…' : 'Compare'}</button>
      </div>
      {err && <p className="text-xs text-warn mt-1">{err}</p>}
      <div className="mt-2 space-y-2 text-[13px]">
        {res && (<div ref={out} className="pop space-y-2 scroll-mt-3">
          <div><div className="label text-known">Shared foundation</div><p className="text-slate-300 leading-snug">{res.shared_foundation}</p></div>
          <div><div className="label text-accent">Key differences</div>
            <div className="mt-1 rounded-lg overflow-hidden border border-white/5">
              <div className="grid grid-cols-[80px_1fr_1fr] gap-2 px-2 py-1 bg-ink-900 text-[13px] font-semibold text-slate-100"><span /><span>{name(a)}</span><span>{name(b)}</span></div>
              {(res.differences ?? []).map((d, i) => (
                <div key={i} className="grid grid-cols-[80px_1fr_1fr] gap-2 px-2 py-1 odd:bg-ink-900/60">
                  <b className="text-slate-400">{d.aspect}</b><span>{d.a}</span><span>{d.b}</span></div>))}
            </div></div>
          <div><div className="label text-want">Trade-offs</div>
            <ul className="list-disc ml-4 text-slate-300 max-w-[70ch]">{(res.tradeoffs ?? []).map((t, i) => <li key={i}>{t}</li>)}</ul></div>
          {(res.graph_delta?.add_nodes?.length ?? 0) > 0 && <p className="text-slate-400">Added {res.graph_delta.add_nodes.length} related idea{res.graph_delta.add_nodes.length === 1 ? '' : 's'} to the full map (dashed outline; press M).</p>}
        </div>)}
      </div>
    </section>
  )
}
