import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, unavailable } from '../api'
import type { ConfPool, ConfStatus, KState } from '../types'
import AboutYou from './AboutYou'
import TopicChip, { MarkLegend } from './TopicChip'
import type { SuggestTopic } from '../hooks/useProfile'
import { duration } from '../utils/format'
import CatalogPicker, { type Star } from './CatalogPicker'
import { MAX_NEW as CAT_MAX_NEW, parseSeconds, type CatalogInfo } from '../utils/catalog'
import { explain, parseFailReason } from '../utils/limits'

/** Length, plus how far the ideas reach when a parse covered only the start of a long video. */
const lenText = (d: number | null, covered?: number | null) => covered ? `${duration(d)}, ideas from the first ${duration(covered)}` : duration(d)
const BAR: Record<string, string> = { queued: 'bg-slate-500', parsing: 'bg-accent', done: 'bg-known', failed: 'bg-warn', skipped: 'bg-slate-600' }
/** Expected parse time (s) for the progress bar: the same model as the estimate in the picker. */
const expect = (d: number | null) => parseSeconds(d)

export async function probeConference(): Promise<boolean> {
  return !unavailable(await api('/api/conference/status'))
}

interface Cand {
  video_id: string; title: string; duration_s: number | null; parsed: boolean; keynote: boolean; recommended: boolean
  score: number; why: string[]; est_parse_s: number; covered_s?: number | null
}
const MAX_NEW = 6
const Num = ({ n }: { n: number }) => <i className="not-italic w-5 h-5 rounded-full bg-accent text-ink-950 grid place-items-center text-xs font-bold">{n}</i>

interface Props {
  conf: Record<string, KState>; setMark: (key: string, s: KState) => void; why: Record<string, string>
  about: string; setAbout: (s: string) => void; onSuggest: (topics: SuggestTopic[]) => Promise<number>
  onOpen: (videoId: string) => void; onUnavailable: () => void
  textPause?: { message: string | null; pause: (seconds: number) => void }   // set when the server limits text requests; only the text input stops
}

