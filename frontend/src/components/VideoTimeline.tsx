import { forwardRef, type ReactNode, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { TRIGGERS } from '../utils/triggers'
import { playCue } from '../utils/soundCues'
import type { EventClass } from '../types'
import type { Graph, KState, TrackItem } from '../types'
import { mmss } from '../utils/format'
import { LOOM } from '../theme'

/** The parts of the YouTube IFrame API we use. */
interface YTPlayer { seekTo(s: number, allowSeekAhead: boolean): void; playVideo?(): void; getCurrentTime?(): number; getDuration?(): number; destroy(): void }
interface YTApi { Player: new (el: string, opts: { videoId: string; width: string; height: string; playerVars: Record<string, number>
  events: { onReady: () => void; onStateChange: (e: { data: number }) => void } }) => YTPlayer }
declare global { interface Window { YT?: YTApi; onYouTubeIframeAPIReady?: () => void } }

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

let ytPromise: Promise<YTApi> | null = null
function loadYT(): Promise<YTApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!ytPromise) ytPromise = new Promise(res => {
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => { prev?.(); res(window.YT!) }
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s)
  })
  return ytPromise
}

type Lane = 'concept' | 'known' | 'want' | 'lineage' | 'supersedes'
// Lane 1 is what the talk covers; lanes 2-5 are the four trigger types, in the same colours as the alerts and the sound buttons.
const TRACKS: { id: Lane; name: string; sub: string; color: string; point: boolean }[] = [
  { id: 'concept', name: 'Topics in the talk', sub: 'coloured by your marks', color: LOOM.linen, point: false },
  { id: 'known', name: `${TRIGGERS.REINFORCES_KNOWN.icon} ${TRIGGERS.REINFORCES_KNOWN.name}`, sub: 'topics you marked know', color: TRIGGERS.REINFORCES_KNOWN.color, point: true },
  { id: 'want', name: `${TRIGGERS.WANT_TO_LEARN_HIT.icon} ${TRIGGERS.WANT_TO_LEARN_HIT.name}`, sub: 'topics you marked want', color: TRIGGERS.WANT_TO_LEARN_HIT.color, point: true },
  { id: 'lineage', name: `${TRIGGERS.UPDATES_PRIOR_BELIEF.icon} ${TRIGGERS.UPDATES_PRIOR_BELIEF.name}`, sub: 'papers, blogs, open source', color: TRIGGERS.UPDATES_PRIOR_BELIEF.color, point: true },
  { id: 'supersedes', name: `${TRIGGERS.LEGACY_SUPERSEDED.icon} ${TRIGGERS.LEGACY_SUPERSEDED.name}`, sub: 'what it replaces', color: TRIGGERS.LEGACY_SUPERSEDED.color, point: true },
]
const LANE_CLASS: Partial<Record<Lane, EventClass>> = { known: 'REINFORCES_KNOWN', want: 'WANT_TO_LEARN_HIT', lineage: 'UPDATES_PRIOR_BELIEF', supersedes: 'LEGACY_SUPERSEDED' }
const laneOf = (i: TrackItem & { st?: KState }): Lane => i.track === 'personal' ? (i.st === 'known' ? 'known' : 'want') : i.track
// Lane centres in px inside the lanes column (topic row 60 px: name line on top, thread centred at 42; trigger rows 36 px).
const TOPIC_Y = 42
const WEFT_LANES: Lane[] = ['known', 'want', 'lineage', 'supersedes']
const LANE_Y = [78, 114, 150, 186]
const TWIST = 'repeating-linear-gradient(115deg, rgba(0,0,0,.3) 0 2px, transparent 2px 6px)'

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
  const player = useRef<YTPlayer | null>(null)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(graph.video.duration_s || 1)
  const [ready, setReady] = useState(false)
  const cb = useRef({ onTime, onPlaying }); cb.current = { onTime, onPlaying }

  // After a jump the player can report its old position until it catches up; trust the target until it gets there (at most 15 s: a cold player can take a while to load),
  // or the clock, the Now card and the next "Next trigger" would use a stale time.
  const pending = useRef<{ s: number; until: number } | null>(null)
  // A jump sent before the player is ready (e.g. the first "Next trigger" right after loading) is kept and sent from onReady,
  // because YouTube drops seekTo/playVideo calls made before then.
  const readyRef = useRef(false)
  const queued = useRef<number | null>(null)
  const sendSeek = (s: number) => { try { player.current?.seekTo(s, true); player.current?.playVideo?.() } catch { /* ignore */ } }
  const seek = (s: number) => {
    pending.current = { s, until: Date.now() + 15000 }
    if (readyRef.current) sendSeek(s); else queued.current = s
    setT(s); cb.current.onTime(s)
  }
  useImperativeHandle(ref, () => ({ seekTo: seek }))

  useEffect(() => {
    let dead = false; let timer: number
    setReady(false); readyRef.current = false; queued.current = null
    loadYT().then(YT => {
      if (dead || !host.current) return
      host.current.innerHTML = '<div id="yt-target"></div>'
      player.current = new YT.Player('yt-target', {
        videoId: graph.video.video_id, width: '100%', height: '100%',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, disablekb: 1 },  // YouTube's own keys (M = mute) would clash with ours
        events: {
          onReady: () => {
            readyRef.current = true; setReady(true)
            const q = queued.current; queued.current = null
            if (q !== null) { pending.current = { s: q, until: Date.now() + 15000 }; sendSeek(q) }
            const d = player.current?.getDuration?.(); if (d && d > 0) setDur(d)
          },
          onStateChange: e => cb.current.onPlaying(e.data === 1),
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

  const [hover, setHover] = useState<{ s: number; label: string; color: string } | null>(null)
  const topics = useMemo(() => [...graph.concepts].sort((a, b) => a.start_s - b.start_s), [graph])
  const current = useMemo(() => topics.filter(c => activeConceptIds.has(c.id)).sort((a, b) => b.start_s - a.start_s)[0] ?? null, [topics, activeConceptIds])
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
          <div className={overlay ? 'aspect-video w-full' : 'aspect-video w-full max-w-[calc(42vh*16/9)]'}><div ref={host} className="w-full h-full [&>iframe]:w-full [&>iframe]:h-full [&>div]:w-full [&>div]:h-full" /></div></div>
        {!ready && <div className="absolute inset-0 grid place-items-center text-xs text-slate-300 pointer-events-none">Loading player…</div>}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{graph.video.title}</div>
          <div className="text-[13px] text-slate-300 truncate">{graph.video.channel} · <span className="font-mono">{mmss(t)} / {mmss(dur)}</span></div>
        </div>
        {onToggleMap && <button className="btn shrink-0" onClick={onToggleMap} title="Show the full concept map over the video; the video keeps playing in the corner (M, Esc to close)">{overlay ? '▢ Back to video' : '🗺 Full map'} <kbd className="ml-1 px-1.5 rounded bg-white/10 border border-white/20 text-xs font-mono">{overlay ? 'Esc' : 'M'}</kbd></button>}
        {onSimulate && <button className="btn btn-primary shrink-0" disabled={simulating} onClick={onSimulate} title="Skip the video to the next moment where the copilot speaks up, and play that alert">⏭ Next trigger</button>}
      </div>
      <div className="panel loom p-3 select-none">
        {/* The talk is the warp: one thread of topics, coloured by your marks. Each trigger lane is a thread in its
            trigger colour; hovering a moment draws where it crosses the topic thread. */}
        <div className="grid grid-cols-[176px_minmax(0,1fr)] gap-x-3">
          <div>
            {TRACKS.map(tr => (
              <div key={tr.id} className={`${tr.id === 'concept' ? 'h-[60px]' : 'h-9'} flex flex-col justify-center leading-tight`}>
                <div className="text-[13px] font-semibold flex items-center gap-1" style={{ color: tr.color }}>{tr.name}
                  {LANE_CLASS[tr.id] && <button type="button" className="ml-auto w-5 h-5 rounded-full grid place-items-center text-[11px] border border-white/15 text-slate-300 hover:text-slate-50 hover:border-white/40" title="Hear this trigger's sound" aria-label={`Hear the ${tr.name} sound`} onClick={() => playCue(LANE_CLASS[tr.id]!, true)}>▶</button>}</div>
                <div className="text-xs text-slate-400">{tr.sub}</div>
              </div>))}
          </div>
          <div className="relative" onMouseLeave={() => setHover(null)}>
            {TRACKS.map(tr => tr.id === 'concept' ? (
              <div key={tr.id} className="h-[60px] flex flex-col justify-center">
                <div className="h-6 text-[13px] leading-6 truncate" aria-live="polite">
                  {hover ? <><span className="text-slate-400">{mmss(hover.s)} </span><b style={{ color: hover.color }}>{hover.label}</b></>
                    : current ? <><span className="text-slate-400">Now: </span><b className="text-slate-100">{current.label}</b></>
                    : <span className="text-slate-400">Hover the thread to see each topic; click to jump.</span>}
                </div>
                <div className="relative h-7 cursor-pointer" onClick={seekFromBar}>
                  <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-px bg-white/15" />
                  {topics.map(c => {
                    const st = knowledge[c.id], on = activeConceptIds.has(c.id)
                    const col = st === 'want' ? TRIGGERS.WANT_TO_LEARN_HIT.color : st === 'known' ? TRIGGERS.REINFORCES_KNOWN.color : LOOM.thread
                    return (
                      <button key={c.id} aria-label={`${c.label} at ${mmss(c.start_s)}`}
                        onClick={e => { e.stopPropagation(); onSeekItem({ track: 'concept', ref_id: c.id, label: c.label, start_s: c.start_s, end_s: c.end_s }) }}
                        onMouseEnter={() => setHover({ s: c.start_s, label: c.label, color: col })}
                        className={`absolute top-1/2 -translate-y-1/2 rounded-full transition-[height] ${on ? 'h-3 ring-1 ring-white' : 'h-2 hover:h-3'}`}
                        style={{ left: pct(c.start_s), width: `max(8px, calc(${pct(Math.max(0, c.end_s - c.start_s))} - 2px))`, backgroundColor: col, backgroundImage: TWIST, opacity: on ? 1 : st ? 0.9 : 0.55 }} />)
                  })}
                </div>
              </div>
            ) : (
              <div key={tr.id} className="relative h-9 cursor-pointer" onClick={seekFromBar}>
                <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-0.5 rounded-full" style={{ background: tr.color, opacity: 0.35 }} />
                {items.filter(i => laneOf(i) === tr.id).map((i, k) => (
                  <button key={k} title={`${tr.name} at ${mmss(i.start_s)}: ${i.label}. Click to jump here and hear this alert`}
                    onClick={e => { e.stopPropagation(); onSeekItem(i) }}
                    onMouseEnter={() => setHover({ s: i.start_s, label: i.label, color: tr.color })}
                    className="absolute z-10 top-1/2 -translate-y-1/2 -ml-[7px] w-3.5 h-3.5 rounded-full ring-2 ring-ink-900 hover:scale-125 transition-transform"
                    style={{ left: pct(i.start_s), background: tr.color }} />))}
              </div>))}
            {/* Wefts: each moment is a thread in its trigger colour rising to the topic it belongs to,
                alternately over and under the trigger threads it crosses (a warp piece is redrawn on top for "under"). */}
            <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible" aria-hidden="true">
              {items.filter(i => laneOf(i) !== 'concept').map((i, k) => {
                const li = WEFT_LANES.indexOf(laneOf(i)), y0 = LANE_Y[li], col = TRACKS[li + 1].color
                const lit = hover ? Math.abs(hover.s - i.start_s) < 1 && hover.color === col : false
                return (
                  <svg key={k} x={pct(i.start_s)} overflow="visible">
                    <line x1={0} x2={0} y1={y0 - 8} y2={TOPIC_Y + 5} stroke={col} strokeWidth={lit ? 3 : 2} strokeOpacity={lit ? 1 : 0.55} strokeLinecap="round" />
                    {WEFT_LANES.slice(0, li).reverse().map((_, n) => n % 2 === 1 && (
                      <g key={n}>
                        <line x1={-5} x2={5} y1={LANE_Y[li - 1 - n]} y2={LANE_Y[li - 1 - n]} stroke={LOOM.panel} strokeWidth={5} />
                        <line x1={-6} x2={6} y1={LANE_Y[li - 1 - n]} y2={LANE_Y[li - 1 - n]} stroke={TRACKS[li - n].color} strokeOpacity={0.6} strokeWidth={2} />
                      </g>))}
                  </svg>)
              })}
            </svg>
            <div className="absolute top-6 bottom-0 w-0.5 bg-slate-100 pointer-events-none" style={{ left: pct(t) }}>
              <div className="absolute -top-1 -left-[3px] w-[7px] h-[7px] rounded-full bg-slate-100" />
            </div>
          </div>
        </div>
      </div>
      <p className="text-[13px] text-slate-300 leading-snug max-w-[62ch]">
        <b className="text-slate-100">Triggers</b> are the dots on the coloured threads: the moments the copilot speaks up, with a matching sound. Click any dot to jump there and hear that alert, or press <b className="text-slate-100">⏭ Next trigger</b>. The ✓ and ★ dots appear after you mark topics in step 2; 📚 and ⚠ are always on.
      </p>
    </div>
  )
})
export default VideoTimeline
