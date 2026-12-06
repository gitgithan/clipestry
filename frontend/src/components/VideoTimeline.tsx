import { forwardRef, type ReactNode, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { TRIGGERS } from '../utils/triggers'
import { playCue } from '../utils/soundCues'
import type { EventClass } from '../types'
import type { Graph, KState, TrackItem } from '../types'

declare global { interface Window { YT?: any; onYouTubeIframeAPIReady?: () => void } }

export interface VideoHandle { seekTo: (s: number) => void }
interface Props {
  graph: Graph
  knowledge: Record<string, KState>
  activeConceptIds: Set<string>
  onTime: (t: number) => void
  onPlaying: (p: boolean) => void
  onSimulate?: () => void
  simulating?: boolean
  onSeekItem: (item: TrackItem) => void
  /** Map mode: this fills the video area and the player shrinks to a corner without reloading. */
  overlay?: ReactNode
  onToggleMap?: () => void
}

let ytPromise: Promise<any> | null = null
function loadYT(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!ytPromise) ytPromise = new Promise(res => {
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => { prev?.(); res(window.YT) }
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s)
  })
  return ytPromise
}

type Lane = 'concept' | 'known' | 'want' | 'lineage' | 'supersedes'
// Lane 1 is what the talk covers; lanes 2-5 are the four trigger types, in the same colours as the alerts and the sound buttons.
const TRACKS: { id: Lane; name: string; sub: string; color: string; point: boolean }[] = [
  { id: 'concept', name: 'Topics in the talk', sub: 'what is covered when', color: '#5b9bff', point: false },
  { id: 'known', name: `${TRIGGERS.REINFORCES_KNOWN.icon} ${TRIGGERS.REINFORCES_KNOWN.name}`, sub: 'topics you marked know', color: TRIGGERS.REINFORCES_KNOWN.color, point: true },
  { id: 'want', name: `${TRIGGERS.WANT_TO_LEARN_HIT.icon} ${TRIGGERS.WANT_TO_LEARN_HIT.name}`, sub: 'topics you marked want', color: TRIGGERS.WANT_TO_LEARN_HIT.color, point: true },
  { id: 'lineage', name: `${TRIGGERS.UPDATES_PRIOR_BELIEF.icon} ${TRIGGERS.UPDATES_PRIOR_BELIEF.name}`, sub: 'papers, blogs, open source', color: TRIGGERS.UPDATES_PRIOR_BELIEF.color, point: true },
  { id: 'supersedes', name: `${TRIGGERS.LEGACY_SUPERSEDED.icon} ${TRIGGERS.LEGACY_SUPERSEDED.name}`, sub: 'what it replaces', color: TRIGGERS.LEGACY_SUPERSEDED.color, point: true },
]
const LANE_CLASS: Partial<Record<Lane, EventClass>> = { known: 'REINFORCES_KNOWN', want: 'WANT_TO_LEARN_HIT', lineage: 'UPDATES_PRIOR_BELIEF', supersedes: 'LEGACY_SUPERSEDED' }
const laneOf = (i: TrackItem & { st?: KState }): Lane => i.track === 'personal' ? (i.st === 'known' ? 'known' : 'want') : i.track
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

