import { useState } from 'react'
import type { Concept, Graph, KState } from '../types'

const NEXT: Record<KState, KState> = { neutral: 'known', known: 'want', want: 'neutral' }
const CHIP: Record<KState, string> = {
  neutral: 'border-white/10 bg-ink-700/70 text-slate-400 hover:border-white/25',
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
}

export default function DiscoverySeeder({ graph, knowledge, loading, error, onDiscover, onChip }: Props) {
  const [channel, setChannel] = useState('https://www.youtube.com/@AWSEventsChannel')
  const [event, setEvent] = useState('https://reinvent.awsevents.com/')
  return (
    <section className="panel p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="label">1 · Discover</span>
        {graph?.match && <span className="text-[10px] text-slate-400">match <b className="text-accent">{Math.round(graph.match.score * (graph.match.score <= 1 ? 100 : 1))}%</b></span>}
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
      {graph && (
        <div className="space-y-1.5 pop">
          <div className="flex items-center justify-between">
            <span className="label">2 · What do you already know? <span className="normal-case tracking-normal text-slate-600">click to cycle</span></span>
            <span className="text-[10px] text-slate-500"><span className="text-known">✓ already know</span> · <span className="text-want">★ want to learn</span></span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {graph.concepts.map(c => {
              const s = knowledge[c.id] ?? 'neutral'
              return (
                <button key={c.id} title={c.summary} onClick={() => onChip(c, NEXT[s])}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition active:scale-95 ${CHIP[s]}`}>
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
