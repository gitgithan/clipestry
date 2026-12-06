import { useEffect, useMemo, useRef, useState } from 'react'
import { ReactFlow, Background, Controls, Handle, Position, type Node, type Edge as RFEdge, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { api, unavailable } from '../api'
import type { CmpDensity, CompareResult, Concept, LangPair } from '../types'
import { playCue } from '../utils/soundCues'

const DEFAULT_EN = 'Q4zmoZfJdEs'
const LANGS = [{ id: 'zh', name: '中文', speech: 'zh-CN' }, { id: 'ja', name: '日本語', speech: 'ja-JP' }]
const C_SHARED = '#4cc777', C_A = '#5b9bff', C_B = '#f0a43a'
const STATUS = ['Fetching both videos by URL…', 'Gemini is watching the English video…', 'Gemini is watching the other-language video…',
  'Reading slides and counting words…', 'Aligning concepts across languages…', 'Comparing case studies and framing…', 'Almost there — writing takeaways…']
const REL_NAME: Record<string, string> = { DUB: 'Dubbed version', OFFICIAL_LOCAL: 'Official local-language talk', RECAP: 'Recap in another language', SAME_EVENT: 'Same event' }
const REL_STYLE: Record<string, string> = {
  DUB: 'border-cyan2/50 text-cyan2 bg-cyan2/10', OFFICIAL_LOCAL: 'border-known/50 text-known bg-known/10',
  RECAP: 'border-want/50 text-want bg-want/10', SAME_EVENT: 'border-accent/50 text-accent bg-accent/10',
}
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Probe once: true if the P4 backend routes exist (a bare POST yields 422/400, absent routes give 404/405/501). */
export async function probeCompare(): Promise<boolean> {
  const r = await api('/api/pairs/find', {})
  return !unavailable(r)
}

interface VHandle { seek: (s: number) => void }
function Embed({ vid, label, color, handle }: { vid: string; label: string; color: string; handle: (h: VHandle | null) => void }) {
  const ref = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    handle({ seek: s => {
      const w = ref.current?.contentWindow; if (!w) return
      const send = (func: string, args: unknown[]) => w.postMessage(JSON.stringify({ event: 'command', func, args }), '*')
      send('seekTo', [s, true]); send('playVideo', [])
    } })
    return () => handle(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vid])
  return (
    <div className="min-w-0">
      <div className="label mb-1" style={{ color }}>{label}</div>
      <div className="aspect-video rounded-lg overflow-hidden border border-white/10 bg-black">
        <iframe ref={ref} key={vid} className="w-full h-full" title={label}
          src={`https://www.youtube.com/embed/${encodeURIComponent(vid)}?enablejsapi=1&rel=0&modestbranding=1&playsinline=1`}
          allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
      </div>
    </div>
  )
}

function Bars({ title, unit, a, b, max, bl }: { title: string; unit: string; a: number; b: number; max: number; bl?: string }) {
  const w = (v: number) => `${Math.max(2, Math.min(100, (v / (max || 1)) * 100))}%`
  const row = (v: number, col: string, tag: string) => (
    <div className="flex items-center gap-2">
      <span className="w-6 text-[13px] font-mono text-slate-300">{tag}</span>
      <div className="flex-1 h-3 rounded bg-ink-900/80 overflow-hidden"><div className="h-full rounded transition-all duration-700" style={{ width: w(v), background: col }} /></div>
      <span className="w-16 text-right text-[13px] font-mono text-slate-300">{Number.isFinite(v) ? Math.round(v * 10) / 10 : '—'}{unit}</span>
    </div>)
  return <div className="space-y-1"><div className="text-[13px] text-slate-400">{title}</div>{row(a, C_A, 'EN')}{row(b, C_B, bl ?? 'ALT')}</div>
}

interface NData extends Record<string, unknown> { concept: Concept; side: 'shared' | 'a' | 'b'; alt?: string; lang?: string }
function CNode({ data }: NodeProps<Node<NData>>) {
  const col = data.side === 'shared' ? C_SHARED : data.side === 'a' ? C_A : C_B
  return (
    <div className="w-[170px] rounded-xl border bg-ink-700/95 px-3 py-2 cursor-pointer hover:brightness-125" style={{ borderColor: col + 'aa' }}>
      <Handle type="target" position={Position.Left} className="!bg-slate-500 !w-1.5 !h-1.5 !border-0" />
      <div className="text-[13px] uppercase tracking-wider" style={{ color: col }}>{data.side === 'shared' ? 'shared' : data.side === 'a' ? 'EN only' : `${data.lang ?? 'other'} only`} · {fmt(data.concept.start_s)}</div>
      <div className="text-[14px] font-semibold leading-tight mt-0.5 text-slate-100">{data.concept.label}</div>
      {data.alt && <div className="text-[13px] leading-tight text-slate-400 mt-0.5">{data.alt}</div>}
      <Handle type="source" position={Position.Right} className="!bg-slate-500 !w-1.5 !h-1.5 !border-0" />
    </div>
  )
}
const nodeTypes = { c: CNode }

