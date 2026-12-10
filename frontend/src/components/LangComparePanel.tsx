import { explain } from '../utils/limits'
import { useEffect, useRef, useState } from 'react'
import { api, unavailable } from '../api'
import type { CmpDensity, CompareResult, LangPair } from '../types'
import LangWarps from './LangWarps'
import { playCue } from '../utils/soundCues'
import { mmss } from '../utils/format'
import { COMPARE_LANGS, langName } from '../utils/langs'
import { LOOM } from '../theme'
import { loadYT, type YTPlayer } from '../utils/youtube'

const DEFAULT_EN = 'Q4zmoZfJdEs'
const C_SHARED = LOOM.known, C_A = LOOM.accent, C_B = LOOM.want
const STATUS = ['Fetching both videos by URL…', 'Gemini is watching the English video…', 'Gemini is watching the other-language video…',
  'Reading slides and counting words…', 'Aligning concepts across languages…', 'Comparing case studies and framing…', 'Almost there — writing takeaways…']
const REL_NAME: Record<string, string> = { DUB: 'Dubbed version', OFFICIAL_LOCAL: 'Official local-language talk', RECAP: 'Recap in another language', SAME_EVENT: 'Same event' }
const REL_STYLE: Record<string, string> = {
  DUB: 'border-cyan2/50 text-cyan2 bg-cyan2/10', OFFICIAL_LOCAL: 'border-known/50 text-known bg-known/10',
  RECAP: 'border-want/50 text-want bg-want/10', SAME_EVENT: 'border-accent/50 text-accent bg-accent/10',
}

/** Probe once: true if the P4 backend routes exist (a bare POST yields 422/400, absent routes give 404/405/501). */
export async function probeCompare(): Promise<boolean> {
  const r = await api('/api/pairs/find', {})
  return !unavailable(r)
}

interface VHandle { seek: (s: number) => void }
export type PlayerState = 'loading' | 'ready' | 'buffering' | 'playing' | 'paused' | 'ended' | 'error' | 'stalled'
// Bounds of the watchdog that runs only while a seek waits for proof of progress (no timers when idle).
// Not playing/buffering within VERIFY_MS, or buffering/playing with a frozen clock for STALL_MS: seek+play again, at most MAX_REDRIVES times
// (the 2nd and 3rd also nudge the target by NUDGE_S so the player makes a fresh media request); then the state becomes 'stalled'.
const WATCH = { pollMs: 1000, verifyMs: 4000, stallMs: 5000, maxRedrives: 3, nudgeS: 0.5 }

