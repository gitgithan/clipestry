import { useMemo, useRef, useState } from 'react'
import { api } from './api'
import type { Analogy, Concept, Graph, KState, Source, TrackItem } from './types'
import DiscoverySeeder from './components/DiscoverySeeder'
import VideoTimeline, { type VideoHandle } from './components/VideoTimeline'
import ConceptGraph2D from './components/ConceptGraph2D'
import PlaytestNote from './components/PlaytestNote'
import { CUES, playCue } from './utils/soundCues'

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
  const sid = graph?.video.video_id ?? ''

  const discover = async (channel: string, event: string) => {
    setLoading(true); setError(null)
    const r = await api<Graph>('/api/discover', { youtube_channel_url: channel, event_url: event })
    setLoading(false)
    if (!r.ok || !r.data) { setError(`Discovery failed (${r.status || 'network'}). Is the backend running on :8080?`); return }
    setGraph(r.data); setKnowledge({}); setSelected(null); setAnalogy(null)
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
  }

  const activeConceptIds = useMemo(() => new Set((graph?.concepts ?? []).filter(c => t >= c.start_s && t < c.end_s).map(c => c.id)), [graph, t])

  const selectConcept = async (c: Concept) => {
    setSelected(c); setAnalogy(null); video.current?.seekTo(c.start_s)
    setAnalogyLoading(true)
    const r = await api<{ analogies: Analogy[] }>('/api/analogies', { session_id: sid, concept_ids: [c.id] })
    setAnalogyLoading(false)
    setAnalogy(r.data?.analogies?.find(a => a.concept_id === c.id) ?? r.data?.analogies?.[0] ?? null)
  }
  const seekItem = (i: TrackItem) => {
    video.current?.seekTo(i.start_s)
    const c = graph?.concepts.find(x => x.id === i.ref_id); if (c) void selectConcept(c)
  }

  const source: Source | null = graph?.source ?? null

  return (
    <div className="h-full flex flex-col">
      <header className="h-12 shrink-0 flex items-center justify-between px-5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-md bg-gradient-to-br from-accent to-cyan2 shadow-glow" />
          <span className="font-bold tracking-tight text-[15px]">Clipestry</span>
          <span className="text-[11px] text-slate-500 hidden md:inline">weave a talk into what you already know</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1" title="Audition sound cues">
            <span className="label mr-1">Test sounds</span>
            {(Object.keys(CUES) as (keyof typeof CUES)[]).map(k => (
              <button key={k} className="btn !px-2 !py-1 !text-[10px]" title={CUES[k].desc} onClick={() => playCue(k, true)}>{CUES[k].label}</button>
            ))}
          </div>
          <span className={`font-mono text-[10px] px-2 py-1 rounded-full border ${source === 'live' ? 'border-known/50 text-known bg-known/10' : 'border-want/40 text-want bg-want/10'}`}>
            source: {source ?? '—'}
          </span>
        </div>
      </header>
      <main className="flex-1 min-h-0 grid grid-cols-[minmax(420px,5fr)_7fr] gap-3 p-3">
        <div className="min-h-0 overflow-y-auto space-y-3 pr-1">
          <DiscoverySeeder graph={graph} knowledge={knowledge} loading={loading} error={error} onDiscover={discover} onChip={onChip} />
          {graph ? (
            <VideoTimeline ref={video} graph={graph} knowledge={knowledge} activeConceptIds={activeConceptIds}
              onTime={setT} onPlaying={() => {}} onSeekItem={seekItem} />
          ) : (
            <div className="panel p-10 text-center text-sm text-slate-500">Hit <b className="text-accent">Discover</b> to find your talk.</div>
          )}
        </div>
        <div className="min-h-0 flex flex-col gap-3">
          <div className="panel flex-1 min-h-0 overflow-hidden">
            {graph ? (
              <ConceptGraph2D concepts={graph.concepts} edges={graph.edges} supersedes={graph.supersedes} knowledge={knowledge}
                activeIds={activeConceptIds} hotIds={new Set()} hotEdges={new Set()} newIds={new Set()}
                selected={selected} analogy={analogy} analogyLoading={analogyLoading}
                onNodeClick={selectConcept} onCloseCard={() => setSelected(null)} />
            ) : <div className="h-full grid place-items-center text-sm text-slate-600">Concept graph appears here</div>}
          </div>
        </div>
      </main>
      <PlaytestNote getState={() => ({ session_id: sid, knowledge, selected: selected?.id ?? null, source })} getTime={() => t} />
    </div>
  )
}
