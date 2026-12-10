import { explain as explainFailure } from './utils/limits'
import { isDeveloper } from './api'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, unavailable } from './api'
import { normKey } from './types'
import type { AlertItem, Analogy, Concept, DiffResult, Edge, Graph, KState, ProactiveEvent, Source, TrackItem } from './types'
import DiscoverySeeder from './components/DiscoverySeeder'
import HowTo from './components/HowTo'
import { viewer } from './utils/profile'
import VideoTimeline, { type VideoHandle } from './components/VideoTimeline'
import ConceptGraph2D from './components/ConceptGraph2D'
import ProactiveCopilot from './components/ProactiveCopilot'
import ConceptDiffPanel from './components/ConceptDiffPanel'
import SourcesPanel from './components/SourcesPanel'
import LangComparePanel, { probeCompare } from './components/LangComparePanel'
import ConferencePanel, { probeConference } from './components/ConferencePanel'
import NowCard from './components/NowCard'
import FeedbackBox from './components/FeedbackBox'
import MiniMap from './components/MiniMap'
import { useAlertSlot } from './hooks/useAlertSlot'
import { useProfile } from './hooks/useProfile'
import { useTextPause } from './hooks/useTextPause'
import { LOOM } from './theme'

export default function App() {
  const [graph, setGraph] = useState<Graph | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [t, setT] = useState(0)
  const [selected, setSelected] = useState<Concept | null>(null)
  const [analogy, setAnalogy] = useState<Analogy | null>(null)
  const [analogyLoading, setAnalogyLoading] = useState(false)
  const video = useRef<VideoHandle>(null)
  const [playing, setPlaying] = useState(false)
  const [hot, setHot] = useState<{ nodes: Set<string>; edges: Set<string> }>({ nodes: new Set(), edges: new Set() })
  const [extraNodes, setExtraNodes] = useState<Concept[]>([])
  const [extraEdges, setExtraEdges] = useState<Edge[]>([])
  const [tickOff, setTickOff] = useState(false)
  const [simulating, setSimulating] = useState(false)
  const tRef = useRef(0); tRef.current = t
  const hotTimer = useRef<number>(0)
  const sid = graph?.video.video_id ?? ''
  const [view, setView] = useState<'single' | 'compare' | 'conference'>('single')
  const [cmpOk, setCmpOk] = useState(false)
  const [confOk, setConfOk] = useState(false)
  const textPause = useTextPause()
  const { marks: conf, why, about, setAbout, setMark, suggestMarks } = useProfile(textPause.pause)
  const copilot = useAlertSlot(sid)
  const [leftTab, setLeftTab] = useState<'sources' | 'diff'>('sources')
  const [diffA, setDiffA] = useState<string | undefined>(undefined)
  const tabsRef = useRef<HTMLElement>(null)
  const [mapMode, setMapMode] = useState(false)  // full concept map over the video; player shrinks to a corner
  const [follow, setFollow] = useState(true)
  useEffect(() => { void probeCompare().then(setCmpOk); void probeConference().then(ok => { setConfOk(ok); if (ok) setView('conference') }) }, [])  // conference first: choose talks and topics, then open one

  /** Load an already-parsed graph by id (dropdown / conference Open). Marks come from this browser's profile, by topic name. */
  const loadGraph = async (id: string): Promise<boolean> => {
    setError(null)
    const r = await api<Graph>(`/api/graph/${encodeURIComponent(id)}`)
    if (!r.ok || !r.data?.concepts) { setError(explainFailure(r, 'That talk could not be opened.')); return false }
    setGraph(r.data); copilot.reset(); setExtraNodes([]); setExtraEdges([]); setSelected(null); setAnalogy(null)
    return true
  }
  const openFromConference = async (id: string) => { if (await loadGraph(id)) setView('single') }

  // This video's marks, by concept id, derived from the profile (so marking in either tab is the same thing).
  const knowledge = useMemo(() => {
    const k: Record<string, KState> = {}
    for (const c of [...(graph?.concepts ?? []), ...extraNodes]) { const st = conf[normKey(c.label)]; if (st) k[c.id] = st }
    return k
  }, [graph, extraNodes, conf])
  const kRef = useRef(knowledge); kRef.current = knowledge
  const onChip = (c: Concept, next: KState) => setMark(normKey(c.label), next)
  // The one concept the video is discussing right now: among those active at the playhead, the one that started last.
  const nowId = useMemo(() => {
    if (!graph || t <= 0) return null
    const live = graph.concepts.filter(c => t >= c.start_s && t < c.end_s).sort((a, b) => b.start_s - a.start_s)
    return live[0]?.id ?? null
  }, [graph, t])
  const activeConceptIds = useMemo(() => new Set((graph?.concepts ?? []).filter(c => t >= c.start_s && t < c.end_s).map(c => c.id)), [graph, t])

  const selectConcept = async (c: Concept) => {
    copilot.leaveSaid()   // after you jump somewhere, an alert that was already said leaves the slot (it stays in history)
    video.current?.seekTo(c.start_s)
    await explain(c)
  }
  // Analogy for a concept without moving the video (the Now card's "Explain in terms I know").
  const explain = async (c: Concept) => {
    setSelected(c); setAnalogy(null)
    setAnalogyLoading(true)
    const r = await api<{ analogies: Analogy[] }>('/api/analogies', { session_id: sid, concept_ids: [c.id], knowledge: kRef.current, about: about.trim() || undefined })
    setAnalogyLoading(false)
    setAnalogy(r.data?.analogies?.find(a => a.concept_id === c.id) ?? r.data?.analogies?.[0] ?? null)
  }
  const seekItem = (i: TrackItem) => {
    // A trigger dot: jump there and fire that trigger (card + sound + voice), exactly as if the video had reached it.
    const st = knowledge[i.ref_id]
    const trig = i.track === 'lineage' ? `ub:${i.ref_id}` : i.track === 'supersedes' ? `ls:${i.ref_id}`
      : i.track === 'personal' ? (st === 'known' ? `rk:${i.ref_id}` : st === 'want' ? `wl:${i.ref_id}` : '') : ''
    if (trig && !tickOff) void tick(false, trig)
    // lineage / supersedes dots carry their own id; resolve the concept they belong to
    const cid = i.track === 'lineage' ? graph?.lineage.find(l => l.id === i.ref_id)?.concept_id
      : i.track === 'supersedes' ? graph?.supersedes.find(s => s.id === i.ref_id)?.concept_id : i.ref_id
    const c = graph?.concepts.find(x => x.id === cid); if (c) void selectConcept(c)
    video.current?.seekTo(i.start_s)  // after selecting, so the marker's own time wins over the concept's start
  }

  // Pulse the map nodes (and edges) an alert is about, for a few seconds.
  const flash = (nodes: string[], edges: string[]) => {
    setHot({ nodes: new Set(nodes), edges: new Set(edges) })
    window.clearTimeout(hotTimer.current)
    hotTimer.current = window.setTimeout(() => setHot({ nodes: new Set(), edges: new Set() }), 8000)
  }
  const fire = (ev: ProactiveEvent, now = false) => {
    copilot.fire(ev, now)
    flash(ev.highlight_nodes ?? [], ev.highlight_edges ?? [])
  }
  const tick = async (simulate: boolean, trigger?: string) => {
    if (!sid) return
    const r = await api<{ event: ProactiveEvent | null }>('/api/proactive/tick', { session_id: sid, t: tRef.current, simulate, knowledge: kRef.current, viewer, ...(trigger ? { trigger } : {}) })
    if (unavailable(r)) { setTickOff(true); return }
    const ev = r.data?.event
    if (ev) { fire(ev, simulate || !!trigger); if ((simulate || trigger) && typeof ev.at_s === 'number') video.current?.seekTo(ev.at_s) }
  }
  useEffect(() => {
    if (!playing || !sid || tickOff) return
    const h = window.setInterval(() => { void tick(false) }, 2000)
    return () => clearInterval(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, sid, tickOff])
  const simulate = async () => { setSimulating(true); await tick(true); setSimulating(false) }
  const onDelta = (d: DiffResult['graph_delta']) => {
    const known = new Set([...(graph?.concepts ?? []), ...extraNodes].map(c => c.id))
    const nodes = (d.add_nodes ?? []).filter(n => n.id && !known.has(n.id))
      .map(n => ({ id: n.id!, label: n.label ?? n.id!, summary: n.summary, kind: n.kind ?? 'CONCEPT', level: n.level ?? 2, start_s: n.start_s ?? 0, end_s: n.end_s ?? 0 }))
    setExtraNodes(x => [...x, ...nodes])
    setExtraEdges(x => [...x, ...(d.add_edges ?? []).filter(e => !x.some(y => y.id === e.id))])
  }
  const allConcepts = useMemo(() => [...(graph?.concepts ?? []), ...extraNodes], [graph, extraNodes])
  const allEdges = useMemo(() => [...(graph?.edges ?? []), ...extraEdges], [graph, extraEdges])
  const newIds = useMemo(() => new Set(extraNodes.map(n => n.id)), [extraNodes])
  // Clicking a moment: jump the video to it, show its concept, and pulse the nodes the alert is about.
  const clickAlert = (a: AlertItem) => {
    const c = allConcepts.find(x => x.id === a.concept_id)
    if (c) void selectConcept(c)
    if (typeof a.at_s === 'number') video.current?.seekTo(a.at_s)
    flash(a.highlight_nodes ?? [a.concept_id], a.highlight_edges ?? [])
  }
  // Jump to a time and show the concept it belongs to (Sources panel links).
  const jumpTo = (s: number, cid?: string) => {
    const c = cid ? allConcepts.find(x => x.id === cid) : undefined
    if (c) void selectConcept(c)
    video.current?.seekTo(s)
  }
  const source: Source | null = graph?.source ?? null
  // Keyboard: M toggles the map over the video, Esc closes it (ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') setMapMode(false)
      else if ((e.key === 'm' || e.key === 'M') && view === 'single' && graph) setMapMode(m => !m)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view, graph])
  // The idea the right rail is about: with Follow on, whatever the video is discussing (never the voice); otherwise the one you picked.
  const centerId = follow ? (nowId ?? selected?.id ?? null) : (selected?.id ?? nowId)
  const center = allConcepts.find(c => c.id === centerId) ?? null
  // Open a tab under the video and scroll it into view.
  const showTab = (tab: 'sources' | 'diff') => { setLeftTab(tab); window.setTimeout(() => tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }

  return (
    <div className="h-full flex flex-col">
      <header className="loom h-14 shrink-0 flex items-center justify-between px-5 border-b border-ink-500">
        <div className="flex items-center gap-2.5">
          <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M3 6h16M3 11h16M3 16h16" stroke={LOOM.linen} strokeOpacity=".5" strokeWidth="2" /><path d="M8 2v18" stroke={LOOM.want} strokeWidth="2.5" /><path d="M14 2v18" stroke={LOOM.known} strokeWidth="2.5" /></svg>
          <span className="font-bold tracking-tight text-[15px]">Clipestry</span>
          {(cmpOk || confOk) && (
            <nav className="flex gap-1 ml-4">
              {([['conference', '① Conference', 'Tell us about you, choose talks to scan, check your topics once for all talks'], ['single', '② Single video', 'Watch one talk with the concept map, timeline and spoken alerts'], ['compare', '③ Lang Compare', 'Compare the same event in two languages']] as const).filter(([k]) => k === 'single' || (k === 'compare' ? cmpOk : confOk)).map(([k, n, tip]) => (
                <button key={k} title={tip} onClick={() => setView(k)}
                  className={`btn !text-[13px] ${view === k ? 'btn-primary' : ''}`}>{n}</button>))}
            </nav>)}
        </div>
        <div className="flex items-center gap-3">
          {isDeveloper() && <span className="text-xs px-2 py-1 rounded-full border border-accent/50 text-accent" title="This browser is marked as the developer: your parses are logged separately and do not use visitors' limits">developer</span>}
          <FeedbackBox />
          {source === 'fixture' && <span className="text-xs px-2 py-1 rounded-full border border-want/50 text-want bg-want/10" title="Gemini could not be reached, so earlier results are shown">Showing saved results (live search unavailable)</span>}
        </div>
      </header>
      {cmpOk && (  /* stays mounted (just hidden) so found pairs and compare results survive tab switches */
        <main className={`${view === 'compare' ? '' : 'hidden'} flex-1 min-h-0`}>
          <LangComparePanel defaultVideoId={graph?.video.video_id} defaultTitle={graph?.video.title} onUnavailable={() => { setCmpOk(false); setView('single') }} />
        </main>)}
      {confOk && view === 'conference' && (
        <main className="flex-1 min-h-0">
          <ConferencePanel textPause={textPause} conf={conf} setMark={setMark} why={why} about={about} setAbout={setAbout} onSuggest={suggestMarks} onOpen={openFromConference} onUnavailable={() => { setConfOk(false); setView('single') }} />
        </main>)}
      <main className={`${(view === 'compare' && cmpOk) || (view === 'conference' && confOk) ? 'hidden' : ''} flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)_400px] gap-4 px-5 py-4`}>
        <div className="min-h-0 overflow-y-auto space-y-3 pr-1">
          <HowTo steps={[
            { n: 1, title: 'Pick a talk', hint: 'Choose a talk from the list, or paste a YouTube link.', done: !!graph },
            { n: 2, title: 'Your topics', hint: 'Open “Your topics”: say what you work on and get marks suggested, or press ✓ / ★ on topics yourself.', done: Object.values(knowledge).some(v => v !== 'neutral') },
            { n: 3, title: 'Press play', hint: 'The copilot speaks at each trigger dot on the timeline. Or press ⏭ Next trigger to jump to one.', done: t > 0 || copilot.alerts.length > 0 },
            { n: 4, title: 'Click a concept or moment', hint: 'Click a map node, alert or timeline dot to jump there and get an analogy.', done: !!selected },
          ]} />
          <DiscoverySeeder pausedMsg={textPause.message} graph={graph} knowledge={knowledge} error={error} onChip={onChip} onLoad={loadGraph} about={about} setAbout={setAbout} why={why}
            onSuggest={() => suggestMarks(allConcepts.map(c => ({ key: normKey(c.label), label: c.label, summary: c.summary })))} />
          {graph ? (
            <VideoTimeline ref={video} graph={graph} knowledge={knowledge} activeConceptIds={activeConceptIds}
              onTime={setT} onPlaying={setPlaying} onSeekItem={seekItem} onToggleMap={() => setMapMode(m => !m)}
              overlay={mapMode ? (
                <ConceptGraph2D concepts={allConcepts} edges={allEdges} supersedes={graph.supersedes} knowledge={knowledge}
                  nowId={nowId} speakingId={copilot.speakingId} followId={copilot.speakingId ?? (playing ? nowId : null)}
                  activeIds={activeConceptIds} hotIds={hot.nodes} hotEdges={hot.edges} newIds={newIds}
                  selected={selected} analogy={analogy} analogyLoading={analogyLoading}
                  onNodeClick={selectConcept} onCloseCard={() => setSelected(null)} />) : undefined}
              onSimulate={tickOff ? undefined : simulate} simulating={simulating} />
          ) : (
            <div className="panel p-8 text-center text-base text-slate-200"><b className="text-accent">Step 1:</b> choose a talk in the list above, or paste a YouTube link and press Parse.</div>
          )}
          {graph && (
            <section ref={tabsRef} className="panel p-3 scroll-mt-3">
              <div role="tablist" className="flex gap-1 border-b border-white/10 mb-3 -mx-3 px-3">
                {([['sources', `Sources & what it replaces · ${graph.lineage.length + graph.supersedes.length}`], ['diff', 'Compare two concepts']] as const).map(([k, n]) => (
                  <button key={k} role="tab" aria-selected={leftTab === k} onClick={() => setLeftTab(k)}
                    className={`px-3 py-2 -mb-px text-sm font-semibold border-b-2 ${leftTab === k ? 'border-accent text-slate-100' : 'border-transparent text-slate-300 hover:text-slate-100'}`}>{n}</button>))}
              </div>
              {leftTab === 'sources' && <SourcesPanel graph={graph} onSeek={jumpTo} />}
              {leftTab === 'diff' && <ConceptDiffPanel sessionId={sid} concepts={allConcepts} onDelta={onDelta} initialA={diffA} />}
            </section>)}
        </div>
        <aside className="min-h-0 flex flex-col gap-3">
          {graph ? (<>
            <NowCard graph={graph} concept={center} knowledge={knowledge} analogy={analogy} analogyLoading={analogyLoading} onBrowse={c => { setFollow(false); void explain(c) }} onExplain={c => void explain(c)}
              onCompare={c => { setDiffA(c.id); showTab('diff') }} onSources={() => showTab('sources')} />
            <ProactiveCopilot alerts={copilot.alerts} slot={copilot.slot} queue={copilot.queue} muted={copilot.muted} onMute={copilot.setMuted}
              speakingUid={copilot.speakingUid} onAlertClick={clickAlert} onReplay={copilot.replay}
              lang={copilot.lang} onLang={copilot.setLang} translating={copilot.translating}
              translations={copilot.trans} canTranslate={copilot.canTranslate}
              onNext={copilot.next} onDismiss={copilot.dismiss} onClear={copilot.clear} onStop={copilot.stop}
              between={<MiniMap concepts={allConcepts} edges={allEdges} knowledge={knowledge} center={center} follow={follow} onFollow={setFollow}
                onPick={c => { setFollow(false); void selectConcept(c) }} onFull={() => setMapMode(true)} />} />
          </>) : <div className="panel p-6 text-[14px] text-slate-300 leading-relaxed"><b className="text-slate-100">This side follows the talk.</b><br />Once you pick a talk: what is being discussed now, a small map around that idea, and the copilot's spoken alerts.</div>}
        </aside>
      </main>
    </div>
  )
}