export default function ConferencePanel({ conf, setMark, why, about, setAbout, onSuggest, onOpen, onUnavailable, textPause = { message: null, pause: () => {} } }: Props) {
  const [status, setStatus] = useState<ConfStatus | null>(null)
  const [pool, setPool] = useState<ConfPool | null>(null)
  const [scanning, setScanning] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [cands, setCands] = useState<Cand[] | null>(null)
  const [searched, setSearched] = useState(0)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [loadingC, setLoadingC] = useState(false)
  const [, tick] = useState(0)
  const [catalogs, setCatalogs] = useState<CatalogInfo[] | null>(null)   // null: still asking; []: none, use the old list
  const [star, setStarState] = useState<Star>({ on: false, about: '' })
  const doneSeen = useRef(-1)
  const [ranking, setRanking] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [sugMsg, setSugMsg] = useState<string | null>(null)
  const [tfilter, setTfilter] = useState('')
  const suggestedFor = useRef('')
  const topicsRef = useRef<HTMLElement>(null)
  const wasRunning = useRef(false)
  const progressRef = useRef<HTMLDivElement>(null)
  const started = useRef(false)
  // The progress sits under the talk list, often out of sight: when a parse starts, bring it into view once.
  useEffect(() => {
    if (status?.running && !started.current) { started.current = true; progressRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }
    if (!status?.running) started.current = false
  }, [status?.running, status?.videos?.length])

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

  const loadCands = useCallback(async (aboutText?: string) => {
    setLoadingC(true); if (aboutText) setRanking(true)
    const r = await api<{ videos: Cand[]; searched?: number }>('/api/conference/candidates', aboutText ? { about: aboutText } : {})
    setLoadingC(false); setRanking(false)
    if (unavailable(r)) { onUnavailable(); return }
    if (r.ok && r.data) { setCands(r.data.videos); setSearched(r.data.searched ?? 0); setSel(new Set(r.data.videos.filter(v => v.recommended).map(v => v.video_id))) }
    else setErr(explain(r, 'The talk list could not be loaded.'))
  }, [onUnavailable])

  useEffect(() => {
    void (async () => {
      const r = await api<{ conferences?: CatalogInfo[] } | CatalogInfo[]>('/api/catalog')
      const list = r.ok && r.data ? (Array.isArray(r.data) ? r.data : r.data.conferences ?? []) : []
      setCatalogs(list)
      if (!list.length) void loadCands(about.trim() || undefined)   // no catalogs: keep the old candidates list
    })()
    void refresh(); void loadPool()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!status?.running) return
    const h = window.setInterval(() => { void refresh(); tick(n => n + 1) }, 1500)
    return () => clearInterval(h)
  }, [status?.running, refresh])
  // When a scan finishes, bring step 3 into view (it appears below the fold).
  useEffect(() => {
    if (status?.running) wasRunning.current = true
    else if (wasRunning.current && pool?.concepts.length) { wasRunning.current = false; topicsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  }, [status?.running, pool?.concepts.length])
  useEffect(() => {
    if (status && status.done !== doneSeen.current) { doneSeen.current = status.done; void loadPool() }
  }, [status, loadPool])

  const scan = async (ids: string[] = [...sel], maxNew = MAX_NEW, catalog?: string) => {
    setScanning(true); setErr(null)
    const r = await api('/api/conference/scan', { video_ids: ids, max_new: maxNew, ...(catalog ? { catalog } : {}) })
    setScanning(false)
    if (unavailable(r)) { onUnavailable(); return }
    if (!r.ok) { setErr(explain(r, 'Parsing did not start.', { unused: true })); return }
    await refresh()
  }

  const suggest = useCallback(async () => {
    if (!pool || !about.trim()) return
    setSuggesting(true); setSugMsg(null)
    let n = 0
    try { n = await onSuggest(pool.concepts.map(c => ({ key: c.key, label: c.label, summary: c.summary }))) } catch (e) { setSuggesting(false); setSugMsg((e as Error).message); return }
    setSuggesting(false)
    setSugMsg(n > 0 ? `Marked ${n} topic${n === 1 ? '' : 's'} from what you said (dashed outline). Check them and change any that are wrong.` : 'No confident matches from what you said; mark topics yourself, or add more detail above.')
  }, [pool, about, onSuggest])
  // After a scan brings in new topics, suggest marks from what the viewer said (once per set of topics).
  useEffect(() => {
    const sig = `${about.trim()}|${pool?.concepts.length ?? 0}`
    if (pool && pool.concepts.length && about.trim() && !status?.running && suggestedFor.current !== sig) { suggestedFor.current = sig; void suggest() }
  }, [pool, about, status?.running, suggest])

  const shown = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
    return (cands ?? []).filter(c => words.every(w => c.title.toLowerCase().includes(w)))
  }, [cands, filter])
  const setBy = (pred: (c: Cand) => boolean) => setSel(new Set((cands ?? []).filter(pred).map(c => c.video_id)))
  const toggle = (id: string) => setSel(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const chosen = (cands ?? []).filter(c => sel.has(c.video_id))
  const free = chosen.filter(c => c.parsed).length
  const fresh = chosen.filter(c => !c.parsed)
  const estMin = Math.max(1, Math.round(fresh.slice(0, MAX_NEW).reduce((a, c) => a + c.est_parse_s, 0) / 3 / 60))  // 3 parse in parallel
  const PRESETS: [string, (c: Cand) => boolean][] = [
    [about.trim() ? 'Picked for you' : 'Recommended', c => c.recommended], ['Already parsed (free)', c => c.parsed], ['Keynotes', c => c.keynote],
    ['Short (under 25 min)', c => !!c.duration_s && c.duration_s <= 1500],
  ]

  const ranked = useMemo(() => {
    if (!pool) return []
    return pool.videos.map(v => {
      const mine = pool.concepts.filter(c => c.videos.some(x => x.video_id === v.video_id))
      const wantC = mine.filter(c => conf[c.key] === 'want'), knownC = mine.filter(c => conf[c.key] === 'known')
      const rest = mine.filter(c => !conf[c.key])
      return { ...v, want: wantC.length, known: knownC.length, wantC, knownC, rest, score: wantC.length * 2 + knownC.length }
    }).sort((a, b) => b.score - a.score || b.concepts - a.concepts)
  }, [pool, conf])
  const [showAll, setShowAll] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())  // talks whose unmarked topics are shown
  const chip = (c: ConfPool['concepts'][number]) => (
    <TopicChip key={c.key} label={c.label} state={conf[c.key] ?? 'neutral'} onSet={st => setMark(c.key, st)} why={why[c.key]}
      title={`${c.summary}\nin ${c.videos.length} talk(s)`} extra={c.videos.length > 1 ? `×${c.videos.length}` : undefined} />)

  return (
    <div className="h-full overflow-y-auto p-3 space-y-3">
      <section className="panel p-3 space-y-2.5 border-accent/40">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="label flex items-center gap-2"><Num n={1} />Tell us about you <span className="normal-case tracking-normal font-normal text-slate-300">what you work on and what you want to learn from these talks; type it or speak it</span></span>
          <span className="text-xs text-slate-400">Saved only in this browser</span>
        </div>
        <AboutYou value={about} onChange={setAbout} onSubmit={() => catalogs?.length ? setStarState({ on: true, about: about.trim() }) : void loadCands(about.trim())} submitLabel="Find talks for me" busy={ranking} pausedMsg={textPause.message} />
      </section>

      <section className="panel p-3 space-y-3">
        {catalogs === null && <p className="text-[14px] text-slate-300">Finding the conferences…</p>}
        {catalogs && catalogs.length > 0 && (<>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="label flex items-center gap-2"><Num n={2} />Choose a conference, then pick talks <span className="normal-case tracking-normal font-normal text-slate-300">nothing is parsed until you press Parse</span></span>
          </div>
          <CatalogPicker catalogs={catalogs} about={about} star={star} onStar={on => setStarState({ on, about: about.trim() })}
            onOpen={onOpen} onParse={(ids, _n, cid) => void scan(ids, CAT_MAX_NEW, cid)} running={!!status?.running} scanning={scanning} refreshKey={status?.done ?? 0}
            textPaused={!!textPause.message} onTextLimited={textPause.pause} />
        </>)}
        {catalogs && catalogs.length === 0 && (<>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="label flex items-center gap-2"><Num n={2} />Choose which talks to scan <span className="normal-case tracking-normal font-normal text-slate-300">{about.trim() ? 'picked for you from the titles; ' : 'keynotes and already-parsed talks are ticked by default; '}nothing is parsed until you press Scan</span></span>
          <button className="btn" onClick={() => void loadCands(about.trim() || undefined)} disabled={loadingC}>{loadingC ? 'Loading…' : 'Refresh list'}</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-slate-300">Quick select:</span>
          {PRESETS.map(([n, f]) => <button key={n} className="btn !py-1" onClick={() => setBy(f)}>{n}</button>)}
          <button className="btn !py-1" onClick={() => setSel(new Set())}>Clear</button>
          <input className="input !w-56 ml-auto" placeholder="Filter by title, e.g. trainium" value={filter} onChange={e => setFilter(e.target.value)} />
          {filter && <button className="btn !py-1" onClick={() => setSel(p => new Set([...p, ...shown.map(c => c.video_id)]))}>Select the {shown.length} shown</button>}
        </div>
        {!cands && <p className="text-[14px] text-slate-300">Finding the conference talks…</p>}
        {cands && searched > 0 && <p className="text-[13px] text-slate-300" data-testid="coverage">Searched {searched} videos on the channel; showing the {cands.length} best matches. Use the filter to find a specific talk.</p>}
        <div className="space-y-1 max-h-[26rem] overflow-y-auto">
          {shown.map(c => {
            const on = sel.has(c.video_id)
            return (
              <label key={c.video_id} title={c.why.join(' · ')} className={`grid grid-cols-[22px_minmax(0,1fr)_64px_minmax(0,300px)] gap-3 items-center rounded-lg border px-2.5 py-1.5 cursor-pointer text-[14px] ${on ? 'border-accent/70 bg-accent/10' : 'border-white/15 bg-ink-900 hover:border-white/40'}`}>
                <input type="checkbox" className="w-4 h-4 accent-accent" checked={on} onChange={() => toggle(c.video_id)} />
                <span className="min-w-0"><span className="block truncate text-slate-100">{c.title}</span>
                  {c.why[0]?.startsWith('for you: ') && <span className="block truncate text-xs text-accent">{c.why[0].slice(9)}</span>}</span>
                <span className="font-mono text-slate-300 text-[13px] whitespace-nowrap" title={c.covered_s ? `Ideas found in the first ${duration(c.covered_s)}` : undefined}>{duration(c.duration_s)}{c.covered_s ? '*' : ''}</span>
                <span className="flex flex-wrap gap-1 justify-end">
                  {c.recommended && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-accent text-ink-950" title={about.trim() ? 'Picked from the titles for what you told us' : 'Ticked by default: keynotes and talks already parsed'}>{about.trim() ? 'for you' : 'default'}</span>}
                  {c.parsed ? <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-known text-ink-950">✓ parsed · free</span>
                    : <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-want text-ink-950">{c.why.find(w => w.includes('parse') || w.includes('skipped')) ?? 'new'}</span>}
                  {c.keynote && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-cyan2 text-ink-950">keynote</span>}
                </span>
              </label>)
          })}
        </div>
        <div className="flex items-center justify-between gap-3 flex-wrap pt-1 border-t border-white/10">
          <p className="text-[14px] text-slate-200">
            <b>{chosen.length}</b> selected · <span className="text-known">{free} already parsed (free)</span> · <span className="text-want">{fresh.length} new to parse{fresh.length ? ` ≈ ${estMin} min` : ''}</span>
            {fresh.length > 0 && free > 0 && <button className="ml-2 underline text-slate-200 hover:text-slate-50" onClick={() => setSel(new Set(chosen.filter(c => c.parsed).map(c => c.video_id)))}>leave out the {fresh.length} new (scan only the free ones)</button>}
            {fresh.length > MAX_NEW && <span className="text-warn"> · only the first {MAX_NEW} new talks will be parsed, deselect some to choose which</span>}
            {chosen.some(c => (c.duration_s ?? 0) > 3 * 3600) && <span className="text-warn"> · a very long video is selected and will take a long time</span>}
          </p>
          <button className="btn btn-primary" disabled={scanning || !!status?.running || chosen.length === 0} onClick={() => void scan()}>
            {scanning ? 'Starting…' : status?.running ? 'Parsing…' : `Scan ${chosen.length} selected talk${chosen.length === 1 ? '' : 's'}`}
          </button>
        </div>
        </>)}
        {err && <p className="text-[14px] text-warn">{err}</p>}
        {(status?.videos?.length ?? 0) > 0 && (
        <div className="space-y-1.5 pt-1" ref={progressRef}>
          <div className="text-[13px] text-slate-300 font-semibold">Scan progress</div>
          {(status?.videos ?? []).map(v => {
            const pct = v.status === 'done' ? 100 : v.status === 'parsing' ? Math.min(95, (v.elapsed_s / expect(v.duration_s)) * 100) : v.status === 'failed' ? 100 : 4
            return (
              <div key={v.video_id} className="grid grid-cols-[minmax(0,1fr)_70px_240px_90px] gap-3 items-center text-[13px]">
                <span className="truncate text-slate-200" title={v.title}>{v.title}</span>
                <span className="font-mono text-slate-300 whitespace-nowrap">{duration(v.duration_s)}</span>
                <div className="h-2 rounded bg-ink-900/80 overflow-hidden">
                  <div className={`h-full rounded transition-all duration-700 ${BAR[v.status]} ${v.status === 'parsing' ? 'animate-pulse' : ''}`} style={{ width: `${pct}%` }} />
                </div>
                <span className={`font-mono text-right ${v.status === 'failed' ? 'text-warn' : v.status === 'done' ? 'text-known' : 'text-slate-300'}`} title={v.error ?? ''}>
                  {v.status === 'done' ? `${v.concepts} ideas` : v.status === 'parsing' ? `parsing ${Math.round(v.elapsed_s)}s of about ${Math.round(expect(v.duration_s))}s${v.elapsed_s > expect(v.duration_s) ? ', longer than usual' : ''}` : v.status}
                </span>
                {v.status === 'failed' && <p className="col-span-4 text-[12px] text-warn" data-testid="fail-reason">{parseFailReason(v.error)}</p>}
              </div>)
          })}
        </div>)}
      </section>

      {pool && pool.concepts.length > 0 && (
        <section ref={topicsRef} className="panel p-3 space-y-2.5 scroll-mt-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="label flex items-center gap-2"><Num n={3} />Talks ranked for you <span className="normal-case tracking-normal font-normal text-slate-300">check the marks on each talk; a change applies to every talk with that topic</span></span>
            <span className="flex items-center gap-2">
              <button className="btn !py-1" disabled={suggesting || !about.trim()} onClick={() => void suggest()} title={about.trim() ? 'Mark topics from what you told us in step 1' : 'Tell us about you in step 1 first'}>{suggesting ? 'Suggesting…' : '✦ Suggest from what I said'}</button>
              <button className="btn !py-1" aria-expanded={showAll} onClick={() => setShowAll(x => !x)}>{showAll ? 'Hide all topics' : `See all ${pool.concepts.length} topics`}</button>
            </span>
          </div>
          <div><MarkLegend suggested={pool.concepts.some(c => why[c.key] && (conf[c.key] ?? 'neutral') !== 'neutral')} /></div>
          {sugMsg && <p className="text-[13px] text-cyan2">{sugMsg}</p>}
          {showAll && (
            <div className="rounded-lg border border-white/10 p-2.5 space-y-2">
              <div className="flex items-center gap-3"><span className="text-[13px] text-slate-300">Every topic in the {pool.videos.length} scanned talks</span>
                <input className="input !w-48 !py-1 ml-auto" placeholder="Filter topics, e.g. chip" value={tfilter} onChange={e => setTfilter(e.target.value)} /></div>
              <div className="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto">
                {pool.concepts.filter(c => !tfilter || c.label.toLowerCase().includes(tfilter.toLowerCase())).map(chip)}
              </div>
            </div>)}
          <div className="grid grid-cols-2 xl:grid-cols-3 gap-2.5 items-start">
            {ranked.map((v, i) => {
              const more = open.has(v.video_id)
              return (
              <div key={v.video_id} className="border-t border-ink-500 pt-3 pb-1 space-y-2 flex flex-col">
                <div className="flex items-start gap-2">
                  <span className="font-mono text-xs text-slate-300 mt-0.5">#{i + 1}</span>
                  <span className="text-[14px] font-semibold text-slate-100 leading-snug line-clamp-2" title={v.title}>{v.title}</span>
                </div>
                <p className="text-[13px] text-slate-300">
                  {v.want + v.known === 0 ? <span className="text-slate-400">None of your topics yet</span>
                    : <span className="font-semibold" title={`Covers ${v.want} thing${v.want === 1 ? '' : 's'} you want${v.known > 0 ? `, ${v.known} you know` : ''}`}>
                        {v.want > 0 && <span className="text-want">★ {v.want}</span>}{v.want > 0 && v.known > 0 && ' · '}{v.known > 0 && <span className="text-known">✓ {v.known}</span>}</span>}
                  <span className="text-slate-400"> · {v.concepts} ideas · <span className="whitespace-nowrap">{lenText(v.duration_s, v.covered_s)}</span></span>
                </p>
                {(v.wantC.length > 0 || v.knownC.length > 0) && <div className="flex flex-wrap gap-1.5">{v.wantC.map(chip)}{v.knownC.map(chip)}</div>}
                {v.rest.length > 0 && (<>
                  <button className="self-start text-[13px] text-slate-300 hover:text-slate-50 underline underline-offset-2" aria-expanded={more}
                    onClick={() => setOpen(o => { const n = new Set(o); if (more) n.delete(v.video_id); else n.add(v.video_id); return n })}>
                    {more ? 'Hide the other topics' : `+${v.rest.length} other topic${v.rest.length === 1 ? '' : 's'} in this talk`}</button>
                  {more && <div className="flex flex-wrap gap-1.5">{v.rest.map(chip)}</div>}
                </>)}
                <span className="flex-1" />
                <button className="btn self-start" onClick={() => onOpen(v.video_id)}>Open in Single video →</button>
              </div>)
            })}
          </div>
        </section>)}
    </div>
  )
}
