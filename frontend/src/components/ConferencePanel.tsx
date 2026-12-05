import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, unavailable } from '../api'
import type { ConfPool, ConfStatus, KState } from '../types'

const NEXT: Record<KState, KState> = { neutral: 'known', known: 'want', want: 'neutral' }
const CHIP: Record<KState, string> = {
  neutral: 'border-white/10 bg-ink-700/70 text-slate-400 hover:border-white/25',
  known: 'border-known/60 bg-known/15 text-known',
  want: 'border-want/70 bg-want/15 text-want',
}
const ICON: Record<KState, string> = { neutral: '○', known: '✓', want: '★' }
const dur = (s: number | null) => s ? (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : `${Math.round(s / 60)} min`) : '?'
const BAR: Record<string, string> = { queued: 'bg-slate-500', parsing: 'bg-accent', done: 'bg-known', failed: 'bg-warn', skipped: 'bg-slate-600' }
/** Rough expected parse time (s) for the progress bar. */
const expect = (d: number | null) => (d && d > 1800 ? 120 : 55)

export async function probeConference(): Promise<boolean> {
  return !unavailable(await api('/api/conference/status'))
}

interface Props { conf: Record<string, KState>; setConf: (k: Record<string, KState>) => void; onOpen: (videoId: string) => void; onUnavailable: () => void }

