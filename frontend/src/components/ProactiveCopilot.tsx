import { useEffect, useRef, useState } from 'react'
import { getMode, onMode, type VoiceMode } from '../utils/liveVoice'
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
  const [vm, setVm] = useState<VoiceMode>(getMode())
  useEffect(() => onMode(setVm), [])
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => { top.current?.scrollTo({ top: 0, behavior: 'smooth' }) }, [alerts.length])
  return (
    <section className="panel p-3 flex flex-col min-h-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-y-1.5 mb-2">
        <span className="label flex items-center gap-1.5"><i className="not-italic w-5 h-5 rounded-full bg-accent text-ink-950 grid place-items-center text-xs font-bold">5</i>Proactive copilot</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {canTranslate && (<>
            <select className="input !w-auto !py-1" value={lang} onChange={e => onLang(e.target.value)}>
              {LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select>
            <button className="btn !py-1" disabled={translating || lang === 'en'} onClick={onTranslate}>{translating ? 'Translating…' : 'Translate Briefing'}</button>
          </>)}
          <span className="text-xs text-slate-300" title="Voice path in use: Gemini Live, HTTP TTS, or browser speech">voice: {vm}</span>
          <button className="btn !py-1" title="Stop whatever is speaking right now" onClick={onStop}>■ Stop audio</button>
          <button className={`btn !py-1 ${muted ? '!text-warn' : ''}`} onClick={() => onMute(!muted)}>{muted ? '🔇 Muted' : '🔊 Voice on'}</button>
          {alerts.length > 0 && <button className="btn !py-1" title="Remove all alerts" onClick={onClear}>Clear all ({alerts.length})</button>}
        </div>
      </div>
      <div ref={top} className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
        {alerts.length === 0 && <p className="text-[14px] text-slate-300 py-5 text-center leading-snug">No alerts yet. Press play, or press <b className="text-slate-100">⏭ Next trigger</b> under the video. The copilot speaks (with a sound) at each trigger: ✓ familiar ground, ★ you wanted this, 📚 where it came from, ⚠ legacy superseded.</p>}
        {alerts.map(a => {
          const s = STYLE[a.class] ?? STYLE.REINFORCES_KNOWN
          return (
            <div key={a.uid} className={`pop rounded-lg bg-ink-900/80 border p-2.5 cursor-pointer hover:border-white/20 ${speakingUid === a.uid ? 'border-cyan2/70 shadow-[0_0_14px_rgba(34,211,238,.35)]' : 'border-white/5'}`}
              style={{ borderLeft: `3px solid ${s.color}` }} onClick={() => onAlertClick(a)} title="Click to jump the video to this moment">
              <div className="flex gap-2.5">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: s.color }}>{s.icon} {s.tag}{speakingUid === a.uid ? ' · 🔊 speaking' : ''}</span>
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-slate-300" title="Where in the talk this moment happens">⏱ {Math.floor(a.at_s / 60)}:{String(Math.floor(a.at_s % 60)).padStart(2, '0')}</span>
                      <button className="text-xs text-slate-300 hover:text-white" title="Replay voice" onClick={e => { e.stopPropagation(); onReplay(a) }}>▶ replay</button>
                      <button className="text-[13px] leading-none text-slate-300 hover:text-white" title="Dismiss" onClick={e => { e.stopPropagation(); onDismiss(a.uid) }}>×</button>
                    </span>
                  </div>
                  <div className="text-[13px] font-semibold mt-0.5">{translations[a.uid]?.headline ?? a.headline}</div>
                  <p className="text-[11.5px] text-slate-400 leading-snug mt-0.5">{translations[a.uid]?.body ?? a.body}</p>
                </div>
                {a.image && <img src={a.image} alt="" className="w-24 h-16 object-cover rounded-md border border-white/10 shrink-0 self-center" onError={e => (e.currentTarget.style.display = 'none')} />}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