export default function LangComparePanel({ defaultVideoId, defaultTitle, onUnavailable }: { defaultVideoId?: string; defaultTitle?: string; onUnavailable: () => void }) {
  const [lang, setLang] = useState('zh')
  const enId = defaultVideoId || DEFAULT_EN
  const [pairs, setPairs] = useState<LangPair[] | null>(null)
  const [pairSource, setPairSource] = useState(''); const [pairNotes, setPairNotes] = useState<string[]>([])
  const [finding, setFinding] = useState(false)
  const [err, setErr] = useState('')
  const [comparing, setComparing] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [res, setRes] = useState<CompareResult | null>(null)
  const [narrating, setNarrating] = useState(false)
  const reqId = useRef(0)  // cancel-safe: stale responses are ignored
  const vA = useRef<VHandle | null>(null), vB = useRef<VHandle | null>(null)
  const audioEl = useRef<HTMLAudioElement | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; reqId.current++; audioEl.current?.pause(); window.speechSynthesis?.cancel() } }, [])

  useEffect(() => {
    if (comparing === null) return
    const t0 = Date.now(); setElapsed(0)
    const h = window.setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 500)
    return () => clearInterval(h)
  }, [comparing])

  const find = async () => {
    const id = ++reqId.current
    setFinding(true); setErr(''); setPairs(null); setRes(null); setComparing(null)
    const r = await api<{ pairs: LangPair[]; source: string; notes: string[] }>('/api/pairs/find', { video_id: enId, languages: [lang] })
    if (!alive.current || id !== reqId.current) return
    setFinding(false)
    if (unavailable(r)) { onUnavailable(); return }
    if (!r.ok || !r.data) { setErr(`Pair search failed (${r.status || 'network'})`); return }
    setPairs((r.data.pairs ?? []).filter(p => p.lang === lang || !p.lang)); setPairSource(r.data.source ?? ''); setPairNotes(r.data.notes ?? [])
  }
  const compare = async (p: LangPair) => {
    const id = ++reqId.current
    setComparing(p.video_id); setErr(''); setRes(null)
    const r = await api<CompareResult>('/api/compare', { a_video_id: enId, b_video_id: p.video_id, a_lang: 'en', b_lang: p.lang || lang, window_s: 900 })
    if (!alive.current || id !== reqId.current) return
    setComparing(null)
    if (unavailable(r)) { onUnavailable(); return }
    if (!r.ok || !r.data) { setErr(`Compare failed (${r.status || 'network'}). Try again.`); return }
    setRes(r.data); playCue('WANT_TO_LEARN_HIT')
  }
  const cancel = () => { reqId.current++; setComparing(null); setFinding(false) }

  const seekBoth = (aS?: number, bS?: number) => { if (aS != null) vA.current?.seek(aS); if (bS != null) vB.current?.seek(bS) }

  const narrate = async () => {
    if (!res) return
    const text = res.takeaways.join(' ')
    setNarrating(true); playCue('REINFORCES_KNOWN'); audioEl.current?.pause(); window.speechSynthesis?.cancel()
    const local = () => {
      if (!('speechSynthesis' in window)) { setNarrating(false); return }
      const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'
      const vs = window.speechSynthesis.getVoices()
      const v = vs.find(x => x.lang === 'en-US') ?? vs.find(x => x.lang.startsWith('en'))
      if (v) u.voice = v
      u.onend = u.onerror = () => setNarrating(false)
      window.speechSynthesis.speak(u)
    }
    const r = await api<{ audio_url: string | null; text: string; lang: string }>('/api/narrate', { session_id: res.a.video_id, text, lang: 'en-US' })
    if (r.ok && r.data?.audio_url) {
      const a = new Audio(r.data.audio_url); audioEl.current = a; a.onended = () => setNarrating(false)
      a.play().catch(local); return
    }
    local()
  }

  // concept graph
  const graph = useMemo(() => {
    if (!res) return { nodes: [] as Node<NData>[], edges: [] as RFEdge[] }
    const aMap = new Map(res.a.concepts.map(c => [c.id, c])), bMap = new Map(res.b.concepts.map(c => [c.id, c]))
    const nodes: Node<NData>[] = [], edges: RFEdge[] = []
    let y = 0
    res.aligned.forEach(al => {
      const ca = aMap.get(al.a_id), cb = bMap.get(al.b_id); if (!ca || !cb) return
      nodes.push({ id: 'a:' + ca.id, type: 'c', position: { x: 0, y }, data: { concept: ca, side: 'shared' } })
      nodes.push({ id: 'b:' + cb.id, type: 'c', position: { x: 420, y }, data: { concept: cb, side: 'shared' } })
      edges.push({ id: `al:${ca.id}:${cb.id}`, source: 'a:' + ca.id, target: 'b:' + cb.id, label: al.similarity.toFixed(2),
        style: { stroke: C_SHARED, strokeWidth: 2 }, labelStyle: { fill: C_SHARED, fontSize: 10, fontWeight: 700 }, labelBgStyle: { fill: '#161b22' } })
      y += 90
    })
    const sa = new Set(res.aligned.map(x => x.a_id)), sb = new Set(res.aligned.map(x => x.b_id))
    let ya = y, yb = y
    res.only_a.filter(c => !sa.has(c.id)).forEach(c => { nodes.push({ id: 'a:' + c.id, type: 'c', position: { x: 0, y: ya }, data: { concept: c, side: 'a' } }); ya += 80 })
    res.only_b.filter(c => !sb.has(c.id)).forEach(c => { nodes.push({ id: 'b:' + c.id, type: 'c', position: { x: 420, y: yb }, data: { concept: c, side: 'b', lang: res.b.lang } }); yb += 80 })
    return { nodes, edges }
  }, [res])

  const onNode = (_: unknown, n: Node) => {
    const d = n.data as NData
    if (n.id.startsWith('a:')) seekBoth(d.concept.start_s)
    else seekBoth(undefined, d.concept.start_s)
    if (d.side === 'shared') {
      const other = n.id.startsWith('a:') ? res?.b.concepts : res?.a.concepts
      const al = res?.aligned.find(x => n.id === 'a:' + x.a_id || n.id === 'b:' + x.b_id)
      const o = other?.find(c => c.id === (n.id.startsWith('a:') ? al?.b_id : al?.a_id))
      if (o) { if (n.id.startsWith('a:')) vB.current?.seek(o.start_s); else vA.current?.seek(o.start_s) }
    }
  }

  const sharedNames = new Set((res?.case_studies.shared ?? []).map(s => s.name.toLowerCase()))
  const isShared = (n: string) => sharedNames.has(n.toLowerCase())
  const dmax = (k: keyof CmpDensity) => res ? Math.max(Number(res.density.a[k]) || 0, Number(res.density.b[k]) || 0, 1) : 1
  const status = STATUS[Math.min(STATUS.length - 1, Math.floor(elapsed / 9))]
  const busy = finding || comparing !== null
  const mm = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

  return (
    <div className="h-full min-h-0 overflow-y-auto p-3 space-y-3">
      <section className="panel p-3">
        <p className="text-[13px] text-slate-300 mb-2 max-w-[80ch]">The same event, told in two languages: Clipestry finds a version of the English talk in another language and compares the two side by side.</p>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0" title="The English talk is fixed: the keynote of this event">
            <span className="text-[13px] text-slate-300">English talk</span><b className="text-xs" style={{ color: C_A }}>EN</b>
            <span className="text-[14px] font-semibold text-slate-100 truncate max-w-[360px]">{defaultTitle || 'AWS re:Invent 2026 CEO keynote'}</span>
          </div>
          <span className="text-xl text-slate-300" aria-hidden>⇄</span>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border" style={{ borderColor: C_B + '88', background: C_B + '14' }}>
            <span className="text-[13px] text-slate-200">a version in</span>
            <div className="flex gap-1">
              {LANGS.map(l => (
                <button key={l.id} className={`btn !py-1 !text-[14px] ${lang === l.id ? 'btn-primary' : ''}`} disabled={busy}
                  onClick={() => { setLang(l.id); setPairs(null); setRes(null); setErr('') }}>{l.name}</button>))}
            </div>
          </div>
          <button className="btn btn-primary" disabled={busy} onClick={find}>{finding ? 'Searching…' : `Find ${LANGS.find(l => l.id === lang)?.name ?? ''} versions`}</button>
          {busy && <button className="btn" onClick={cancel}>Cancel</button>}
          {(pairSource || res) && (res?.source ?? pairSource) === 'fixture' && (
            <span className="ml-auto text-xs px-2 py-1 rounded-full border border-want/50 text-want bg-want/10"title="Gemini could not be reached, so earlier results are shown">Showing saved results (live search unavailable)</span>)}
        </div>
        {err && <p className="text-xs text-warn mt-2">{err}</p>}
        {[...pairNotes, ...(res?.notes ?? [])].length > 0 && (
          <details className="mt-2 text-[13px] text-slate-400"><summary className="cursor-pointer hover:text-slate-200">How these were found</summary>
            <ul className="list-disc ml-5 mt-1">{[...pairNotes, ...(res?.notes ?? [])].map((n, i) => <li key={i}>{n}</li>)}</ul></details>)}
      </section>

      {pairs && (
        <section className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-3">
          {pairs.length === 0 && <div className="panel p-4 text-sm text-slate-300">No pairs found for this language.</div>}
          {pairs.map(p => (
            <div key={p.video_id} className="panel p-3 pop space-y-2">
              <div className="flex items-center gap-2">
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${REL_STYLE[p.relation] ?? 'border-white/20 text-slate-300'}`} title={p.relation}>{REL_NAME[p.relation] ?? 'Related video'}</span>
                <span className="text-xs text-slate-400" title="How sure we are that this covers the same event">{Math.round(p.confidence * 100)}% likely the same event</span>
                <span className="ml-auto font-mono text-xs text-slate-300">{p.duration_s != null ? fmt(p.duration_s) : '—'}</span>
              </div>
              <div className="text-[13px] font-semibold leading-snug">{p.title}</div>
              <div className="text-[13px] text-slate-300">Channel: {p.channel}</div>
              <ul className="list-disc ml-4 text-[13px] text-slate-400">{(p.reasons ?? []).map((r, i) => <li key={i}>{r}</li>)}</ul>
              <button className="btn btn-primary" disabled={busy} onClick={() => compare(p)}>{comparing === p.video_id ? 'Comparing…' : '⇄ Compare with the English talk'}</button>
            </div>))}
        </section>)}

      {comparing !== null && (
        <section className="panel p-4 space-y-2">
          <div className="flex items-center gap-3">
            <span className="w-3 h-3 rounded-full bg-accent animate-pulse" />
            <span className="text-sm text-slate-200">{status}</span>
            <span className="ml-auto font-mono text-xs text-slate-400">{mm(elapsed)} elapsed · live runs take about a minute</span>
          </div>
          <div className="h-1.5 rounded bg-ink-900 overflow-hidden"><div className="h-full bg-gradient-to-r from-accent to-cyan2 transition-all duration-500" style={{ width: `${Math.min(95, (elapsed / 75) * 100)}%` }} /></div>
        </section>)}

      {res && (<>
        <section className="panel p-3">
          <div className="grid grid-cols-2 gap-3 max-w-[1100px] mx-auto">
            <Embed vid={res.a.video_id} label={`EN · ${res.a.title}`} color={C_A} handle={h => { vA.current = h }} />
            <Embed vid={res.b.video_id} label={`${res.b.lang.toUpperCase()} · ${res.b.title}`} color={C_B} handle={h => { vB.current = h }} />
          </div>
          <p className="text-[13px] text-slate-300 mt-2 text-center">Click an idea in the map below, or a case study, and both videos jump to it.</p>
        </section>

        <section className="panel overflow-hidden">
          <div className="flex items-center gap-4 px-3 pt-3 text-[13px]">
            <span className="label">Concept coverage</span>
            <span style={{ color: C_SHARED }}>● in both (the number on each line: how similar, 1 = the same)</span>
            <span style={{ color: C_A }}>● EN only</span>
            <span style={{ color: C_B }}>● {res.b.lang.toUpperCase()} only</span>
          </div>
          <div className="h-[460px]">
            <ReactFlow key={res.a.video_id + res.b.video_id} nodes={graph.nodes} edges={graph.edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.12 }}
              onNodeClick={onNode} nodesDraggable proOptions={{ hideAttribution: true }} minZoom={0.2}>
              <Background color="#2d3747" gap={22} /><Controls showInteractive={false} />
            </ReactFlow>
          </div>
        </section>

        {(res.a.summary_en || res.b.summary_en) && (
          <section className="panel p-3">
            <div className="label mb-2">What each talk is about</div>
            <div className="grid grid-cols-2 gap-6 text-[13px] leading-snug [&>p]:max-w-[75ch]">
              <p className="text-slate-300"><b style={{ color: C_A }}>EN</b> {res.a.summary_en}</p>
              <p className="text-slate-300"><b style={{ color: C_B }}>{res.b.lang.toUpperCase()}</b> {res.b.summary_en}</p>
            </div>
          </section>)}

        <section className="panel p-3">
          <div className="label mb-2">Slide density</div>
          <div className="grid grid-cols-2 gap-6">
            <div className="space-y-3">
              <Bars title="Slides per minute" unit="" a={res.density.a.slides_per_min} b={res.density.b.slides_per_min} max={dmax('slides_per_min')} bl={res.b.lang.toUpperCase()} />
              <Bars title="Words per slide" unit="" a={res.density.a.words_per_slide} b={res.density.b.words_per_slide} max={dmax('words_per_slide')} bl={res.b.lang.toUpperCase()} />
              <Bars title="Text-heavy slides" unit="%" a={res.density.a.text_heavy_pct} b={res.density.b.text_heavy_pct} max={100} bl={res.b.lang.toUpperCase()} />
            </div>
            <div className="space-y-2 text-[13px]">
              <div><b style={{ color: C_A }}>EN</b> <span className="text-slate-300">{res.density.a.visual_style}</span></div>
              <div><b style={{ color: C_B }}>{res.b.lang.toUpperCase()}</b> <span className="text-slate-300">{res.density.b.visual_style}</span></div>
              {(res.density.a.evidence || res.density.b.evidence) && <p className="text-[13px] text-slate-300 max-w-[75ch]">{res.density.a.evidence} {res.density.b.evidence}</p>}
            </div>
          </div>
        </section>

        <section className="panel p-3">
          <div className="label mb-2">Case studies</div>
          <div className="grid grid-cols-2 gap-x-4 text-[13px]">
            <b style={{ color: C_A }}>EN</b><b style={{ color: C_B }}>{res.b.lang.toUpperCase()}</b>
            {Array.from({ length: Math.max(res.case_studies.a.length, res.case_studies.b.length) }).map((_, i) => {
              const cell = (cs: (typeof res.case_studies.a)[number] | undefined, side: 'a' | 'b') => cs ? (
                <button key={side + i} onClick={() => side === 'a' ? seekBoth(cs.at_s) : seekBoth(undefined, cs.at_s)}
                  className={`text-left px-2 py-1.5 mt-1 rounded-lg border hover:brightness-125 ${isShared(cs.name) ? 'border-known/60 bg-known/10' : 'border-white/5 bg-ink-900/60'}`}>
                  <div className="font-semibold text-slate-100">{cs.name} {isShared(cs.name) && <span className="text-[13px] text-known">SHARED</span>}</div>
                  <div className="text-[11px] text-slate-300">{cs.industry} · {fmt(cs.at_s)}</div>
                  <div className="text-slate-400">{cs.claim}</div>
                </button>) : <div key={side + i} />
              return [cell(res.case_studies.a[i], 'a'), cell(res.case_studies.b[i], 'b')]
            })}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3">
          <div className="panel p-3">
            <div className="label mb-2">Framing differences</div>
            <div className="rounded-lg overflow-hidden border border-white/5 text-[13px]">
              {res.framing.map((f, i) => (
                <div key={i} className="grid grid-cols-[90px_1fr_1fr] gap-2 px-2 py-1.5 odd:bg-ink-900/60">
                  <b className="text-slate-400">{f.aspect}</b><span>{f.a}</span><span>{f.b}</span></div>))}
            </div>
          </div>
          <div className="panel p-3">
            <div className="flex items-center mb-2"><span className="label">Takeaways</span>
              <button className="btn ml-auto" onClick={narrate}>{narrating ? 'Narrating…' : 'Narrate takeaways'}</button></div>
            <ul className="list-disc ml-4 text-[14px] text-slate-300 space-y-1 max-w-[80ch]">{res.takeaways.map((t, i) => <li key={i}>{t}</li>)}</ul>
          </div>
        </section>
      </>)}
    </div>
  )
}
