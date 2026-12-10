import { explain } from '../utils/limits'
import { useEffect, useRef, useState } from 'react'
import { api, unavailable } from '../api'
import type { Concept, Graph, KState, SessionRow } from '../types'
import { normKey } from '../types'
import AboutYou from './AboutYou'
import TopicChip, { MarkLegend } from './TopicChip'

interface Props {
  pausedMsg?: string | null   // text requests are paused (see hooks/useTextPause)
  graph: Graph | null
  knowledge: Record<string, KState>
  error: string | null
  onChip: (c: Concept, next: KState) => void
  onLoad?: (videoId: string) => Promise<boolean>
  about: string; setAbout: (s: string) => void
  onSuggest: () => Promise<number>; why: Record<string, string>
}

export default function DiscoverySeeder({ graph, knowledge, error, onChip, onLoad, about, setAbout, onSuggest, why, pausedMsg }: Props) {
  const [suggesting, setSuggesting] = useState(false)
  const [sugMsg, setSugMsg] = useState<string | null>(null)
  const suggest = async () => { setSuggesting(true); setSugMsg(null)
    let n = 0
    try { n = await onSuggest() } catch (e) { setSuggesting(false); setSugMsg((e as Error).message); return }
    setSuggesting(false)
    setSugMsg(n > 0 ? `Marked ${n} topic${n === 1 ? '' : 's'} from what you said (tagged AI). Change any that are wrong.` : 'No confident matches; mark topics yourself or add more detail.') }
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
  useEffect(() => { if (graph) { setPicked(graph.video.video_id); void refreshSessions() } }, [graph?.video.video_id])  // eslint-disable-line react-hooks/exhaustive-deps
  const pick = async (id: string) => { setPicked(id); if (id && onLoad) await onLoad(id) }
  const parseOther = async () => {
    const m = paste.trim().match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})(?![\w-])/) ?? paste.trim().match(/^([\w-]{11})$/)
    if (!m) { setPerr('Paste a YouTube URL or an 11-character video id.'); return }
    setPerr(null); setParsing(true); setSecs(0)
    timer.current = window.setInterval(() => setSecs(s => s + 1), 1000)
    const r = await api<Graph>('/api/discover', { video_id: m[1] })
    window.clearInterval(timer.current); setParsing(false)
    if (!r.ok || !r.data?.concepts?.length) { setPerr(explain(r, 'That video was not parsed.') + ' Check that it is a public YouTube video.'); return }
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
    <select className="input !w-auto min-w-0 flex-1 !py-1.5" value={picked} onChange={e => void pick(e.target.value)} aria-label="Talk">
      <option value="">Choose a talk…</option>
      {graph && !sessions.some(s => s.video_id === graph.video.video_id) && <option value={graph.video.video_id}>{graph.video.title} ({graph.concepts.length} ideas)</option>}
      {sessions.map(s => <option key={s.video_id} value={s.video_id}>{s.title} ({s.concepts} ideas)</option>)}
    </select>) : null
  const other = (
    <div className="space-y-2 pop">
      <div className="flex gap-2">
        <input className="input flex-1" placeholder="Paste a YouTube link, e.g. https://www.youtube.com/watch?v=… (Gemini watches it in about 1 minute)" value={paste} disabled={parsing}
          onChange={e => setPaste(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !parsing) void parseOther() }} />
        <button className="btn" disabled={parsing || !paste.trim()} onClick={() => void parseOther()}>{parsing ? 'Parsing…' : 'Parse'}</button>
      </div>
      {(parsing || perr) && (
        <p className={`text-[13px] ${perr ? 'text-warn' : 'text-slate-400'}`}>
          {parsing ? <><span className="inline-block w-3 h-3 mr-1.5 align-[-2px] rounded-full border-2 border-accent border-t-transparent animate-spin" />Gemini is watching the video… {secs}s (~1 min)</> : perr}
        </p>)}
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
        <div className="space-y-2 pop">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3 items-start">
            <div className="space-y-1.5">
              <p className="text-[13px] text-slate-300">Tell us about you and we'll mark topics for you to check:</p>
              <AboutYou value={about} onChange={setAbout} onSubmit={() => void suggest()} submitLabel={suggesting ? 'Suggesting…' : '✦ Suggest marks'} busy={suggesting} compact pausedMsg={pausedMsg} />
            </div>
            <div className="space-y-1.5">
              <p className="text-[13px] text-slate-300">Or mark them yourself: <MarkLegend suggested={graph.concepts.some(c => why[normKey(c.label)] && (knowledge[c.id] ?? 'neutral') !== 'neutral')} /></p>
              <div className="flex flex-wrap gap-1.5 max-h-[min(22rem,45vh)] overflow-y-auto">
                {graph.concepts.map(c => (
                  <TopicChip key={c.id} label={c.label} title={c.summary} state={knowledge[c.id] ?? 'neutral'} why={why[normKey(c.label)]} onSet={st => onChip(c, st)} />))}
              </div>
            </div>
          </div>
          {sugMsg && <p className="text-[13px] text-cyan2">{sugMsg}</p>}
        </div>)}
    </section>
  )
}