const VideoTimeline = forwardRef<VideoHandle, Props>(function VideoTimeline(
  { graph, knowledge, activeConceptIds, onTime, onPlaying, onSimulate, simulating, onSeekItem, overlay, onToggleMap }, ref) {
  const box = useRef<HTMLDivElement>(null)
  // Clicking the video moves keyboard focus into the YouTube iframe, where our shortcuts never arrive.
  // Hand focus back to the page right after; clicks on the player (play/pause) still work.
  useEffect(() => {
    const onBlur = () => window.setTimeout(() => {
      const el = document.activeElement
      if (el instanceof HTMLIFrameElement && host.current?.contains(el)) el.blur()
    }, 0)
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [])
  useEffect(() => { if (overlay) box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }, [!!overlay])  // eslint-disable-line react-hooks/exhaustive-deps
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<any>(null)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(graph.video.duration_s || 1)
  const [ready, setReady] = useState(false)
  const cb = useRef({ onTime, onPlaying }); cb.current = { onTime, onPlaying }

  // After a jump the player can report its old position until it catches up; trust the target until it gets there (at most 15 s: a cold player can take a while to load),
  // or the clock, the Now card and the next "Next trigger" would use a stale time.
  const pending = useRef<{ s: number; until: number } | null>(null)
  const seek = (s: number) => { pending.current = { s, until: Date.now() + 15000 }; try { player.current?.seekTo(s, true); player.current?.playVideo?.() } catch { /* ignore */ } setT(s); cb.current.onTime(s) }
  useImperativeHandle(ref, () => ({ seekTo: seek }))

  useEffect(() => {
    let dead = false; let timer: number
    setReady(false)
    loadYT().then(YT => {
      if (dead || !host.current) return
      host.current.innerHTML = '<div id="yt-target"></div>'
      player.current = new YT.Player('yt-target', {
        videoId: graph.video.video_id, width: '100%', height: '100%',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, disablekb: 1 },  // YouTube's own keys (M = mute) would clash with ours
        events: {
          onReady: () => { setReady(true); const d = player.current?.getDuration?.(); if (d > 0) setDur(d) },
          onStateChange: (e: any) => cb.current.onPlaying(e.data === 1),
        },
      })
      timer = window.setInterval(() => {
        const p = player.current
        if (p?.getCurrentTime) {
          const c = p.getCurrentTime(), pd = pending.current
          if (pd) { if (Date.now() < pd.until && Math.abs(c - pd.s) > 2) return; pending.current = null }
          setT(c); cb.current.onTime(c)
        }
      }, 250)
    }).catch(() => {})
    return () => { dead = true; clearInterval(timer); try { player.current?.destroy() } catch { /* */ } player.current = null }
  }, [graph.video.video_id])

  useEffect(() => { setDur(graph.video.duration_s || 1) }, [graph.video.duration_s])

  // Personal track: derived from the user's chips; falls back to backend items when no chips are set.
  const items = useMemo(() => {
    const base = graph.timeline_tracks.filter(i => i.track !== 'personal')
    const mine = graph.concepts.filter(c => (knowledge[c.id] ?? 'neutral') !== 'neutral')
      .map<TrackItem & { st: KState }>(c => ({ track: 'personal', ref_id: c.id, label: c.label, start_s: c.start_s, end_s: c.end_s, st: knowledge[c.id] }))
    return [...base, ...mine] as (TrackItem & { st?: KState })[]
  }, [graph, knowledge])

  const pct = (s: number) => `${Math.min(100, Math.max(0, (s / dur) * 100))}%`
  const seekFromBar = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const s = ((e.clientX - r.left) / r.width) * dur
    seek(s)
  }

  return (
    <div className="space-y-3">
      <div ref={box} className={`panel overflow-hidden relative scroll-mt-3 ${overlay ? 'h-[min(620px,64vh)]' : ''}`}>
        {overlay ? <div className="absolute inset-0">{overlay}</div> : null}
        {/* Same elements in both modes (only classes change), so the YouTube player keeps playing when it shrinks. */}
        <div className={overlay ? 'absolute right-3 bottom-14 z-20 w-[320px] rounded-lg overflow-hidden ring-2 ring-accent shadow-2xl bg-black' : 'bg-black flex justify-center'}>
          {overlay ? <button onClick={onToggleMap} className="w-full text-left px-2.5 py-1 text-xs font-semibold bg-accent text-ink-950" title="Back to the full-size video (Esc)">▢ Back to video · Esc</button> : null}
          <div className={overlay ? 'aspect-video w-full' : 'aspect-video w-full max-w-[calc(50vh*16/9)]'}><div ref={host} className="w-full h-full [&>iframe]:w-full [&>iframe]:h-full [&>div]:w-full [&>div]:h-full" /></div></div>
        {!ready && <div className="absolute inset-0 grid place-items-center text-xs text-slate-300 pointer-events-none">Loading player…</div>}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{graph.video.title}</div>
          <div className="text-[13px] text-slate-300 truncate">{graph.video.channel} · <span className="font-mono">{fmt(t)} / {fmt(dur)}</span></div>
        </div>
        {onToggleMap && <button className="btn shrink-0" onClick={onToggleMap} title="Show the full concept map over the video; the video keeps playing in the corner (M, Esc to close)">{overlay ? '▢ Back to video' : '🗺 Full map'} <kbd className="ml-1 px-1.5 rounded bg-white/10 border border-white/20 text-xs font-mono">{overlay ? 'Esc' : 'M'}</kbd></button>}
        {onSimulate && <button className="btn btn-primary shrink-0" disabled={simulating} onClick={onSimulate} title="Skip the video to the next moment where the copilot speaks up, and play that alert">⏭ Next trigger</button>}
      </div>
      <div className="panel p-3 select-none relative">
        <div className="grid grid-cols-[176px_1fr] gap-x-3 gap-y-1.5">
          {TRACKS.map(tr => (
            <div key={tr.id} className="contents">
              <div className="self-center leading-tight"><div className="text-[13px] font-semibold flex items-center gap-1" style={{ color: tr.color }}>{tr.name}
                {LANE_CLASS[tr.id] && <button type="button" className="ml-auto w-5 h-5 rounded-full grid place-items-center text-[11px] border border-white/15 text-slate-300 hover:text-slate-50 hover:border-white/40" title="Hear this trigger's sound" aria-label={`Hear the ${tr.name} sound`} onClick={() => playCue(LANE_CLASS[tr.id]!, true)}>▶</button>}</div><div className="text-xs text-slate-400">{tr.sub}</div></div>
              <div className="relative h-7 rounded-md bg-ink-900/80 cursor-pointer overflow-hidden" onClick={seekFromBar}>
                {items.filter(i => laneOf(i) === tr.id).map((i, k) => {
                  const point = tr.point
                  const left = pct(i.start_s)
                  const w = point ? undefined : `max(6px, ${pct(Math.max(0, i.end_s - i.start_s))})`
                  const active = activeConceptIds.has(i.ref_id)
                  const col = i.st === 'want' ? TRIGGERS.WANT_TO_LEARN_HIT.color : i.st === 'known' ? TRIGGERS.REINFORCES_KNOWN.color : tr.color
                  return (
                    <button key={k} title={point ? `${tr.name} at ${fmt(i.start_s)}: ${i.label}. Click to jump here and hear this alert` : `${i.label} · ${fmt(i.start_s)}`}
                      onClick={e => { e.stopPropagation(); onSeekItem(i) }}
                      className={`absolute top-1 bottom-1 rounded text-[13px] font-medium px-1 truncate text-left transition hover:brightness-125 ${point ? 'w-3.5 h-3.5 !top-1/2 !bottom-auto -translate-y-1/2 -ml-[7px] rounded-full px-0 ring-1 ring-white/40 hover:ring-2 hover:ring-white hover:scale-125 cursor-pointer' : ''} ${active ? 'ring-1 ring-white' : ''}`}
                      style={{ left, width: w, background: col + (active ? 'ff' : '66'), color: active ? '#0e1116' : '#e9edf3' }}>
                      {point ? '' : i.label}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="absolute inset-y-3 left-[162px] right-3 pointer-events-none">
          <div className="absolute top-0 bottom-0 w-0.5 bg-slate-100 shadow-[0_0_8px_2px_rgba(255,255,255,.5)]" style={{ left: pct(t) }}>
            <div className="absolute -top-1 -left-[3px] w-[7px] h-[7px] rounded-full bg-slate-100" />
          </div>
        </div>
      </div>
      <p className="text-[13px] text-slate-300 leading-snug max-w-[80ch]">
        <b className="text-slate-100">Triggers</b> are the dots in lanes 2-5: the moments the copilot speaks up, with a matching sound. Click any dot to jump there and hear that alert, or press <b className="text-slate-100">⏭ Next trigger</b>. The ✓ and ★ dots appear after you mark topics in step 2; 📚 and ⚠ are always on.
      </p>
    </div>
  )
})
export default VideoTimeline
