import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { explain, resetPhrase } from '../utils/limits'
import { retryAfter } from '../hooks/useTextPause'
import {
  FACET_MIN, LANE_PAGE, MAX_NEW, MORE_STEP, NO_FILTERS, RANK_CAP,
  estimateSeconds, filterTalks, groupLanes, minutes, normTalks, partialText, rangeIds, usableFacets, videoCatalog,
  type Catalog, type CatalogInfo, type Filters, type Talk,
} from '../utils/catalog'

const YT_ID = /(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})(?![\w-])/
const EXAMPLES: [string, string, string][] = [
  ['conference site', 'https://reinvent.awsevents.com/', 'Example: the website of a conference'],
  ['playlist', 'https://www.youtube.com/playlist?list=PLxxxxxxxxxxxx', 'Example: a YouTube playlist of the talks'],
  ['video', 'https://www.youtube.com/watch?v=xxxxxxxxxxx', 'Example: one YouTube video'],
]

export interface Star { on: boolean; about: string }
interface Props {
  catalogs: CatalogInfo[]
  about: string
  star: Star; onStar: (on: boolean) => void
  initialFilters?: Filters   // tests set this; the app uses the default
  /** The server is limiting text requests: matching your description waits (search and filters do not), and `onTextLimited(seconds)` says when it hit. */
  textPaused?: boolean; onTextLimited?: (seconds: number) => void
  /** Parse these video ids (parsed ones are free); newCount is how many are new. */
  onParse: (videoIds: string[], newCount: number, catalogId: string) => void
  onOpen?: (videoId: string) => void      // watch an already parsed talk in the Single video tab
  running: boolean; scanning: boolean
  /** Changes when a scan finishes a talk, so the parsed marks can be refreshed. */
  refreshKey: number
}

/** One talk card. Memoised: selecting a talk re-renders only the cards whose state changed. */
const Card = memo(function Card({ t, selected, open, reason, onBody, onCheck, onWatch }: {
  t: Talk; selected: boolean; open: boolean; reason?: string; onWatch?: (videoId: string) => void
  onBody: (e: React.MouseEvent, t: Talk) => void; onCheck: (e: React.MouseEvent, t: Talk) => void
}) {
  const second = t.level ?? ''
  const tip = [t.title, t.speakers.join(', '), reason ? `★ ${reason}` : '', t.isParsed ? 'Already parsed (free)' : '', t.hasVideo ? '' : 'No video yet, so it cannot be parsed. You can still read it.', t.abstract.slice(0, 500)].filter(Boolean).join('\n')
  return (
    <article data-testid="talk" data-id={t.id} data-selected={selected} data-parsed={t.isParsed} data-novideo={!t.hasVideo} title={tip} onClick={e => onBody(e, t)}
      className={`select-none cursor-pointer rounded-sm px-2.5 py-2 bg-ink-700/50 hover:bg-ink-600 text-[13px] ${selected ? 'outline outline-2 outline-accent bg-accent/10' : ''} `}>
      <div className="flex items-start gap-2">
        {t.hasVideo
          ? <button role="checkbox" aria-checked={selected} aria-label={`Select ${t.title}`} onClick={e => { e.stopPropagation(); onCheck(e, t) }}
              className={`mt-0.5 w-4 h-4 shrink-0 rounded-sm border grid place-items-center text-[11px] leading-none font-bold ${selected ? 'bg-accent border-accent text-ink-950' : 'border-slate-400'}`}>{selected ? '✓' : ''}</button>
          : <span className="mt-0.5 w-4 h-4 shrink-0 grid place-items-center text-slate-400 text-xs" aria-hidden="true">⊘</span>}
        <span className="min-w-0 flex-1">
          <span className="block text-slate-100 leading-snug line-clamp-2">{reason !== undefined && <span className="text-want" aria-label="matches your topics">★ </span>}{t.title}</span>
          {t.speakers.length > 0 && <span className="block truncate text-slate-300 text-xs mt-0.5">{t.speakers.join(', ')}</span>}
          {reason && <span className="block text-want text-xs mt-0.5 line-clamp-2" data-testid="why">{reason}</span>}
          <span className="block text-xs text-slate-400 mt-0.5">
            {second}{second && (t.isParsed || !t.hasVideo) ? ' · ' : ''}
            {t.isParsed && <span className="text-known" title="Already parsed (free)">✓ parsed</span>}
            {t.isParsed && !t.hasVideo ? ' · ' : ''}
            {!t.hasVideo && <span title="No video yet, so it cannot be parsed. You can still read it.">no video yet</span>}
            {t.runs && t.runs.length > 1 && <span title={`The conference schedules this talk ${t.runs.length} times (same title, description and type). Shown once.`}>{t.isParsed || !t.hasVideo ? ' · ' : ''}runs {t.runs.length}×</span>}
          </span>
        </span>
      </div>
      {open && (
        <div className="mt-2 pt-2 border-t border-ink-500 text-slate-200 space-y-1 select-text cursor-auto" onClick={e => { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) e.stopPropagation() }}>
          {reason && <p className="text-want text-xs">★ {reason}</p>}
          <p className="leading-relaxed whitespace-pre-line">{t.abstract || 'No description yet.'}</p>
          {t.isParsed && t.video_id && onWatch && <button className="btn !py-1 !text-xs" data-testid="watch-talk" onClick={() => onWatch(t.video_id as string)}>▶ Watch in Single video</button>}
          {t.url && <a className="text-accent underline text-xs ml-2" href={t.url} target="_blank" rel="noreferrer">Open the page</a>}
        </div>)}
    </article>)
})

