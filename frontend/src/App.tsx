import { useEffect, useMemo, useRef, useState } from 'react'
import { liveIdle, liveSay, liveTranslate, setMode, stopLive } from './utils/liveVoice'
import { api, unavailable } from './api'
import { normKey } from './types'
import type { AlertItem, Analogy, Concept, DiffResult, Edge, Graph, KState, ProactiveEvent, Source, TrackItem } from './types'
import DiscoverySeeder from './components/DiscoverySeeder'
import HowTo from './components/HowTo'
import { TRIGGERS, TRIGGER_ORDER } from './utils/triggers'
import VideoTimeline, { type VideoHandle } from './components/VideoTimeline'
import ConceptGraph2D from './components/ConceptGraph2D'
import ProactiveCopilot from './components/ProactiveCopilot'
import ConceptDiffPanel from './components/ConceptDiffPanel'
import SourcesPanel from './components/SourcesPanel'
import LangComparePanel, { probeCompare } from './components/LangComparePanel'
import ConferencePanel, { probeConference } from './components/ConferencePanel'
import NowCard from './components/NowCard'
import MiniMap from './components/MiniMap'
import { CUES, playCue, setMuted } from './utils/soundCues'

export default function App() {
  const [graph, setGraph] = useState<Graph | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [knowledge, setKnowledge] = useState<Record<string, KState>>({})
  const [t, setT] = useState(0)
  const [selected, setSelected] = useState<Concept | null>(null)
  const [analogy, setAnalogy] = useState<Analogy | null>(null)
  const [analogyLoading, setAnalogyLoading] = useState(false)
  const video = useRef<VideoHandle>(null)
  const [playing, setPlaying] = useState(false)
  const [speakingId, setSpeakingId] = useState<string | null>(null)   // concept of the alert being voiced right now
  const [speakingUid, setSpeakingUid] = useState<number | null>(null) // the alert card being voiced right now
  const [alerts, setAlerts] = useState<AlertItem[]>([])
  const [hot, setHot] = useState<{ nodes: Set<string>; edges: Set<string> }>({ nodes: new Set(), edges: new Set() })
  const [extraNodes, setExtraNodes] = useState<Concept[]>([])
  const [extraEdges, setExtraEdges] = useState<Edge[]>([])
  const [muted, setMutedState] = useState(false)
  const [tickOff, setTickOff] = useState(false)
  const [simulating, setSimulating] = useState(false)
  const tRef = useRef(0); tRef.current = t
  const hotTimer = useRef<number>(0)
  const uid = useRef(0)
  const [lang, setLang] = useState('en')
  const [trans, setTrans] = useState<Record<number, { headline: string; body: string }>>({})
  const [translating, setTranslating] = useState(false)
  const [narrOff, setNarrOff] = useState(false)
  const [transOff, setTransOff] = useState(false)
  const visOff = useRef(false)
  const audioEl = useRef<HTMLAudioElement | null>(null)
  const sid = graph?.video.video_id ?? ''
  const [view, setView] = useState<'single' | 'compare' | 'conference'>('single')
  const [cmpOk, setCmpOk] = useState(false)
  const [confOk, setConfOk] = useState(false)
  const [conf, setConf] = useState<Record<string, KState>>({})
  const [leftTab, setLeftTab] = useState<'sources' | 'diff'>('sources')
  const [mapMode, setMapMode] = useState(false)  // full concept map over the video; player shrinks to a corner
  const [follow, setFollow] = useState(true)
  useEffect(() => { void probeCompare().then(setCmpOk); void probeConference().then(ok => { setConfOk(ok); if (ok) setView('conference') }) }, [])  // conference first: choose talks and topics, then open one

  /** Load an already-parsed graph by id (dropdown / conference Open). Keeps knowledge: stored per-video + conference label-level picks. */
  const loadGraph = async (id: string): Promise<boolean> => {
    setLoading(true); setError(null)
    const r = await api<Graph>(`/api/graph/${encodeURIComponent(id)}`)
    if (!r.ok || !r.data?.concepts) { setLoading(false); setError(`Could not load ${id} (${r.status || 'network'})`); return false }
    const kr = await api<{ items: { concept_id: string; state: KState }[] }>(`/api/profile/knowledge?session_id=${encodeURIComponent(id)}`)
    const k: Record<string, KState> = {}
    for (const i of kr.data?.items ?? []) k[i.concept_id] = i.state
    for (const c of r.data.concepts) { const s = conf[normKey(c.label)]; if (s) k[c.id] = s }
    setLoading(false)
    setGraph(r.data); setKnowledge(k); setAlerts([]); setExtraNodes([]); setExtraEdges([]); setSelected(null); setAnalogy(null)
    return true
  }
  const openFromConference = async (id: string) => { if (await loadGraph(id)) setView('single') }

  const discover = async (channel: string, event: string) => {
    setLoading(true); setError(null)
    const r = await api<Graph>('/api/discover', { youtube_channel_url: channel, event_url: event })
    setLoading(false)
    if (!r.ok || !r.data) { setError(`Discovery failed (${r.status || 'network'}). Is the backend running on :8080?`); return }
    setGraph(r.data); setKnowledge({}); setAlerts([]); setExtraNodes([]); setExtraEdges([]); setSelected(null); setAnalogy(null)
  }

  const saveKnowledge = useRef<number>(0)
  const onChip = (c: Concept, next: KState) => {
    const k = { ...knowledge, [c.id]: next }
    setKnowledge(k)
    window.clearTimeout(saveKnowledge.current)
    saveKnowledge.current = window.setTimeout(() => {
      const items = Object.entries(k).map(([concept_id, state]) => ({ concept_id, state }))
      void api('/api/profile/knowledge', { session_id: sid, items })
    }, 300)
    // P2: push the changed profile to the live session immediately
    void api('/api/live/context', { session_id: sid, items: Object.entries(k).map(([concept_id, state]) => ({ concept_id, state })) })
  }

  // The one concept the video is discussing right now: among those active at the playhead, the one that started last.
  const nowId = useMemo(() => {
    if (!graph || t <= 0) return null
    const live = graph.concepts.filter(c => t >= c.start_s && t < c.end_s).sort((a, b) => b.start_s - a.start_s)
    return live[0]?.id ?? null
  }, [graph, t])
  const activeConceptIds = useMemo(() => new Set((graph?.concepts ?? []).filter(c => t >= c.start_s && t < c.end_s).map(c => c.id)), [graph, t])

  const selectConcept = async (c: Concept) => {
    video.current?.seekTo(c.start_s)
    await explain(c)
  }
  // Analogy for a concept without moving the video (the Now card's "Explain in terms I know").
  const explain = async (c: Concept) => {
    setSelected(c); setAnalogy(null)
    setAnalogyLoading(true)
    const r = await api<{ analogies: Analogy[] }>('/api/analogies', { session_id: sid, concept_ids: [c.id] })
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

  // Voice queue: cards speak one after another (never overlapping). Stop/Clear/Mute drop the whole queue;
  // closing a card skips it (if speaking) or removes it (if waiting).
  const epoch = useRef(0)  // bumped on every stop/skip; speech work started before it is abandoned
  const endRes = useRef<(() => void) | null>(null)  // resolves the utterance currently being waited on
  const q = useRef<{ uid: number | null; text: string; l: string; cid: string | null }[]>([])
  const cur = useRef<number | null>(null)
  const running = useRef(false)
  const skipCurrent = () => {
    epoch.current++; window.speechSynthesis?.cancel(); audioEl.current?.pause(); audioEl.current = null; stopLive()
    const r = endRes.current; endRes.current = null; r?.()
  }
  const stopAudio = () => { q.current = []; skipCurrent() }

  const localSpeak = (text: string, l: string) => new Promise<void>(res => {
    if (!('speechSynthesis' in window)) return res()
    window.speechSynthesis.cancel()
    endRes.current = res
    const u = new SpeechSynthesisUtterance(text); u.lang = l
    u.onend = () => res(); u.onerror = () => res()
    window.speechSynthesis.speak(u)
  })
  const waitLiveEnd = (my: number) => new Promise<void>(res => {
    endRes.current = res
    const poll = () => { if (epoch.current !== my || liveIdle()) return res(); window.setTimeout(poll, 100) }
    poll()
  })
  // Speak one utterance and resolve when it has finished playing (or was stopped).
  const speakOne = async (text: string, l: string) => {
    const my = epoch.current
    if (await liveSay(sid, text, l)) { await waitLiveEnd(my); return }
    if (epoch.current !== my) return  // stopped while waiting
    setMode(narrOff ? 'browser' : 'tts')
    if (!narrOff) {
      const r = await api<{ audio_url: string | null; text: string; lang: string }>('/api/narrate', { session_id: sid, text, lang: l })
      if (epoch.current !== my) return
      if (unavailable(r)) setNarrOff(true)
      else if (r.ok && r.data) {
        if (r.data.audio_url) {
          const url = r.data.audio_url, fallback = r.data.text || text
          await new Promise<void>(res => {
            endRes.current = res
            const a = new Audio(url); audioEl.current = a
            a.onended = () => res(); a.onerror = () => res()
            a.play().catch(() => { if (epoch.current === my) void localSpeak(fallback, l).then(res); else res() })
          })
          return
        }
        await localSpeak(r.data.text || text, l); return
      }
    }
    await localSpeak(text, l)
  }
  const pump = async () => {
    if (running.current) return
    running.current = true
    try {
      while (q.current.length) {
        const it = q.current.shift()!
        cur.current = it.uid; setSpeakingUid(it.uid); setSpeakingId(it.cid)
        try { await speakOne(it.text, it.l) } catch { /* keep the queue moving */ }
      }
    } finally { cur.current = null; running.current = false; setSpeakingUid(null); setSpeakingId(null) }
  }
  const speak = async (text: string, l = lang, uid: number | null = null, cid: string | null = null) => {
    if (muted) return
    q.current.push({ uid, text, l, cid }); void pump()
  }
  const translateOne = async (text: string, l: string) => {
    const lt = await liveTranslate(sid, text, l)
    if (lt) return lt
    const r = await api<{ text: string }>('/api/translate', { text, lang: l })
    if (unavailable(r)) setTransOff(true)
    return r.ok && r.data?.text ? r.data.text : text
  }
  const translateAlerts = async (list: AlertItem[], l: string) => {
    if (l === 'en') { setTrans({}); return }
    setTranslating(true)
    const out: Record<number, { headline: string; body: string }> = {}
    await Promise.all(list.map(async a => { out[a.uid] = { headline: await translateOne(a.headline, l), body: await translateOne(a.body, l) } }))
    setTrans(t => ({ ...t, ...out })); setTranslating(false)
  }
  const fire = (ev: ProactiveEvent) => {
    playCue(ev.class)
    const item: AlertItem = { ...ev, uid: ++uid.current }
    setAlerts(a => [item, ...a].slice(0, 8))
    if (lang !== 'en') void translateAlerts([item], lang)
    if (!visOff.current) void api<{ url: string }>('/api/visual-card', { session_id: sid, kind: 'alert', ref: ev.concept_id }).then(r => {
      if (unavailable(r)) visOff.current = true
      else if (r.ok && r.data?.url) setAlerts(a => a.map(x => x.uid === item.uid ? { ...x, image: r.data!.url } : x))
    })
    setHot({ nodes: new Set(ev.highlight_nodes ?? []), edges: new Set(ev.highlight_edges ?? []) })
    window.clearTimeout(hotTimer.current)
    hotTimer.current = window.setTimeout(() => setHot({ nodes: new Set(), edges: new Set() }), 8000)
    void speak(`${ev.headline}. ${ev.body}`, lang, item.uid, ev.concept_id)
  }
  const tick = async (simulate: boolean, trigger?: string) => {
    if (!sid) return
    const r = await api<{ event: ProactiveEvent | null }>('/api/proactive/tick', { session_id: sid, t: tRef.current, simulate, ...(trigger ? { trigger } : {}) })
    if (unavailable(r)) { setTickOff(true); return }
    const ev = r.data?.event
    if (ev) { fire(ev); if ((simulate || trigger) && typeof ev.at_s === 'number') video.current?.seekTo(ev.at_s) }
  }
  useEffect(() => {
    if (!playing || !sid || tickOff) return
    const h = window.setInterval(() => { void tick(false) }, 2000)
    return () => clearInterval(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, sid, tickOff, muted, lang, narrOff])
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
    setHot({ nodes: new Set(a.highlight_nodes ?? [a.concept_id]), edges: new Set(a.highlight_edges ?? []) })
    window.clearTimeout(hotTimer.current)
    hotTimer.current = window.setTimeout(() => setHot({ nodes: new Set(), edges: new Set() }), 8000)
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
  // The idea the right rail is about: with Follow on, whatever is spoken or discussed; otherwise the one you picked.
  const centerId = follow ? (speakingId ?? nowId ?? selected?.id ?? null) : (selected?.id ?? nowId)
  const center = allConcepts.find(c => c.id === centerId) ?? null

  return (
    <div className="h-full flex flex-col">
      <header className="h-14 shrink-0 flex items-center justify-between px-5 border-b border-white/10 bg-ink-900/70 backdrop-blur-xl">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-md bg-gradient-to-br from-accent to-cyan2 shadow-glow" />
          <span className="font-bold tracking-tight text-[15px]">Clipestry</span>
          <span className="text-[13px] text-slate-300 hidden 2xl:inline">weave a talk into what you already know</span>
          {(cmpOk || confOk) && (
            <nav className="flex gap-1 ml-4">
              {([['conference', '① Conference', 'Choose which talks to scan and mark the topics you know or want, once for all talks'], ['single', '② Single video', 'Watch one talk with the concept map, timeline and spoken alerts'], ['compare', '③ Lang Compare', 'Compare the same event in two languages']] as const).filter(([k]) => k === 'single' || (k === 'compare' ? cmpOk : confOk)).map(([k, n, tip]) => (
                <button key={k} title={tip} onClick={() => setView(k)}
                  className={`btn !text-[13px] ${view === k ? 'btn-primary' : ''}`}>{n}</button>))}
            </nav>)}
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1" title="Audition sound cues">
            <span className="label mr-1">Trigger sounds</span>
            {TRIGGER_ORDER.map(k => (
              <button key={k} className="btn !px-2 !py-1 !text-xs" title={`${CUES[k].label}: plays when ${TRIGGERS[k].when}`} onClick={() => playCue(k, true)}><span style={{ color: TRIGGERS[k].color }}>{TRIGGERS[k].icon}</span> {CUES[k].label}</button>
            ))}
          </div>
          <span className={`font-mono text-xs px-2 py-1 rounded-full border ${source === 'live' ? 'border-known/50 text-known bg-known/10' : 'border-want/40 text-want bg-want/10'}`}>
            source: {source ?? '—'}
          </span>
        </div>
      </header>
      {cmpOk && (  /* stays mounted (just hidden) so found pairs and compare results survive tab switches */
        <main className={`${view === 'compare' ? '' : 'hidden'} flex-1 min-h-0`}>
          <LangComparePanel defaultVideoId={graph?.video.video_id} onUnavailable={() => { setCmpOk(false); setView('single') }} />
        </main>)}
      {confOk && view === 'conference' && (
        <main className="flex-1 min-h-0">
          <ConferencePanel conf={conf} setConf={setConf} onOpen={openFromConference} onUnavailable={() => { setConfOk(false); setView('single') }} />
        </main>)}
      <main className={`${(view === 'compare' && cmpOk) || (view === 'conference' && confOk) ? 'hidden' : ''} flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)_400px] gap-4 px-5 py-4`}>
        <div className="min-h-0 overflow-y-auto space-y-3 pr-1">
          <HowTo steps={[
            { n: 1, title: 'Pick a talk', hint: 'Choose a pre-parsed video (★) or paste a YouTube link.', done: !!graph },
            { n: 2, title: 'Mark what you know', hint: 'Click topics: once = ✓ know, twice = ★ want to learn.', done: Object.values(knowledge).some(v => v !== 'neutral') },
            { n: 3, title: 'Press play', hint: 'The copilot speaks at each trigger dot on the timeline. Or press ⏭ Next trigger to jump to one.', done: t > 0 || alerts.length > 0 },
            { n: 4, title: 'Click a concept or moment', hint: 'Click a map node, alert or timeline dot to jump there and get an analogy.', done: !!selected },
          ]} />
          <DiscoverySeeder graph={graph} knowledge={knowledge} loading={loading} error={error} onDiscover={discover} onChip={onChip} onLoad={loadGraph} />
          {graph ? (
            <VideoTimeline ref={video} graph={graph} knowledge={knowledge} activeConceptIds={activeConceptIds}
              onTime={setT} onPlaying={setPlaying} onSeekItem={seekItem} onToggleMap={() => setMapMode(m => !m)}
              overlay={mapMode ? (
                <ConceptGraph2D concepts={allConcepts} edges={allEdges} supersedes={graph.supersedes} knowledge={knowledge}
                  nowId={nowId} speakingId={speakingId} followId={speakingId ?? (playing ? nowId : null)}
                  activeIds={activeConceptIds} hotIds={hot.nodes} hotEdges={hot.edges} newIds={newIds}
                  selected={selected} analogy={analogy} analogyLoading={analogyLoading}
                  onNodeClick={selectConcept} onCloseCard={() => setSelected(null)} />) : undefined}
              onSimulate={tickOff ? undefined : simulate} simulating={simulating} />
          ) : (
            <div className="panel p-8 text-center text-base text-slate-200"><b className="text-accent">Step 1:</b> choose a pre-parsed video (★) in the dropdown above, or paste a YouTube link and press Parse.</div>
          )}
          {graph && (
            <section className="panel p-3">
              <div role="tablist" className="flex gap-1 border-b border-white/10 mb-3 -mx-3 px-3">
                {([['sources', `Sources & what it replaces · ${graph.lineage.length + graph.supersedes.length}`], ['diff', 'Compare two concepts']] as const).map(([k, n]) => (
                  <button key={k} role="tab" aria-selected={leftTab === k} onClick={() => setLeftTab(k)}
                    className={`px-3 py-2 -mb-px text-sm font-semibold border-b-2 ${leftTab === k ? 'border-accent text-slate-100' : 'border-transparent text-slate-300 hover:text-slate-100'}`}>{n}</button>))}
              </div>
              {leftTab === 'sources' && <SourcesPanel graph={graph} onSeek={jumpTo} />}
              {leftTab === 'diff' && <ConceptDiffPanel sessionId={sid} concepts={allConcepts} onDelta={onDelta} />}
            </section>)}
        </div>
        <aside className="min-h-0 flex flex-col gap-3">
          {graph ? (<>
            <NowCard graph={graph} concept={center} knowledge={knowledge} analogy={analogy} analogyLoading={analogyLoading} onPick={selectConcept} onExplain={c => void explain(c)} />
            <MiniMap concepts={allConcepts} edges={allEdges} knowledge={knowledge} center={center} follow={follow} onFollow={setFollow}
              onPick={c => { setFollow(false); void selectConcept(c) }} onFull={() => setMapMode(true)} />
            <div className="flex-1 min-h-0">
              <ProactiveCopilot alerts={alerts} muted={muted} onMute={m => { setMutedState(m); setMuted(m); if (m) stopAudio() }}
                speakingUid={speakingUid} onAlertClick={clickAlert} onReplay={a => { const x = trans[a.uid]; void speak(x ? `${x.headline}. ${x.body}` : `${a.headline}. ${a.body}`, lang, a.uid, a.concept_id) }}
                lang={lang} onLang={l => { setLang(l); void translateAlerts(alerts, l) }} translating={translating}
                onTranslate={() => translateAlerts(alerts, lang)} translations={trans} canTranslate={!transOff}
                onDismiss={uid => { q.current = q.current.filter(x => x.uid !== uid); if (cur.current === uid) skipCurrent(); setAlerts(a => a.filter(x => x.uid !== uid)) }} onClear={() => { stopAudio(); setAlerts([]) }} onStop={stopAudio} />
            </div>
          </>) : <div className="panel p-6 text-[14px] text-slate-300 leading-relaxed"><b className="text-slate-100">This side follows the talk.</b><br />Once you pick a talk: what is being discussed now, a small map around that idea, and the copilot's spoken alerts.</div>}
        </aside>
      </main>
    </div>
  )
}