export default function ConferencePanel({ conf, setConf, onOpen, onUnavailable }: Props) {
  const [status, setStatus] = useState<ConfStatus | null>(null)
  const [pool, setPool] = useState<ConfPool | null>(null)
  const [scanning, setScanning] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [, tick] = useState(0)
  const doneSeen = useRef(-1)
  const saver = useRef(0)

  const refresh = useCallback(async () => {
    const r = await api<ConfStatus>('/api/conference/status')
    if (unavailable(r)) { onUnavailable(); return null }
    if (r.data) setStatus(r.data)
    return r.data
  }, [onUnavailable])
  const loadPool = useCallback(async () => {
    const r = await api<ConfPool>('/api/conference/concepts')
    if (r.ok && r.data) setPool(r.data)
  }, [])

  useEffect(() => {
    void refresh(); void loadPool()
    void api<{ states: Record<string, KState> }>('/api/conference/knowledge').then(r => { if (r.ok && r.data?.states && !Object.keys(conf).length) setConf(r.data.states) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!status?.running) return
    const h = window.setInterval(() => { void refresh(); tick(n => n + 1) }, 1500)
    return () => clearInterval(h)
  }, [status?.running, refresh])
  useEffect(() => {
    if (status && status.done !== doneSeen.current) { doneSeen.current = status.done; void loadPool() }
  }, [status, loadPool])

  const scan = async () => {
    setScanning(true); setErr(null)
    const r = await api('/api/conference/scan', { limit: 6, prefer_short: true })
    setScanning(false)
    if (unavailable(r)) { onUnavailable(); return }
    if (!r.ok) { setErr(`Scan failed (${r.status || 'network'})`); return }
    await refresh()
  }

  const chip = (key: string) => {
    const next = NEXT[conf[key] ?? 'neutral']
    const k = { ...conf }; if (next === 'neutral') delete k[key]; else k[key] = next
    setConf(k)
    window.clearTimeout(saver.current)
    saver.current = window.setTimeout(() => { void api('/api/conference/knowledge', { items: [{ key, state: next }] }) }, 250)
  }

  const ranked = useMemo(() => {
    if (!pool) return []
    return pool.videos.map(v => {
      let want = 0, known = 0
      const wantNames: string[] = [], knownNames: string[] = []
      for (const c of pool.concepts) if (c.videos.some(x => x.video_id === v.video_id)) {
        if (conf[c.key] === 'want') { want++; wantNames.push(c.label) } else if (conf[c.key] === 'known') { known++; knownNames.push(c.label) }
      }
      return { ...v, want, known, wantNames, knownNames, score: want * 2 + known }
    }).sort((a, b) => b.score - a.score || b.concepts - a.concepts)
  }, [pool, conf])
  const maxScore = Math.max(1, ...ranked.map(r => r.score))

  return (
    <div className="h-full overflow-y-auto p-3 space-y-3">
      <section className="panel p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="label">1 · Scan the conference</span>
          <button className="btn btn-primary" disabled={scanning || !!status?.running} onClick={scan}>
            {scanning ? 'Scanning…' : status?.running ? 'Parsing…' : status?.total ? 'Re-scan conference' : 'Scan conference'}
          </button>
        </div>
        {err && <p className="text-xs text-warn">{err}</p>}
        {!status?.total && <p className="text-xs text-slate-500">Finds the keynotes and a few shorter sessions from the AWS Events channel and parses them in the background. Already-parsed videos are ready instantly.</p>}
        <div className="space-y-1.5">
          {(status?.videos ?? []).map(v => {
            const pct = v.status === 'done' ? 100 : v.status === 'parsing' ? Math.min(95, (v.elapsed_s / expect(v.duration_s)) * 100) : v.status === 'failed' ? 100 : 4
            return (
              <div key={v.video_id} className="grid grid-cols-[minmax(0,1fr)_70px_240px_90px] gap-3 items-center text-[11px]">
                <span className="truncate text-slate-200" title={v.title}>{v.title}</span>
                <span className="font-mono text-slate-500">{dur(v.duration_s)}</span>
                <div className="h-2 rounded bg-ink-900/80 overflow-hidden">
                  <div className={`h-full rounded transition-all duration-700 ${BAR[v.status]} ${v.status === 'parsing' ? 'animate-pulse' : ''}`} style={{ width: `${pct}%` }} />
                </div>
                <span className={`font-mono text-right ${v.status === 'failed' ? 'text-warn' : v.status === 'done' ? 'text-known' : 'text-slate-400'}`} title={v.error ?? ''}>
                  {v.status === 'done' ? `${v.concepts} concepts` : v.status === 'parsing' ? `parsing ${Math.round(v.elapsed_s)}s` : v.status}
                </span>
              </div>)
          })}
        </div>
      </section>

      {pool && pool.concepts.length > 0 && (
        <section className="panel p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="label">2 · Pick once, across all {pool.videos.length} videos <span className="normal-case tracking-normal text-slate-600">click to cycle · {pool.concepts.length} concepts</span></span>
            <span className="text-[10px] text-slate-500"><span className="text-known">✓ already know</span> · <span className="text-want">★ want to learn</span></span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto">
            {pool.concepts.map(c => {
              const s = conf[c.key] ?? 'neutral'
              return (
                <button key={c.key} title={`${c.summary}\nin ${c.videos.length} video(s)`} onClick={() => chip(c.key)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition active:scale-95 ${CHIP[s]}`}>
                  <span className="mr-1 opacity-80">{ICON[s]}</span>{c.label}
                  {c.videos.length > 1 && <span className="ml-1.5 text-[9px] font-mono opacity-60">×{c.videos.length}</span>}
                </button>)
            })}
          </div>
        </section>)}

      {ranked.length > 0 && (
        <section className="panel p-3 space-y-2">
          <span className="label">3 · Videos ranked for you</span>
          <div className="grid grid-cols-2 xl:grid-cols-3 gap-2.5">
            {ranked.map((v, i) => (
              <div key={v.video_id} className="rounded-lg border border-white/10 bg-ink-800/60 p-3 space-y-2 flex flex-col">
                <div className="flex items-start gap-2">
                  <span className="font-mono text-[10px] text-slate-500 mt-0.5">#{i + 1}</span>
                  <span className="text-[12px] font-semibold text-slate-100 leading-snug line-clamp-2" title={v.title}>{v.title}</span>
                </div>
                <div className="h-1.5 rounded bg-ink-900/80 overflow-hidden"><div className="h-full bg-gradient-to-r from-accent to-cyan2" style={{ width: `${(v.score / maxScore) * 100}%` }} /></div>
                <p className="text-[11px] text-slate-400 flex-1">
                  <b className="text-want">{v.want}</b> thing{v.want === 1 ? '' : 's'} you want to learn, <b className="text-known">{v.known}</b> you know
                  <span className="text-slate-600"> · score {v.score} · {v.concepts} concepts · {dur(v.duration_s)}</span>
                </p>
                {(v.wantNames.length > 0 || v.knownNames.length > 0) && (
                  <p className="text-[10.5px] leading-snug text-slate-500">
                    {v.wantNames.length > 0 && <span><span className="text-want">★ </span>{v.wantNames.join(', ')}</span>}
                    {v.wantNames.length > 0 && v.knownNames.length > 0 && <br />}
                    {v.knownNames.length > 0 && <span><span className="text-known">✓ </span>{v.knownNames.join(', ')}</span>}
                  </p>)}
                <button className="btn self-start" onClick={() => onOpen(v.video_id)}>Open</button>
              </div>))}
          </div>
        </section>)}
    </div>
  )
}