export default function CatalogPicker({ catalogs, about, star, onStar, onParse, onOpen, running, scanning, refreshKey, initialFilters, textPaused, onTextLimited }: Props) {
  const [curId, setCurId] = useState(catalogs[0]?.id ?? '')
  const [temps, setTemps] = useState<Catalog[]>([])
  const [detail, setDetail] = useState<Catalog | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [filters, setFilters] = useState<Filters>(initialFilters ?? NO_FILTERS)
  const [groupBy, setGroupBy] = useState<string | undefined>(undefined)   // undefined: the conference's own lane field; '': none
  const [shut, setShut] = useState<Set<string>>(new Set())               // collapsed facet sections
  const [more, setMore] = useState<Record<string, number>>({})           // lane key -> visible cards
  const [openAbs, setOpenAbs] = useState<Set<string>>(new Set())
  const [picks, setPicks] = useState<Record<string, string>>({})
  const [ranking, setRanking] = useState(false)
  const rankedRef = useRef<Set<string>>(new Set())
  const anchor = useRef<string | null>(null)
  const pendingSel = useRef<string[]>([])
  // paste box
  const [paste, setPaste] = useState('')
  const [resolving, setResolving] = useState(false)
  const [pasteMsg, setPasteMsg] = useState<string | null>(null)
  const [unknown, setUnknown] = useState<string | null>(null)
  const [reqState, setReqState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const [reqMsg, setReqMsg] = useState('')
  const [budget, setBudget] = useState<{ available: boolean; resets_in_s: number } | null>(null)
  useEffect(() => { void api<{ parse: { available: boolean; resets_in_s: number } }>('/api/budget').then(r => { if (r.ok && r.data?.parse) setBudget(r.data.parse) }) }, [refreshKey])

  const cur = temps.find(t => t.id === curId)
  // Load the chosen conference (a temporary one from a pasted link is already in hand).
  useEffect(() => {
    setSel(new Set(pendingSel.current)); pendingSel.current = []; setFilters(initialFilters ?? NO_FILTERS); setGroupBy(undefined); setMore({}); setOpenAbs(new Set()); setPicks({}); rankedRef.current = new Set(); anchor.current = null
    if (!curId) return
    if (cur) { setDetail(cur); setLoadErr(null); return }
    let live = true
    setLoading(true); setLoadErr(null); setDetail(null)
    void api<Catalog>(`/api/catalog/${encodeURIComponent(curId)}`).then(r => {
      if (!live) return
      setLoading(false)
      if (r.ok && r.data?.talks) setDetail(r.data); else setLoadErr(explain(r, 'This conference could not be opened.'))
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curId])
  // After a scan finishes a talk, refresh the parsed marks without losing the selection or filters.
  useEffect(() => {
    if (!refreshKey || !curId || cur) return
    void api<Catalog>(`/api/catalog/${encodeURIComponent(curId)}`).then(r => { if (r.ok && r.data?.talks) setDetail(r.data) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey])

  const talks = useMemo(() => normTalks(detail?.talks ?? []), [detail])
  const facets = useMemo(() => usableFacets(detail), [detail])
  const allFacets = useMemo(() => (detail?.facets ?? []).filter(f => f.distinct_values.length >= FACET_MIN), [detail])
  const laneField = groupBy === undefined ? (detail?.lane_field ?? '') : groupBy
  const deferredSearch = useDeferredValue(filters.search)
  const base = useMemo(() => filterTalks(talks, { ...filters, search: deferredSearch }), [talks, filters, deferredSearch])

  // Rank the filtered talks (at most 300) against what the viewer said; failures are silent.
  const batch = useMemo(() => base.slice(0, RANK_CAP), [base])
  const batchSig = batch.map(t => t.id).join('|')
  const rankKey = `${detail?.id}|${star.about}`
  const lastRankKey = useRef('')
  useEffect(() => {
    if (lastRankKey.current !== rankKey) { lastRankKey.current = rankKey; rankedRef.current = new Set(); setPicks({}) }
    if (!star.on || !star.about || !detail || textPaused) return   // paused: the talks stay as they are and are ranked once the pause ends
    const need = batch.filter(t => !rankedRef.current.has(t.id))
    if (!need.length) return
    let live = true
    setRanking(true)
    void api<{ picks: Record<string, string> }>('/api/catalog/rank', { about: star.about, talks: need.map(t => ({ id: t.id, title: t.title, abstract: t.abstract.slice(0, 400) })) }).then(r => {
      if (!live) return
      setRanking(false)
      const wait = retryAfter(r)
      if (wait !== null) { onTextLimited?.(wait); return }   // refused for now: not marked as ranked, so it runs again after the pause
      need.forEach(t => rankedRef.current.add(t.id))
      if (r.ok && r.data?.picks) setPicks(p => ({ ...p, ...r.data!.picks }))
    })
    return () => { live = false; setRanking(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [star.on, star.about, batchSig, rankKey, textPaused])

  const shown = useMemo(() => (star.on ? base.filter(t => t.id in picks) : base), [base, star.on, picks])
  const lanes = useMemo(() => groupLanes(shown, laneField || null, detail?.name ?? 'All talks'), [shown, laneField])
  const order = useMemo(() => lanes.flatMap(l => l.talks.map(t => t.id)), [lanes])
  const byId = useMemo(() => new Map(talks.map(t => [t.id, t])), [talks])
  const selectable = useCallback((id: string) => !!byId.get(id)?.hasVideo, [byId])

  // ---- selection ----
  const live = useRef({ order, sel, byId }); live.current = { order, sel, byId }
  const toggleIds = (ids: string[], on?: boolean) => setSel(p => {
    const n = new Set(p); const all = on ?? !ids.every(i => n.has(i))
    for (const i of ids) { if (all) n.add(i); else n.delete(i) }
    return n
  })
  const onCheck = useCallback((e: React.MouseEvent, t: Talk) => {
    const { order, byId } = live.current
    if (e.shiftKey && anchor.current && order.includes(anchor.current)) {
      const ids = rangeIds(order, anchor.current, t.id).filter(i => byId.get(i)?.hasVideo)
      setSel(p => new Set([...p, ...ids]))
    } else { setSel(p => { const n = new Set(p); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n }); anchor.current = t.id }
  }, [])
  const onBody = useCallback((e: React.MouseEvent, t: Talk) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) { if (t.hasVideo) onCheck(e, t); return }
    setOpenAbs(p => { const n = new Set(p); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n })
  }, [onCheck])
  const matchingIds = useMemo(() => order.filter(selectable), [order, selectable])

  // ---- paste box ----
  const openCatalog = (c: Catalog) => { setTemps(p => [...p.filter(x => x.id !== c.id), c]); setCurId(c.id) }
  const resolve = async () => {
    const url = paste.trim(); if (!url) return
    setResolving(true); setPasteMsg(null); setUnknown(null); setReqState('idle')
    const r = await api<{ kind: string; id?: string; catalog?: Catalog; video_id?: string }>('/api/catalog/resolve', { url })
    setResolving(false)
    const d = r.data
    if (!r.ok || !d) {
      setPasteMsg(explain(r, 'That link could not be checked.'))
      return
    }
    if (d.kind === 'catalog' && d.id) { setCurId(d.id); setPasteMsg(null) }
    else if (d.kind === 'playlist' && d.catalog) { openCatalog(d.catalog); setPasteMsg(null) }
    else if (d.kind === 'video') {
      const id = d.video_id ?? url.match(YT_ID)?.[1]
      if (!id) { setPasteMsg('That video link has no video id we can read.'); return }
      const c = videoCatalog(id); pendingSel.current = [id]; openCatalog(c); setPasteMsg(null)
      if (curId === c.id) setSel(new Set([id]))   // same conference as before: no reset will run
    } else { setUnknown(url) }
  }
  const request = async () => {
    if (!unknown) return
    setReqState('sending')
    const r = await api('/api/catalog/request', { url: unknown })
    setReqMsg(r.ok ? '' : explain(r, 'Your request was not sent.'))
    setReqState(r.ok ? 'sent' : 'failed')
  }

  // ---- tray ----
  const picked = useMemo(() => order.filter(i => sel.has(i)).map(i => byId.get(i)!).concat(talks.filter(t => sel.has(t.id) && !order.includes(t.id))), [order, sel, byId, talks])
  const free = picked.filter(t => t.isParsed)
  const fresh = picked.filter(t => !t.isParsed)
  const now = fresh.slice(0, MAX_NEW)
  const estMin = minutes(estimateSeconds(now))
  const noParses = budget !== null && !budget.available       // today's shared parsing capacity is gone: only talks already parsed can be opened
  const parse = () => onParse((noParses ? free : [...free, ...now]).map(t => t.video_id!), noParses ? 0 : now.length, curId)

  // ---- filters ----
  const setF = (f: Partial<Filters>) => setFilters(p => ({ ...p, ...f }))
  const toggleVal = (field: string, v: string) => setFilters(p => {
    const cur = p.facets[field] ?? []
    const next = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v]
    const facetsNew = { ...p.facets, [field]: next }; if (!next.length) delete facetsNew[field]
    return { ...p, facets: facetsNew }
  })
  const chips: { key: string; text: string; title: string; off: () => void }[] = []
  if (filters.search.trim()) chips.push({ key: 'q', text: `“${filters.search.trim()}”`, title: 'Search words', off: () => setF({ search: '' }) })
  for (const [field, vals] of Object.entries(filters.facets)) for (const v of vals)
    chips.push({ key: `${field}:${v}`, text: v, title: `${facets.find(f => f.field === field)?.label ?? field}: ${v}`, off: () => toggleVal(field, v) })
  if (filters.parsed !== 'any') chips.push({ key: 'parsed', text: filters.parsed === 'parsed' ? '✓ parsed' : 'not parsed', title: filters.parsed === 'parsed' ? 'Only talks already parsed' : 'Only talks not parsed yet', off: () => setF({ parsed: 'any' }) })
  if (filters.hasVideo) chips.push({ key: 'video', text: 'has video', title: 'Only talks that have a video', off: () => setF({ hasVideo: false }) })
  if (star.on) chips.push({ key: 'star', text: '★ my topics', title: 'Only talks that match what you told us', off: () => onStar(false) })
  const clearAll = () => { setFilters(NO_FILTERS); if (star.on) onStar(false) }

  const list = catalogs.concat(temps.filter(t => !catalogs.some(c => c.id === t.id)).map(t => ({ id: t.id, name: t.name, organizer: 'From your link', year: t.year, talks: t.talks.length, complete: t.complete, note: t.note })))
  const grouped = list.length > 6
  const groups = grouped ? [...new Set(list.map(c => c.organizer || 'Other'))] : ['']
  const choice = (c: CatalogInfo) => {
    const part = partialText(c)
    return (
      <button key={c.id} aria-pressed={c.id === curId} onClick={() => setCurId(c.id)} title={[c.name, c.year, `${c.talks} talks`, c.note].filter(Boolean).join(' · ')}
        className={`text-left text-[13px] px-2.5 py-1.5 rounded-sm border-b-2 ${c.id === curId ? 'border-accent bg-accent/10 text-slate-50' : 'border-transparent hover:bg-ink-600 text-slate-200'}`}>
        <span className="font-semibold">{c.name}</span>
        <span className="text-slate-300"> · {c.year ? `${c.year} · ` : ''}{c.talks} talks</span>
        {part && <span className="text-want" title={c.note ?? 'Not every talk is listed yet'}> · {part}</span>}
      </button>)
  }
  const facetOpen = (f: string) => !shut.has(f)
  const nTalks = talks.length
  const nShown = shown.length

  return (
    <div className="space-y-3">
      {/* paste box */}
      <div className="space-y-1.5 border-b border-ink-500 pb-3">
        <label htmlFor="paste-link" className="block text-[15px] font-semibold text-slate-50">Paste a link: a conference website, a YouTube playlist or a video</label>
        <div className="flex gap-2">
          <input id="paste-link" className="input !text-[15px] !py-2.5 !border-accent/60" placeholder="https://…" value={paste} onChange={e => setPaste(e.target.value)} disabled={resolving}
            onKeyDown={e => { if (e.key === 'Enter') void resolve() }} />
          <button className="btn btn-primary !px-5" disabled={resolving || !paste.trim()} onClick={() => void resolve()}>{resolving ? 'Checking…' : 'Open'}</button>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <span>For example:</span>
          {EXAMPLES.map(([n, url, tip]) => <button key={n} className="px-2 py-0.5 rounded-full border border-white/20 hover:border-white/50 text-slate-200" title={tip} onClick={() => setPaste(url)}>{n}</button>)}
        </div>
        {pasteMsg && <p className="text-[13px] text-warn" role="alert">{pasteMsg}</p>}
        {unknown && (
          <div className="text-[13px] text-slate-100 flex items-center gap-3 flex-wrap" role="status">
            <span>We have not mapped this conference yet.</span>
            {reqState === 'sent' ? <span className="text-known">Thanks, we will look at it.</span>
              : <button className="btn !py-1" disabled={reqState === 'sending'} onClick={() => void request()} title="Tell us to add this conference">{reqState === 'sending' ? 'Sending…' : 'Request this conference'}</button>}
            {reqState === 'failed' && <span className="text-warn">{reqMsg}</span>}
          </div>)}
      </div>

      {/* conference chooser */}
      <div className="space-y-1" role="group" aria-label="Conferences">
        {groups.map(g => (
          <div key={g} className="flex flex-wrap items-center gap-x-1 gap-y-1">
            {grouped && <span className="label !text-[11px] w-24 shrink-0">{g}</span>}
            {list.filter(c => !grouped || (c.organizer || 'Other') === g).map(choice)}
          </div>))}
      </div>

      {loading && <p className="text-[14px] text-slate-300">Loading the talks…</p>}
      {loadErr && <p className="text-[14px] text-warn">{loadErr}</p>}
      {detail && (
        <div className="grid grid-cols-[230px_minmax(0,1fr)] gap-5 items-start">
          {/* filters */}
          <aside className="space-y-3 text-[13px] sticky top-0 max-h-[calc(100vh-9rem)] overflow-y-auto pr-1" aria-label="Filters">
            <input className="input !text-[13px]" placeholder="Search titles, speakers, abstracts" aria-label="Search talks" value={filters.search} onChange={e => setF({ search: e.target.value })} />
            <div className="space-y-1 border-t border-ink-500 pt-2">
              <label className="flex items-center gap-2" title="Only talks already parsed (free to open)"><input type="checkbox" className="accent-accent" checked={filters.parsed === 'parsed'} onChange={e => setF({ parsed: e.target.checked ? 'parsed' : 'any' })} />Already parsed</label>
              <label className="flex items-center gap-2" title="Only talks not parsed yet"><input type="checkbox" className="accent-accent" checked={filters.parsed === 'new'} onChange={e => setF({ parsed: e.target.checked ? 'new' : 'any' })} />Not parsed</label>
              <label className="flex items-center gap-2" title="Only talks that have a video"><input type="checkbox" className="accent-accent" checked={filters.hasVideo} onChange={e => setF({ hasVideo: e.target.checked })} />Has video</label>
              <label className={`flex items-center gap-2 ${about.trim() ? '' : 'opacity-60'}`} title={about.trim() ? 'Only talks that match what you told us in step 1' : 'Tell us about you in step 1 first'}>
                <input type="checkbox" className="accent-accent" checked={star.on} disabled={!about.trim() && !star.on} onChange={e => onStar(e.target.checked)} />
                <span><span className="text-want">★</span> matches my topics{ranking && <span className="text-slate-300"> · ranking…</span>}</span></label>
            </div>
            {facets.map(f => (
              <div key={f.field} className="border-t border-ink-500 pt-2">
                <button className="w-full flex items-center justify-between font-semibold text-slate-100" aria-expanded={facetOpen(f.field)}
                  onClick={() => setShut(p => { const n = new Set(p); if (n.has(f.field)) n.delete(f.field); else n.add(f.field); return n })}>
                  <span>{f.label}{(filters.facets[f.field]?.length ?? 0) > 0 && <span className="text-accent"> · {filters.facets[f.field].length}</span>}</span><span className="text-slate-400" aria-hidden="true">{facetOpen(f.field) ? '−' : '+'}</span></button>
                {facetOpen(f.field) && (
                  <ul className="mt-1 space-y-0.5 max-h-52 overflow-y-auto pr-1">
                    {f.distinct_values.map(v => (
                      <li key={v.value}><label className="flex items-start gap-2 text-slate-200" title={`${v.value}: ${v.count} talks in the whole conference`}>
                        <input type="checkbox" className="accent-accent mt-0.5" checked={filters.facets[f.field]?.includes(v.value) ?? false} onChange={() => toggleVal(f.field, v.value)} />
                        <span className="min-w-0 flex-1 break-words">{v.value}</span><span className="font-mono text-xs text-slate-400">{v.count}</span></label></li>))}
                  </ul>)}
              </div>))}
          </aside>

          {/* lanes */}
          <section className="min-w-0 space-y-3" aria-label="Talks">
            <div className="flex items-center gap-3 flex-wrap text-[13px]">
              <span className="font-semibold text-slate-100" data-testid="count" title="Talks that match the filters, out of all talks in this conference">{nShown} of {nTalks} talks</span>
              {detail?.dedup && detail.dedup.merged > 0 && <span className="text-slate-400 text-xs" data-testid="dedup" title="Repeat runs of one talk (same title, description and type) are shown once">{detail.dedup.records.toLocaleString()} schedule entries → {detail.dedup.talks.toLocaleString()} distinct talks ({detail.dedup.merged.toLocaleString()} repeats merged, {detail.dedup.repeated_talks.toLocaleString()} talks run more than once)</span>}
              <label className="flex items-center gap-1.5 text-slate-300">Group by
                <select className="input !w-auto !py-0.5 !text-[13px]" value={laneField} onChange={e => { setGroupBy(e.target.value); setMore({}) }} aria-label="Group by">
                  <option value="">None</option>
                  {allFacets.map(f => <option key={f.field} value={f.field}>{f.label}</option>)}
                </select></label>
              <span className="text-xs text-slate-300 ml-auto flex items-center gap-3" aria-label="Legend">
                <span title="Each lane has its own colour dot next to its title">● lane</span>
                <span title="Matches your topics"><span className="text-want">★</span> your topics</span>
                <span title="Already parsed (free)"><span className="text-known">✓</span> parsed</span>
                <span title="No video yet: it can be read but not parsed">⊘ no video</span>
                <span title="Selected for parsing"><span className="text-accent">☑</span> selected</span>
              </span>
            </div>
            {(chips.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5" aria-label="Active filters">
                {chips.map(c => <button key={c.key} onClick={c.off} title={`Remove: ${c.title}`} aria-label={`Remove filter ${c.title}`} className="text-xs px-2 py-0.5 rounded-full border border-accent/60 text-slate-100 hover:bg-accent/10">{c.text} ×</button>)}
                <button className="text-xs underline text-slate-200 ml-1" onClick={clearAll}>Clear filters</button>
              </div>)}
            <p className="text-xs text-slate-400">Ctrl+click picks a talk, Shift+click picks a range, click a talk to read it, click a lane title to pick the whole lane.</p>
            {nShown === 0 && <p className="text-[14px] text-slate-300">{star.on && ranking ? 'ranking…' : star.on && !star.about ? 'Tell us about you in step 1 first.' : 'No talks match these filters.'}</p>}
            {lanes.map(lane => {
              const vis = more[lane.key] ?? LANE_PAGE
              const ids = lane.talks.filter(t => t.hasVideo).map(t => t.id)
              const allOn = ids.length > 0 && ids.every(i => sel.has(i))
              return (
                <div key={lane.key || '_'} className="space-y-1.5" data-testid="lane" data-lane={lane.title}>
                  <h3 className="flex items-center gap-2 border-b border-ink-500 pb-1">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: lane.colour }} aria-hidden="true" />
                    <button className="font-semibold text-[14px] text-slate-50 hover:underline text-left" disabled={!ids.length} onClick={() => toggleIds(ids, !allOn)}
                      title={ids.length ? (allOn ? `Unpick the ${ids.length} talks in ${lane.title}` : `Pick all ${ids.length} talks with a video in ${lane.title}`) : 'None of these talks has a video yet'}>{lane.title}</button>
                    <span className="text-xs font-mono text-slate-300">{lane.talks.length}</span>
                  </h3>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-1.5">
                    {lane.talks.slice(0, vis).map(t => <Card key={t.id} t={t} selected={sel.has(t.id)} open={openAbs.has(t.id)} reason={star.on ? picks[t.id] : undefined} onBody={onBody} onCheck={onCheck} onWatch={onOpen} />)}
                  </div>
                  {lane.talks.length > vis && <button className="text-[13px] underline text-slate-200" onClick={() => setMore(p => ({ ...p, [lane.key]: vis + MORE_STEP }))}>+ {lane.talks.length - vis} more</button>}
                </div>)
            })}
          </section>
        </div>)}

      {/* tray */}
      {detail && (
        <div className="sticky bottom-0 -mx-3 px-3 py-2 bg-ink-900 border-t border-accent/50 flex items-center gap-3 flex-wrap z-10" role="region" aria-label="Selection">
          <p className="text-[14px] text-slate-100" data-testid="tray">
            <b>{picked.length}</b> selected · about {estMin} min to parse · <span className="text-known">{free.length} already parsed</span>
            {fresh.length > MAX_NEW && !noParses && <span className="text-warn"> · Parse the first {MAX_NEW} now, the rest next</span>}
          </p>
          {noParses && (
            <p className="basis-full text-[13px] text-warn" data-testid="budget-note">
              Today's shared parsing capacity is used up, so new talks can't be parsed until it resets {resetPhrase(budget!.resets_in_s)} (00:00 UTC).
              {fresh.length > 0 && ` The ${fresh.length} new talk${fresh.length === 1 ? '' : 's'} you picked will wait; your selection is kept.`}
              {free.length > 0 ? ` The ${free.length} already parsed will open free.` : ' Talks already parsed still open free.'}
            </p>)}
          <span className="flex-1" />
          {onOpen && free.length === 1 && picked.length === 1 && free[0].video_id && (
            <button className="btn !py-1" data-testid="watch-selected" onClick={() => onOpen(free[0].video_id as string)} title="Open this already parsed talk in the Single video tab">▶ Watch in Single video</button>)}
          <button className="btn !py-1" disabled={!matchingIds.length} onClick={() => toggleIds(matchingIds, true)} title="Pick every talk with a video that matches the filters">Select all matching ({matchingIds.length})</button>
          <button className="btn !py-1" disabled={!picked.length} onClick={() => setSel(new Set())}>Clear</button>
          <button className="btn btn-primary" disabled={scanning || running || (noParses ? !free.length : (!now.length && !free.length))} onClick={parse}
            title={fresh.length > MAX_NEW ? `Parses ${MAX_NEW} new talks now; press again for the next ones` : 'Parse the selected talks'}>
            {scanning ? 'Starting…' : running ? 'Parsing…' : fresh.length > MAX_NEW ? `Parse first ${MAX_NEW}` : `Parse ${picked.length || ''}`.trim()}
          </button>
        </div>)}
    </div>
  )
}
