import { useEffect, useMemo, useRef, useState } from 'react'
import { liveIdle, liveSay, liveTranslate, setMode, stopLive } from './utils/liveVoice'
import { api, unavailable } from './api'
import { normKey } from './types'
import type { AlertItem, Analogy, Concept, DiffResult, Edge, Graph, KState, ProactiveEvent, Source, TrackItem } from './types'
import DiscoverySeeder from './components/DiscoverySeeder'
import HowTo from './components/HowTo'
import { liveKey, loadAbout, loadMarks, loadWhy, saveAbout, saveMarks, saveWhy, viewer } from './utils/profile'
import VideoTimeline, { type VideoHandle } from './components/VideoTimeline'
import ConceptGraph2D from './components/ConceptGraph2D'
import ProactiveCopilot from './components/ProactiveCopilot'
import ConceptDiffPanel from './components/ConceptDiffPanel'
import SourcesPanel from './components/SourcesPanel'
import LangComparePanel, { probeCompare } from './components/LangComparePanel'
import ConferencePanel, { probeConference } from './components/ConferencePanel'
import NowCard from './components/NowCard'
import MiniMap from './components/MiniMap'
import { playCue, setMuted } from './utils/soundCues'

export default function App() {
  const [graph, setGraph] = useState<Graph | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
  const audioEl = useRef<HTMLAudioElement | null>(null)
  const sid = graph?.video.video_id ?? ''
  const [view, setView] = useState<'single' | 'compare' | 'conference'>('single')
  const [cmpOk, setCmpOk] = useState(false)
  const [confOk, setConfOk] = useState(false)
  // One profile for everything, kept in this browser: marks by topic name, plus what the viewer told us.
  const [conf, setConf] = useState<Record<string, KState>>(loadMarks)
  const [about, setAboutS] = useState(loadAbout)
  const [why, setWhy] = useState<Record<string, string>>(loadWhy)
  useEffect(() => saveMarks(conf), [conf])
  useEffect(() => saveWhy(why), [why])
  const setAbout = (v: string) => { setAboutS(v); saveAbout(v) }
  const setMark = (key: string, st: KState) => {
    setConf(m => { const n = { ...m }; if (st === 'neutral') delete n[key]; else n[key] = st; return n })
    setWhy(w => { if (!(key in w)) return w; const n = { ...w }; delete n[key]; return n })   // a hand-made choice is no longer "suggested"
  }
  /** Ask Gemini which of these topics the viewer knows or wants, from their own words; fills only unmarked topics. */
  const suggestMarks = async (topics: { key: string; label: string; summary?: string }[]): Promise<number> => {
    if (!about.trim() || !topics.length) return 0
    const r = await api<{ suggestions: { key: string; state: KState; why: string }[] }>('/api/profile/suggest', { about: about.trim(), topics: topics.slice(0, 150) })
    const sug = (r.data?.suggestions ?? []).filter(x => !conf[x.key])
    if (!sug.length) return 0
    setConf(m => { const n = { ...m }; for (const x of sug) n[x.key] = x.state; return n })
    setWhy(w => { const n = { ...w }; for (const x of sug) n[x.key] = x.why; return n })
    return sug.length
  }
  const [leftTab, setLeftTab] = useState<'sources' | 'diff'>('sources')
  const [diffA, setDiffA] = useState<string | undefined>(undefined)
  const tabsRef = useRef<HTMLElement>(null)
  const [mapMode, setMapMode] = useState(false)  // full concept map over the video; player shrinks to a corner
  const [follow, setFollow] = useState(true)
  useEffect(() => { void probeCompare().then(setCmpOk); void probeConference().then(ok => { setConfOk(ok); if (ok) setView('conference') }) }, [])  // conference first: choose talks and topics, then open one

  /** Load an already-parsed graph by id (dropdown / conference Open). Marks come from this browser's profile, by topic name. */
  const loadGraph = async (id: string): Promise<boolean> => {
    setLoading(true); setError(null)
    const r = await api<Graph>(`/api/graph/${encodeURIComponent(id)}`)
    setLoading(false)
    if (!r.ok || !r.data?.concepts) { setError(`Could not load ${id} (${r.status || 'network'})`); return false }
    setGraph(r.data); setAlerts([]); setSlot(null); setQueue([]); stopAudio(); setExtraNodes([]); setExtraEdges([]); setSelected(null); setAnalogy(null)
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
  // Push changed marks to this viewer's own live voice session immediately (nothing is stored server-side).
  useEffect(() => {
    if (!sid) return
    void api('/api/live/context', { session_id: liveKey(sid), items: Object.entries(knowledge).map(([concept_id, state]) => ({ concept_id, state })) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knowledge])

  // The one concept the video is discussing right now: among those active at the playhead, the one that started last.
  const nowId = useMemo(() => {
    if (!graph || t <= 0) return null
    const live = graph.concepts.filter(c => t >= c.start_s && t < c.end_s).sort((a, b) => b.start_s - a.start_s)
    return live[0]?.id ?? null
  }, [graph, t])
  const activeConceptIds = useMemo(() => new Set((graph?.concepts ?? []).filter(c => t >= c.start_s && t < c.end_s).map(c => c.id)), [graph, t])

  // After you jump somewhere, an alert that was already said leaves the slot (it stays in history).
  const leaveSaid = () => { const s = slotRef.current; if (s?.done) setSlot(null) }
  const selectConcept = async (c: Concept) => {
    leaveSaid()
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

  // Voice queue: cards speak one after another (never overlapping). Stop/Clear/Mute drop the whole queue;
  // closing a card skips it (if speaking) or removes it (if waiting).
  const epoch = useRef(0)  // bumped on every stop/skip; speech work started before it is abandoned
  const endRes = useRef<(() => void) | null>(null)  // resolves the utterance currently being waited on
  const q = useRef<{ uid: number | null; text: string; l: string; cid: string | null; slot?: boolean }[]>([])
  // The alert slot: one alert at a time, in a fixed place. New alerts wait in a queue ("+N next"); the next one takes
  // the slot when the voice has finished the current one, or (muted) when you press Next or ×. Everything else is history.
  const [slot, setSlotS] = useState<{ uid: number; done: boolean } | null>(null)
  const slotRef = useRef(slot)
  const setSlot = (v: { uid: number; done: boolean } | null) => { slotRef.current = v; setSlotS(v) }
  const [queue, setQueueS] = useState<number[]>([])
  const queueRef = useRef<number[]>([])
  const setQueue = (v: number[]) => { queueRef.current = v; setQueueS(v) }
  const items = useRef(new Map<number, AlertItem>())
  const mutedRef = useRef(muted); mutedRef.current = muted
  const transRef = useRef<Record<number, { headline: string; body: string }>>({})
  const langRef = useRef('en')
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
    if (await liveSay(liveKey(sid), text, l)) { await waitLiveEnd(my); return }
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
        const my = epoch.current
        try { await speakOne(it.text, it.l) } catch { /* keep the queue moving */ }
        if (it.slot && it.uid !== null && epoch.current === my) spoken(it.uid)  // finished on its own, not stopped
      }
    } finally { cur.current = null; running.current = false; setSpeakingUid(null); setSpeakingId(null) }
  }
  const speak = async (text: string, l = lang, uid: number | null = null, cid: string | null = null) => {
    if (muted) return
    q.current.push({ uid, text, l, cid }); void pump()
  }
  const say = (a: AlertItem) => {
    const x = transRef.current[a.uid]
    q.current.push({ uid: a.uid, text: x ? x.headline : a.headline, l: langRef.current, cid: a.concept_id, slot: true }); void pump()
  }
  const show = (a: AlertItem) => { setSlot({ uid: a.uid, done: false }); if (!mutedRef.current) say(a) }
  // Move the slot on: the next queued alert takes it, or the slot keeps the last alert (marked done) if none waits.
  const advance = (keepCurrent: boolean) => {
    const [n, ...rest] = queueRef.current
    const a = n !== undefined ? items.current.get(n) : undefined
    if (a) { setQueue(rest); show(a); return }
    const s = slotRef.current
    setSlot(keepCurrent && s ? { uid: s.uid, done: true } : null)
  }
  const spoken = (uid: number) => { if (slotRef.current?.uid === uid) advance(true) }
  const nextAlert = () => { skipCurrent(); advance(false) }
  const translateOne = async (text: string, l: string) => {
    const lt = await liveTranslate(liveKey(sid), text, l)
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
    transRef.current = { ...transRef.current, ...out }
    setTrans(t => ({ ...t, ...out })); setTranslating(false)
  }
  const fire = (ev: ProactiveEvent, now = false) => {
    playCue(ev.class)
    const item: AlertItem = { ...ev, uid: ++uid.current }
    items.current.set(item.uid, item)
    setAlerts(a => [item, ...a].slice(0, 40))
    const s = slotRef.current
    if (!s || s.done) show(item)
    else if (now) { skipCurrent(); show(item) }   // you asked for this one: the current alert goes to history
    else setQueue([...queueRef.current, item.uid])
    if (lang !== 'en') void translateAlerts([item], lang)
    setHot({ nodes: new Set(ev.highlight_nodes ?? []), edges: new Set(ev.highlight_edges ?? []) })
    window.clearTimeout(hotTimer.current)
    hotTimer.current = window.setTimeout(() => setHot({ nodes: new Set(), edges: new Set() }), 8000)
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
  // The idea the right rail is about: with Follow on, whatever the video is discussing (never the voice); otherwise the one you picked.
  const centerId = follow ? (nowId ?? selected?.id ?? null) : (selected?.id ?? nowId)
  const center = allConcepts.find(c => c.id === centerId) ?? null

  return (
    <div className="h-full flex flex-col">
      <header className="loom h-14 shrink-0 flex items-center justify-between px-5 border-b border-ink-500">
        <div className="flex items-center gap-2.5">
          <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M3 6h16M3 11h16M3 16h16" stroke="#efe8dc" strokeOpacity=".5" strokeWidth="2" /><path d="M8 2v18" stroke="#f0a43a" strokeWidth="2.5" /><path d="M14 2v18" stroke="#4cc777" strokeWidth="2.5" /></svg>
          <span className="font-bold tracking-tight text-[15px]">Clipestry</span>
          <span className="text-[13px] text-slate-300 hidden xl:inline">AWS re:Invent 2026</span>
          {(cmpOk || confOk) && (
            <nav className="flex gap-1 ml-4">
              {([['conference', '① Conference', 'Tell us about you, choose talks to scan, check your topics once for all talks'], ['single', '② Single video', 'Watch one talk with the concept map, timeline and spoken alerts'], ['compare', '③ Lang Compare', 'Compare the same event in two languages']] as const).filter(([k]) => k === 'single' || (k === 'compare' ? cmpOk : confOk)).map(([k, n, tip]) => (
                <button key={k} title={tip} onClick={() => setView(k)}
                  className={`btn !text-[13px] ${view === k ? 'btn-primary' : ''}`}>{n}</button>))}
            </nav>)}
        </div>
        <div className="flex items-center gap-3">
          {source === 'fixture' && <span className="text-xs px-2 py-1 rounded-full border border-want/50 text-want bg-want/10" title="Gemini could not be reached, so earlier results are shown">Showing saved results (live search unavailable)</span>}
        </div>
      </header>
      {cmpOk && (  /* stays mounted (just hidden) so found pairs and compare results survive tab switches */
        <main className={`${view === 'compare' ? '' : 'hidden'} flex-1 min-h-0`}>
          <LangComparePanel defaultVideoId={graph?.video.video_id} defaultTitle={graph?.video.title} onUnavailable={() => { setCmpOk(false); setView('single') }} />
        </main>)}
      {confOk && view === 'conference' && (
        <main className="flex-1 min-h-0">
          <ConferencePanel conf={conf} setMark={setMark} why={why} about={about} setAbout={setAbout} onSuggest={suggestMarks} onOpen={openFromConference} onUnavailable={() => { setConfOk(false); setView('single') }} />
        </main>)}
      <main className={`${(view === 'compare' && cmpOk) || (view === 'conference' && confOk) ? 'hidden' : ''} flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)_400px] gap-4 px-5 py-4`}>
        <div className="min-h-0 overflow-y-auto space-y-3 pr-1">
          <HowTo steps={[
            { n: 1, title: 'Pick a talk', hint: 'Choose a talk from the list, or paste a YouTube link.', done: !!graph },
            { n: 2, title: 'Your topics', hint: 'Open “Your topics”: say what you work on and get marks suggested, or press ✓ / ★ on topics yourself.', done: Object.values(knowledge).some(v => v !== 'neutral') },
            { n: 3, title: 'Press play', hint: 'The copilot speaks at each trigger dot on the timeline. Or press ⏭ Next trigger to jump to one.', done: t > 0 || alerts.length > 0 },
            { n: 4, title: 'Click a concept or moment', hint: 'Click a map node, alert or timeline dot to jump there and get an analogy.', done: !!selected },
          ]} />
          <DiscoverySeeder graph={graph} knowledge={knowledge} error={error} onChip={onChip} onLoad={loadGraph} about={about} setAbout={setAbout} why={why}
            onSuggest={() => suggestMarks(allConcepts.map(c => ({ key: normKey(c.label), label: c.label, summary: c.summary })))} />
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
            <NowCard graph={graph} concept={center} knowledge={knowledge} analogy={analogy} analogyLoading={analogyLoading} onPick={selectConcept} onExplain={c => void explain(c)}
              onCompare={c => { setDiffA(c.id); setLeftTab('diff'); window.setTimeout(() => tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }}
              onSources={() => { setLeftTab('sources'); window.setTimeout(() => tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }} />
            <ProactiveCopilot alerts={alerts} slot={slot} queue={queue} muted={muted}
              onMute={m => { setMutedState(m); setMuted(m); mutedRef.current = m; if (m) skipCurrent(); else { const s = slotRef.current; const a = s && !s.done ? items.current.get(s.uid) : undefined; if (a) say(a) } }}
              speakingUid={speakingUid} onAlertClick={clickAlert} onReplay={a => { const x = trans[a.uid]; void speak(x ? x.headline : a.headline, lang, a.uid, a.concept_id) }}
              lang={lang} onLang={l => { setLang(l); langRef.current = l; void translateAlerts(alerts, l) }} translating={translating}
              onTranslate={() => translateAlerts(alerts, lang)} translations={trans} canTranslate={!transOff}
              onNext={nextAlert}
              onDismiss={uid => {
                setAlerts(a => a.filter(x => x.uid !== uid)); items.current.delete(uid)
                if (slotRef.current?.uid === uid) { skipCurrent(); advance(false) }
                else { q.current = q.current.filter(x => x.uid !== uid); setQueue(queueRef.current.filter(x => x !== uid)) }
              }}
              onClear={() => { stopAudio(); setAlerts([]); setSlot(null); setQueue([]); items.current.clear() }}
              onStop={() => { stopAudio(); setQueue([]); const s = slotRef.current; if (s) setSlot({ uid: s.uid, done: true }) }}
              between={<MiniMap concepts={allConcepts} edges={allEdges} knowledge={knowledge} center={center} follow={follow} onFollow={setFollow}
                onPick={c => { setFollow(false); void selectConcept(c) }} onFull={() => setMapMode(true)} />} />
          </>) : <div className="panel p-6 text-[14px] text-slate-300 leading-relaxed"><b className="text-slate-100">This side follows the talk.</b><br />Once you pick a talk: what is being discussed now, a small map around that idea, and the copilot's spoken alerts.</div>}
        </aside>
      </main>
    </div>
  )
}
