import { useEffect, useRef, useState } from 'react'
import { api, unavailable } from '../api'
import type { Concept, Graph, KState, SessionRow } from '../types'

const NEXT: Record<KState, KState> = { neutral: 'known', known: 'want', want: 'neutral' }
const CHIP: Record<KState, string> = {
  neutral: 'border-white/25 bg-ink-700 text-slate-200 hover:border-white/50',
  known: 'border-known/60 bg-known/15 text-known',
  want: 'border-want/70 bg-want/15 text-want',
}
const ICON: Record<KState, string> = { neutral: '○', known: '✓', want: '★' }

interface Props {
  graph: Graph | null
  knowledge: Record<string, KState>
  loading: boolean
  error: string | null
  onDiscover: (channel: string, event: string) => void
  onChip: (c: Concept, next: KState) => void
  onLoad?: (videoId: string) => Promise<boolean>
}

export default function DiscoverySeeder({ graph, knowledge, loading, error, onDiscover, onChip, onLoad }: Props) {
  const [channel, setChannel] = useState('https://www.youtube.com/@AWSEventsChannel')
  const [event, setEvent] = useState('https://reinvent.awsevents.com/')
  const [sessions, setSessions] = useState<SessionRow[] | null>(null)
  const [picked, setPicked] = useState('')
  const [paste, setPaste] = useState('')
  const [parsing, setParsing] = useState(false)
  const [secs, setSecs] = useState(0)
  const [perr, setPerr] = useState<string | null>(null)
  const timer = useRef(0)
  const refreshSessions = async () => {
    const r = await api<{ sessions: SessionRow[] }>('/api/sessions')
    if (r.ok && r.data?.sessions) setSessions(r.data.sessions); else if (unavailable(r)) setSessions(null)
  }
  useEffect(() => { void refreshSessions() }, [])
  useEffect(() => { if (graph) setPicked(graph.video.video_id) }, [graph?.video.video_id])
  const pick = async (id: string) => { setPicked(id); if (id && onLoad) await onLoad(id) }
  const parseOther = async () => {
    const m = paste.trim().match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})(?![\w-])/) ?? paste.trim().match(/^([\w-]{11})$/)
    if (!m) { setPerr('Paste a YouTube URL or an 11-character video id.'); return }
    setPerr(null); setParsing(true); setSecs(0)
    timer.current = window.setInterval(() => setSecs(s => s + 1), 1000)
    const r = await api<Graph>('/api/discover', { video_id: m[1] })
    window.clearInterval(timer.current); setParsing(false)
    if (!r.ok || !r.data?.concepts?.length) { setPerr(`Parse failed (${r.status || 'network'}). Check the id and try again.`); return }
    await refreshSessions()
    if (onLoad) await onLoad(m[1])
    setPicked(m[1]); setPaste('')
  }
  // Compact once a talk is open: one row with the talk, your topic counts and "another video"; details expand on demand.
  const nKnow = graph ? graph.concepts.filter(c => knowledge[c.id] === 'known').length : 0
  const nWant = graph ? graph.concepts.filter(c => knowledge[c.id] === 'want').length : 0
  const [topicsOpen, setTopicsOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  useEffect(() => { setTopicsOpen(!!graph && nKnow + nWant === 0) }, [graph?.video.video_id])  // eslint-disable-line react-hooks/exhaustive-deps
  const select = sessions && sessions.length > 0 && onLoad ? (
    <select className="input !w-auto min-w-0 flex-1 !py-1.5" value={picked} onChange={e => void pick(e.target.value)} aria-label="Pre-parsed videos">
      <option value="">Choose a parsed video…</option>
      {sessions.map(s => <option key={s.video_id} value={s.video_id}>{s.preparsed ? '★ ' : ''}{s.title} ({s.concepts} concepts)</option>)}
    </select>) : null
  const other = (
    <div className="space-y-2 pop">
      <div className="flex gap-2">
        <input className="input flex-1" placeholder="Paste a YouTube URL or 11-char id to parse it (~1 min)" value={paste} disabled={parsing}
          onChange={e => setPaste(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !parsing) void parseOther() }} />
        <button className="btn" disabled={parsing || !paste.trim()} onClick={() => void parseOther()}>{parsing ? 'Parsing…' : 'Parse'}</button>
      </div>
      {(parsing || perr) && (
        <p className={`text-[13px] ${perr ? 'text-warn' : 'text-slate-400'}`}>
          {parsing ? <><span className="inline-block w-3 h-3 mr-1.5 align-[-2px] rounded-full border-2 border-accent border-t-transparent animate-spin" />Gemini is watching the video… {secs}s (~1 min)</> : perr}
        </p>)}
      <details className="text-[13px]">
        <summary className="cursor-pointer text-slate-300 hover:text-slate-100">Or discover a talk from a channel and event page</summary>
        <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center mt-2">
          <input className="input" aria-label="YouTube channel" value={channel} onChange={e => setChannel(e.target.value)} />
          <input className="input" aria-label="Event URL" value={event} onChange={e => setEvent(e.target.value)} />
          <button className="btn btn-primary" disabled={loading} onClick={() => onDiscover(channel, event)}>{loading ? 'Discovering…' : 'Discover'}</button>
        </div>
      </details>
      {error && <p className="text-xs text-warn">{error}</p>}
    </div>)
  return (
    <section className="panel px-3 py-2.5 space-y-2.5">
      <div className="flex items-center gap-2">
        <span className="label shrink-0">Talk</span>
        {select}
        {graph && (
          <button className={`btn !py-1.5 shrink-0 ${topicsOpen ? '!border-accent' : ''}`} onClick={() => setTopicsOpen(o => !o)} aria-expanded={topicsOpen}
            title="Mark the topics you know or want to learn; triggers and analogies use them">
            Your topics: <b className="text-known">{nKnow} ✓</b> <b className="text-want">{nWant} ★</b> <span className="text-slate-300">{topicsOpen ? '▴' : '▾'}</span></button>)}
        <button className={`btn !py-1.5 shrink-0 ${moreOpen || !graph ? '!border-accent' : ''}`} onClick={() => setMoreOpen(o => !o)} aria-expanded={moreOpen || !graph}>+ Another video</button>
      </div>
      {(moreOpen || !graph) && other}
      {graph && topicsOpen && (
        <div className="space-y-1.5 pop">
          <p className="text-[13px] text-slate-300">Click a topic: once = <span className="text-known">✓ know</span>, twice = <span className="text-want">★ want to learn</span>.</p>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {graph.concepts.map(c => {
              const s = knowledge[c.id] ?? 'neutral'
              return (
                <button key={c.id} title={c.summary} onClick={() => onChip(c, NEXT[s])}
                  className={`px-2.5 py-1 rounded-full border text-[13px] font-medium transition active:scale-95 ${CHIP[s]}`}>
                  <span className="mr-1 opacity-80">{ICON[s]}</span>{c.label}
                </button>)
            })}
          </div>
        </div>)}
    </section>
  )
}