function Embed({ vid, label, color, handle }: { vid: string; label: string; color: string; handle: (h: VHandle | null) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<PlayerState>('loading')
  const [time, setTime] = useState(0)
  const [info, setInfo] = useState('')  // last error code and number of re-drives, for tests and the recorder
  const stateRef = useRef<PlayerState>('loading')
  const player = useRef<YTPlayer | null>(null)
  useEffect(() => {
    let dead = false, ready = false, failed = false
    let want: number | null = null  // latest seek, held until onReady (YouTube drops commands sent before)
    let redrives = 0, watch = 0, lastT: number | null = null, lastAt = 0
    const W = { ...WATCH, ...((window as unknown as { __ytWatch?: Partial<typeof WATCH> }).__ytWatch ?? {}) }
    const set = (s: PlayerState) => { stateRef.current = s; setState(s) }
    set('loading'); setTime(0)
    const send = (s: number) => { try { player.current?.seekTo(s, true); player.current?.playVideo?.() } catch { /* ignore */ } }
    const stopWatch = () => { clearInterval(watch); watch = 0 }
    const moving = () => stateRef.current === 'playing' || stateRef.current === 'buffering'
    const tick = () => {
      if (dead || failed || want === null) { stopWatch(); return }
      const now = Date.now()
      if (moving()) {
        const c = player.current?.getCurrentTime?.()
        if (typeof c === 'number') {
          if (lastT === null) { lastT = c; lastAt = now }
          else if (Math.abs(c - lastT) >= 0.2) { lastT = c; lastAt = now; if (stateRef.current === 'playing') { stopWatch(); return } }  // proof of progress
        }
      }
      if (now - lastAt < (moving() ? W.stallMs : W.verifyMs)) return
      if (redrives >= W.maxRedrives) { stopWatch(); set('stalled'); return }
      redrives++; setInfo(i => `${i.split(' ')[0] || 'e-'} r${redrives}`); send(want + (redrives >= 2 ? W.nudgeS : 0)); lastT = null; lastAt = now
    }
    const startWatch = () => { lastT = null; lastAt = Date.now(); if (!watch) watch = window.setInterval(tick, W.pollMs) }
    const drive = (s: number) => { want = s; redrives = 0; if (ready) { send(s); startWatch() } }
    handle({ seek: s => { if (!dead && !failed) drive(s) } })
    const clock = window.setInterval(() => {
      if (stateRef.current !== 'playing') return
      const c = player.current?.getCurrentTime?.(); if (typeof c === 'number') setTime(Math.floor(c))
    }, 1000)
    loadYT().then(YT => {
      if (dead || !host.current) return
      const target = document.createElement('div'); host.current.appendChild(target)
      player.current = new YT.Player(target, {
        videoId: vid, width: '100%', height: '100%',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, enablejsapi: 1, origin: window.location.origin },
        events: {
          onReady: () => {
            if (dead) return
            ready = true; if (stateRef.current === 'loading') set('ready')
            if (want !== null) { send(want); startWatch() }
          },
          onStateChange: e => {
            if (dead) return
            const next: PlayerState | null = e.data === 1 ? 'playing' : e.data === 3 ? 'buffering' : e.data === 2 ? 'paused' : e.data === 0 ? 'ended' : null
            if (!next) return
            const was = moving(); set(next)
            if (next === 'playing') { const c = player.current?.getCurrentTime?.(); if (typeof c === 'number') setTime(Math.floor(c)) }
            if (watch && !was && moving()) { lastT = null; lastAt = Date.now() }  // the stall clock starts when the player starts to buffer or play
          },
          onError: e => { if (dead) return; setInfo(`e${e.data} r${redrives}`); failed = true; stopWatch(); set('error') },
        },
      })
    }).catch(() => { if (!dead) { failed = true; set('error') } })
    return () => {
      dead = true; stopWatch(); clearInterval(clock); handle(null)
      try { player.current?.destroy() } catch { /* ignore */ }
      player.current = null; if (host.current) host.current.innerHTML = ''
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vid])
  return (
    <div className="min-w-0" data-player-state={state} data-player-time={time} data-player-info={info}>
      <div className="label mb-1 truncate" style={{ color }} title={label}>{label}</div>
      <div ref={host} className="aspect-video rounded-lg overflow-hidden border border-white/10 bg-black [&>iframe]:w-full [&>iframe]:h-full" title={label} />
    </div>
  )
}

function Bars({ title, unit, a, b, max, bl }: { title: string; unit: string; a: number; b: number; max: number; bl?: string }) {
  const w = (v: number) => `${Math.max(2, Math.min(100, (v / (max || 1)) * 100))}%`
  const row = (v: number, col: string, tag: string) => (
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 whitespace-nowrap text-[13px] text-slate-300">{tag}</span>
      <div className="flex-1 h-3 rounded bg-ink-900/80 overflow-hidden"><div className="h-full rounded transition-all duration-700" style={{ width: w(v), background: col }} /></div>
      <span className="w-16 text-right text-[13px] font-mono text-slate-300">{Number.isFinite(v) ? Math.round(v * 10) / 10 : '—'}{unit}</span>
    </div>)
  return <div className="space-y-1"><div className="text-[13px] text-slate-400">{title}</div>{row(a, C_A, 'EN')}{row(b, C_B, bl ?? 'ALT')}</div>
}

export default function LangComparePanel({ defaultVideoId, defaultTitle, onUnavailable }: { defaultVideoId?: string; defaultTitle?: string; onUnavailable: () => void }) {
  const [lang, setLang] = useState('zh')
  const enId = defaultVideoId || DEFAULT_EN
  const [pairs, setPairs] = useState<LangPair[] | null>(null)
  const [pairSource, setPairSource] = useState(''); const [pairNotes, setPairNotes] = useState<string[]>([])
  const [finding, setFinding] = useState(false)
  const [err, setErr] = useState('')
  const [comparing, setComparing] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [res, setRes] = useState<CompareResult | null>(null)
  const [narrating, setNarrating] = useState(false)
  const reqId = useRef(0)  // cancel-safe: stale responses are ignored
  const vA = useRef<VHandle | null>(null), vB = useRef<VHandle | null>(null)
  const audioEl = useRef<HTMLAudioElement | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; reqId.current++; audioEl.current?.pause(); window.speechSynthesis?.cancel() } }, [])

  useEffect(() => {
    if (comparing === null) return
    const t0 = Date.now(); setElapsed(0)
    const h = window.setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 500)
    return () => clearInterval(h)
  }, [comparing])

  // Show what is already done for this talk and language (saved results only; no search, no Gemini)
  useEffect(() => {
    let live = true
    api<{ pairs: LangPair[] }>(`/api/pairs/known?video_id=${encodeURIComponent(enId)}&lang=${lang}`).then(r => {
      if (live && r.ok && r.data?.pairs?.length) setPairs(cur => cur ?? r.data!.pairs)
    })
    return () => { live = false }
  }, [enId, lang])

  const find = async () => {
    const id = ++reqId.current
    setFinding(true); setErr(''); setPairs(null); setRes(null); setComparing(null)
    const r = await api<{ pairs: LangPair[]; source: string; notes: string[] }>('/api/pairs/find', { video_id: enId, languages: [lang] })
    if (!alive.current || id !== reqId.current) return
    setFinding(false)
    if (unavailable(r)) { onUnavailable(); return }
    if (!r.ok || !r.data) { setErr(explain(r, 'The search for the other-language talk failed.')); return }
    const k = await api<{ pairs: LangPair[] }>(`/api/pairs/known?video_id=${encodeURIComponent(enId)}&lang=${lang}`)
    if (!alive.current || id !== reqId.current) return
    const done = new Set((k.data?.pairs ?? []).filter(p => p.compared).map(p => p.video_id))
    setPairs((r.data.pairs ?? []).filter(p => p.lang === lang || !p.lang).map(p => ({ ...p, compared: done.has(p.video_id) }))); setPairSource(r.data.source ?? ''); setPairNotes(r.data.notes ?? [])
  }
  const compare = async (p: LangPair) => {
    const id = ++reqId.current
    setComparing(p.video_id); setErr(''); setRes(null)
    const r = await api<CompareResult>('/api/compare', { a_video_id: enId, b_video_id: p.video_id, a_lang: 'en', b_lang: p.lang || lang, window_s: 900 })
    if (!alive.current || id !== reqId.current) return
    setComparing(null)
    if (unavailable(r)) { onUnavailable(); return }
    if (!r.ok || !r.data) { setErr(explain(r, 'The comparison did not finish.')); return }
    setRes(r.data); playCue('WANT_TO_LEARN_HIT')
  }
  const cancel = () => { reqId.current++; setComparing(null); setFinding(false) }

  const seekBoth = (aS?: number, bS?: number) => { if (aS != null) vA.current?.seek(aS); if (bS != null) vB.current?.seek(bS) }

  const narrate = async () => {
    if (!res) return
    const text = res.takeaways.join(' ')
    setNarrating(true); playCue('REINFORCES_KNOWN'); audioEl.current?.pause(); window.speechSynthesis?.cancel()
    const local = () => {
      if (!('speechSynthesis' in window)) { setNarrating(false); return }
      const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'
      const vs = window.speechSynthesis.getVoices()
      const v = vs.find(x => x.lang === 'en-US') ?? vs.find(x => x.lang.startsWith('en'))
      if (v) u.voice = v
      u.onend = u.onerror = () => setNarrating(false)
      window.speechSynthesis.speak(u)
    }
    const r = await api<{ audio_url: string | null; text: string; lang: string }>('/api/narrate', { session_id: res.a.video_id, text, sig: res.takeaways_sig, lang: 'en-US' })
    if (r.ok && r.data?.audio_url) {
      const a = new Audio(r.data.audio_url); audioEl.current = a; a.onended = () => setNarrating(false)
      a.play().catch(local); return
    }
    local()
  }

  const sharedNames = new Set((res?.case_studies.shared ?? []).map(s => s.name.toLowerCase()))
  const isShared = (n: string) => sharedNames.has(n.toLowerCase())
  const dmax = (k: keyof CmpDensity) => res ? Math.max(Number(res.density.a[k]) || 0, Number(res.density.b[k]) || 0, 1) : 1
  const status = STATUS[Math.min(STATUS.length - 1, Math.floor(elapsed / 9))]
  const busy = finding || comparing !== null

  return (
    <div className="h-full min-h-0 overflow-y-auto px-5 py-3 space-y-5">
      <section>
        <p className="text-[13px] text-slate-300 mb-2 max-w-[80ch]">The same event, told in two languages: Clipestry finds a version of the English talk in another language and compares the two side by side.</p>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0" title="The English talk is fixed: the keynote of this event">
            <span className="text-[13px] text-slate-300">English talk</span><b className="text-xs" style={{ color: C_A }}>EN</b>
            <span className="text-[14px] font-semibold text-slate-100 truncate max-w-[360px]">{defaultTitle || 'The selected talk'}</span>
          </div>
          <span className="text-xl text-slate-300" aria-hidden>⇄</span>
          <div className="flex items-center gap-2">
            <span className="text-[13px] text-slate-200">a version in</span>
            <div className="flex gap-1">
              {COMPARE_LANGS.map(l => (
                <button key={l} className={`btn !py-1 !text-[14px] ${lang === l ? 'btn-primary' : ''}`} disabled={busy}
                  onClick={() => { setLang(l); setPairs(null); setRes(null); setErr('') }}>{langName(l)}</button>))}
            </div>
          </div>
          <button className="btn btn-primary" disabled={busy} onClick={find}>{finding ? 'Searching…' : `Find ${langName(lang)} versions`}</button>
          {busy && <button className="btn" onClick={cancel}>Cancel</button>}
          {(pairSource || res) && (res?.source ?? pairSource) === 'fixture' && (
            <span className="ml-auto text-xs px-2 py-1 rounded-full border border-want/50 text-want bg-want/10"title="Gemini could not be reached, so earlier results are shown">Showing saved results (live search unavailable)</span>)}
        </div>
        {err && <p className="text-xs text-warn mt-2">{err}</p>}
        {[...pairNotes, ...(res?.notes ?? [])].length > 0 && (
          <details className="mt-2 text-[13px] text-slate-400"><summary className="cursor-pointer hover:text-slate-200">How these were found</summary>
            <ul className="list-disc ml-5 mt-1 max-w-[70ch]">{[...pairNotes, ...(res?.notes ?? [])].map((n, i) => <li key={i}>{n}</li>)}</ul></details>)}
      </section>

      {pairs && (
        <section className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-x-8 gap-y-4 border-t border-ink-500 pt-4">
          {pairs.length === 0 && <div className="text-sm text-slate-300">No pairs found for this language.</div>}
          {pairs.map(p => (
            <div key={p.video_id} className="pop space-y-2">
              <div className="flex items-center gap-2">
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${REL_STYLE[p.relation] ?? 'border-white/20 text-slate-300'}`} title={p.relation}>{REL_NAME[p.relation] ?? 'Related video'}</span>
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-300" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.confidence * 100)}
                  aria-label="How likely the same event" title={[`${Math.round(p.confidence * 100)}% likely the same event`, ...(p.reasons ?? []).map(r => `• ${r}`)].join('\n')}>
                  <span className="w-12 h-1.5 rounded-full bg-ink-700 overflow-hidden" aria-hidden="true"><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round(p.confidence * 100)}%` }} /></span>
                  {Math.round(p.confidence * 100)}%</span>
                <span className="ml-auto font-mono text-xs text-slate-300">{p.duration_s != null ? mmss(p.duration_s) : '—'}</span>
              </div>
              <div className="text-[13px] font-semibold leading-snug">{p.title}</div>
              <div className="text-[13px] text-slate-300">Channel: {p.channel}</div>
              <button className="btn btn-primary" disabled={busy} onClick={() => compare(p)}>{comparing === p.video_id ? 'Comparing…' : p.compared ? '✓ Open the saved comparison' : '⇄ Compare with the English talk'}</button>
              {p.compared && <div className="text-xs text-known">Compared before: opens at once</div>}
            </div>))}
        </section>)}

      {comparing !== null && (
        <section className="border-t border-ink-500 pt-4 space-y-2">
          <div className="flex items-center gap-3">
            <span className="w-3 h-3 rounded-full bg-accent animate-pulse" />
            <span className="text-sm text-slate-200">{status}</span>
            <span className="ml-auto font-mono text-xs text-slate-400">{mmss(elapsed)} elapsed · live runs take about a minute</span>
          </div>
          <div className="h-1.5 rounded bg-ink-900 overflow-hidden"><div className="h-full bg-gradient-to-r from-accent to-cyan2 transition-all duration-500" style={{ width: `${Math.min(95, (elapsed / 75) * 100)}%` }} /></div>
        </section>)}

      {res && (<>
        {/* The players stay at the top while the ideas below scroll, so a click never moves them out of view. */}
        <section className="sticky -top-3 z-10 bg-ink-950 border-b border-ink-500 py-3">
          <div className="grid grid-cols-2 gap-3 max-w-[760px] mx-auto">
            <Embed vid={res.a.video_id} label={`EN · ${res.a.title}`} color={C_A} handle={h => { vA.current = h }} />
            <Embed vid={res.b.video_id} label={`${langName(res.b.lang)} · ${res.b.title}`} color={C_B} handle={h => { vB.current = h }} />
          </div>
          <p className="text-[13px] text-slate-300 mt-2 text-center">Click an idea or a crossing below, or a case study, and both videos jump to it.</p>
        </section>

        <section>
          <div className="flex items-baseline gap-4 flex-wrap mb-3">
            <h2 className="text-[16px] font-semibold text-slate-100">{res.aligned.length} ideas in both, {res.a.concepts.filter(c => !res.aligned.some(x => x.a_id === c.id)).length} only in English, {res.b.concepts.filter(c => !res.aligned.some(x => x.b_id === c.id)).length} only in {langName(res.b.lang)}</h2>
            <span className="text-[13px] text-slate-300"><b style={{ color: C_SHARED }}>━</b> in both (the number on each line: how similar, 1 = the same) · <b style={{ color: C_A }}>○</b> English only · <b style={{ color: C_B }}>○</b> {langName(res.b.lang)} only</span>
          </div>
          <LangWarps res={res} colors={{ shared: C_SHARED, a: C_A, b: C_B }} onSeek={seekBoth} />
        </section>

        {(res.a.summary_en || res.b.summary_en) && (
          <section className="border-t border-ink-500 pt-4">
            <div className="label mb-2">What each talk is about</div>
            <div className="grid grid-cols-2 gap-6 text-[13px] leading-snug [&>p]:max-w-[62ch]">
              <p className="text-slate-300"><b style={{ color: C_A }}>EN</b> {res.a.summary_en}</p>
              <p className="text-slate-300"><b style={{ color: C_B }}>{langName(res.b.lang)}</b> {res.b.summary_en}</p>
            </div>
          </section>)}

        <section className="border-t border-ink-500 pt-4">
          <div className="label mb-2">Slide density</div>
          <div className="grid grid-cols-2 gap-6">
            <div className="space-y-3">
              <Bars title="Slides per minute" unit="" a={res.density.a.slides_per_min} b={res.density.b.slides_per_min} max={dmax('slides_per_min')} bl={langName(res.b.lang)} />
              <Bars title="Words per slide" unit="" a={res.density.a.words_per_slide} b={res.density.b.words_per_slide} max={dmax('words_per_slide')} bl={langName(res.b.lang)} />
              <Bars title="Text-heavy slides" unit="%" a={res.density.a.text_heavy_pct} b={res.density.b.text_heavy_pct} max={100} bl={langName(res.b.lang)} />
            </div>
            <div className="space-y-2 text-[13px]">
              <div><b style={{ color: C_A }}>EN</b> <span className="text-slate-300">{res.density.a.visual_style}</span></div>
              <div><b style={{ color: C_B }}>{langName(res.b.lang)}</b> <span className="text-slate-300">{res.density.b.visual_style}</span></div>
              {(res.density.a.evidence || res.density.b.evidence) && <p className="text-[13px] text-slate-300 max-w-[62ch]">{res.density.a.evidence} {res.density.b.evidence}</p>}
            </div>
          </div>
        </section>

        <section className="border-t border-ink-500 pt-4">
          <div className="flex items-baseline gap-3 mb-2"><span className="label">Case studies</span><span className="text-[13px] text-slate-300"><b style={{ color: C_SHARED }}>━</b> in both talks</span></div>
          <div className="grid grid-cols-2 gap-x-4 text-[13px]">
            <b style={{ color: C_A }}>EN</b><b style={{ color: C_B }}>{langName(res.b.lang)}</b>
            {Array.from({ length: Math.max(res.case_studies.a.length, res.case_studies.b.length) }).map((_, i) => {
              const cell = (cs: (typeof res.case_studies.a)[number] | undefined, side: 'a' | 'b') => cs ? (
                <button key={side + i} onClick={() => side === 'a' ? seekBoth(cs.at_s) : seekBoth(undefined, cs.at_s)}
                  className="text-left px-2 py-1.5 mt-1 rounded hover:bg-ink-700">
                  <div className={`font-semibold ${isShared(cs.name) ? 'text-known' : 'text-slate-100'}`} title={isShared(cs.name) ? 'In both talks' : undefined}>
                    {isShared(cs.name) && <b aria-label="In both talks: ">━ </b>}{cs.name}</div>
                  <div className="text-[11px] text-slate-300">{cs.industry} · {mmss(cs.at_s)}</div>
                  <div className="text-slate-400">{cs.claim}</div>
                </button>) : <div key={side + i} />
              return [cell(res.case_studies.a[i], 'a'), cell(res.case_studies.b[i], 'b')]
            })}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-8 border-t border-ink-500 pt-4">
          <div>
            <div className="label mb-2">Framing differences</div>
            <div className="text-[13px]">
              {res.framing.map((f, i) => (
                <div key={i} className="grid grid-cols-[90px_1fr_1fr] gap-2 px-2 py-1.5 border-t border-ink-600 first:border-t-0">
                  <b className="text-slate-400">{f.aspect}</b><span>{f.a}</span><span>{f.b}</span></div>))}
            </div>
          </div>
          <div>
            <div className="flex items-center mb-2"><span className="label">Takeaways</span>
              <button className="btn ml-auto" onClick={narrate}>{narrating ? 'Narrating…' : 'Narrate takeaways'}</button></div>
            <ul className="list-disc ml-4 text-[14px] text-slate-300 space-y-1 max-w-[64ch]">{res.takeaways.map((t, i) => <li key={i}>{t}</li>)}</ul>
          </div>
        </section>
      </>)}
    </div>
  )
}
