import { useEffect, useRef, useState } from 'react'
import { TRIGGERS } from '../utils/triggers'
import type { AlertItem, EventClass } from '../types'

const STYLE: Record<EventClass, { color: string; tag: string; icon: string }> = Object.fromEntries(
  (Object.keys(TRIGGERS) as EventClass[]).map(k => [k, { color: TRIGGERS[k].color, tag: TRIGGERS[k].name, icon: TRIGGERS[k].icon }])) as never

interface Props {
  alerts: AlertItem[]
  muted: boolean
  onMute: (m: boolean) => void
  onAlertClick: (a: AlertItem) => void
  speakingUid?: number | null
  onReplay: (a: AlertItem) => void
  lang: string
  onLang: (l: string) => void
  onTranslate: () => void
  translating: boolean
  translations: Record<number, { headline: string; body: string }>
  canTranslate: boolean
  onDismiss: (uid: number) => void
  onClear: () => void
  onStop: () => void
}
const LANGS: [string, string][] = [['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['ja', '日本語'], ['zh', '中文'], ['hi', 'हिन्दी'], ['pt', 'Português'], ['ko', '한국어']]

export default function ProactiveCopilot({ alerts, muted, onMute, onAlertClick, speakingUid, onReplay, lang, onLang, onTranslate, translating, translations, canTranslate, onDismiss, onClear, onStop }: Props) {
  const top = useRef<HTMLDivElement>(null)
  const seen = useRef(false)   // after alerts were shown and dismissed, the empty state should not say "yet"
  if (alerts.length > 0) seen.current = true
  useEffect(() => { top.current?.scrollTo({ top: 0, behavior: 'smooth' }) }, [alerts.length])
  return (
    <section className="panel p-3 flex flex-col min-h-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-y-1.5 mb-2">
        <span className="label flex items-center gap-1.5">Copilot</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {canTranslate && (<>
            <select className="input !w-auto !py-0.5 !text-xs" title="Language of the spoken alerts" aria-label="Alert language" value={lang} onChange={e => onLang(e.target.value)}>
              {LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select>
            {translating && <span className="text-[11px] text-slate-300">translating…</span>}
          </>)}
          <button className="btn !py-0.5 !px-2 !text-xs" title="Stop the copilot's voice now (the video keeps playing)" onClick={onStop}>■ Stop voice</button>
          <button className={`btn !py-0.5 !px-2 !text-xs ${muted ? '!text-warn' : ''}`} title={muted ? 'Alerts are silent; click to hear them again' : 'Keep the alerts on screen but silent'} onClick={() => onMute(!muted)}>{muted ? '🔇 Unmute voice' : '🔊 Mute voice'}</button>
          {alerts.length > 0 && <button className="btn !py-0.5 !px-2 !text-xs" title="Remove all alerts from this list" onClick={onClear}>Clear all ({alerts.length})</button>}
        </div>
      </div>
      <div ref={top} className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
        {alerts.length === 0 && seen.current && <p className="text-[14px] text-slate-300 py-5 text-center leading-snug">No alerts showing. The next one comes at the next trigger dot, or press <b className="text-slate-100">⏭ Next trigger</b>.</p>}
        {alerts.length === 0 && !seen.current && <p className="text-[14px] text-slate-300 py-5 text-center leading-snug">No alerts yet. Press play, or press <b className="text-slate-100">⏭ Next trigger</b> under the video. The copilot speaks (with a sound) at each trigger: ✓ familiar ground, ★ you wanted this, 📚 where it came from, ⚠ legacy superseded.</p>}
        {alerts.map((a, idx) => {
          const s = STYLE[a.class] ?? STYLE.REINFORCES_KNOWN
          if (idx > 0 && speakingUid !== a.uid) return (
            <button key={a.uid} onClick={() => onAlertClick(a)} title="Click to jump the video to this moment"
              className="w-full flex items-center gap-2.5 min-h-[34px] px-2 rounded-md hover:bg-white/5 text-left text-[13px] font-semibold">
              <i className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color }} />
              <span className="flex-1 truncate">{translations[a.uid]?.headline ?? a.headline}</span>
              <span className="text-xs text-slate-300 font-medium">{Math.floor(a.at_s / 60)}:{String(Math.floor(a.at_s % 60)).padStart(2, '0')}</span>
            </button>)
          return (
            <div key={a.uid} className={`pop rounded-lg bg-ink-900/80 border p-2.5 cursor-pointer hover:border-white/20 ${speakingUid === a.uid ? 'border-cyan2/70 shadow-[0_0_14px_rgba(166,139,255,.35)]' : 'border-white/5'}`}
              style={{ borderLeft: `3px solid ${s.color}` }} onClick={() => onAlertClick(a)} title="Click to jump the video to this moment">
              <div className="flex gap-2.5">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: s.color }}>{s.icon} {s.tag}{speakingUid === a.uid ? ' · 🔊' : ''}</span>
                    <span className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                      <span className="text-xs text-slate-300" title="Where in the talk this moment happens">⏱ {Math.floor(a.at_s / 60)}:{String(Math.floor(a.at_s % 60)).padStart(2, '0')}</span>
                      <button className="text-xs text-slate-300 hover:text-slate-50" title="Replay voice" onClick={e => { e.stopPropagation(); onReplay(a) }}>▶ replay</button>
                      <button className="text-[13px] leading-none text-slate-300 hover:text-slate-50" title="Dismiss" onClick={e => { e.stopPropagation(); onDismiss(a.uid) }}>×</button>
                    </span>
                  </div>
                  <div className="text-[13px] font-semibold mt-0.5">{translations[a.uid]?.headline ?? a.headline}</div>
                  <p className="text-[13px] text-slate-300 leading-snug mt-0.5">{translations[a.uid]?.body ?? a.body}</p>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
