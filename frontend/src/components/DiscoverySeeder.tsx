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
  return (
    <section className="panel p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="label flex items-center gap-2"><i className="not-italic w-5 h-5 rounded-full bg-accent text-ink-950 grid place-items-center text-xs font-bold">1</i>Pick a talk</span>
        {graph?.match && <span className="text-xs text-slate-400">match <b className="text-accent">{Math.round(graph.match.score * (graph.match.score <= 1 ? 100 : 1))}%</b></span>}
      </div>
      <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
        <label className="space-y-1"><span className="label">YouTube channel</span>
          <input className="input" value={channel} onChange={e => setChannel(e.target.value)} /></label>
        <label className="space-y-1"><span className="label">Event URL</span>
          <input className="input" value={event} onChange={e => setEvent(e.target.value)} /></label>
        <button className="btn btn-primary h-[30px]" disabled={loading} onClick={() => onDiscover(channel, event)}>
          {loading ? 'Discovering…' : 'Discover'}
        </button>
      </div>
      {error && <p className="text-xs text-warn">{error}</p>}
      {sessions && sessions.length > 0 && onLoad && (
        <div className="grid grid-cols-[1fr_1fr] gap-2 items-end">
          <label className="space-y-1"><span className="label">Pre-parsed videos</span>
            <select className="input" value={picked} onChange={e => void pick(e.target.value)}>
              <option value="">Choose a parsed video…</option>
              {sessions.map(s => <option key={s.video_id} value={s.video_id}>{s.preparsed ? '★ ' : ''}{s.title} ({s.concepts} concepts)</option>)}
            </select></label>
          <div className="space-y-1"><span className="label">Parse another video</span>
            <div className="flex gap-2">
              <input className="input flex-1" placeholder="YouTube URL or 11-char id" value={paste} disabled={parsing}
                onChange={e => setPaste(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !parsing) void parseOther() }} />
              <button className="btn h-[30px]" disabled={parsing || !paste.trim()} onClick={() => void parseOther()}>{parsing ? 'Parsing…' : 'Parse'}</button>
            </div></div>
          {(parsing || perr) && (
            <p className={`col-span-2 text-[13px] ${perr ? 'text-warn' : 'text-slate-400'}`}>
              {parsing ? <><span className="inline-block w-3 h-3 mr-1.5 align-[-2px] rounded-full border-2 border-accent border-t-transparent animate-spin" />Gemini is watching the video… {secs}s (~1 min)</> : perr}
            </p>)}
        </div>)}
      {graph && (
        <div className="space-y-1.5 pop">
          <div className="flex items-center justify-between">
            <span className="label flex items-center gap-2"><i className="not-italic w-5 h-5 rounded-full bg-accent text-ink-950 grid place-items-center text-xs font-bold">2</i>What do you already know? <span className="normal-case tracking-normal text-slate-300 font-normal">click a topic: once = ✓ know, twice = ★ want to learn</span></span>
            <span className="text-xs text-slate-300"><span className="text-known">✓ already know</span> · <span className="text-want">★ want to learn</span></span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {graph.concepts.map(c => {
              const s = knowledge[c.id] ?? 'neutral'
              return (
                <button key={c.id} title={c.summary} onClick={() => onChip(c, NEXT[s])}
                  className={`px-2.5 py-1 rounded-full border text-[13px] font-medium transition active:scale-95 ${CHIP[s]}`}>
                  <span className="mr-1 opacity-80">{ICON[s]}</span>{c.label}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
