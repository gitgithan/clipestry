import type { ReactNode } from 'react'
import { TRIGGERS } from '../utils/triggers'
import type { AlertItem, EventClass } from '../types'

const STYLE: Record<EventClass, { color: string; tag: string; icon: string }> = Object.fromEntries(
  (Object.keys(TRIGGERS) as EventClass[]).map(k => [k, { color: TRIGGERS[k].color, tag: TRIGGERS[k].name, icon: TRIGGERS[k].icon }])) as never

interface Props {
  alerts: AlertItem[]
  slot: { uid: number; done: boolean } | null
  queue: number[]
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
  onNext: () => void
  onDismiss: (uid: number) => void
  onClear: () => void
  onStop: () => void
  /** Rendered between the alert slot and the history (the mini map row). */
  between?: ReactNode
}
const LANGS: [string, string][] = [['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['ja', '日本語'], ['zh', '中文'], ['hi', 'हिन्दी'], ['pt', 'Português'], ['ko', '한국어']]
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** The copilot: one fixed alert slot (what is being said now, "+N next"), then a history in talk order. Nothing moves. */
export default function ProactiveCopilot({ alerts, slot, queue, muted, onMute, onAlertClick, speakingUid, onReplay, lang, onLang, translating, translations, canTranslate, onNext, onDismiss, onClear, onStop, between }: Props) {
  const a = slot ? alerts.find(x => x.uid === slot.uid) ?? null : null
  const queued = queue.length
  // History: every alert not in the slot and not waiting, in the order it happens in the talk.
  const history = alerts.filter(x => x.uid !== a?.uid && !queue.includes(x.uid)).sort((x, y) => x.at_s - y.at_s)
  const s = a ? STYLE[a.class] ?? STYLE.REINFORCES_KNOWN : null
  const speaking = !!a && speakingUid === a.uid
  const status = !a ? '' : speaking ? '🔊 speaking' : muted && !slot?.done ? 'muted' : slot?.done ? 'said' : 'next up'
  return (<>
    <section className="panel p-3 shrink-0" aria-label="Copilot alert">
      <div className="flex items-center justify-between gap-2 mb-2 h-7">
        <span className="label">Copilot</span>
        <div className="flex items-center gap-1.5">
          {canTranslate && (<>
            <select className="input !w-[84px] !py-0.5 !text-xs" title="Language of the spoken alerts" aria-label="Alert language" value={lang} onChange={e => onLang(e.target.value)}>
              {LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select>
            {translating && <span className="text-[11px] text-slate-300">translating…</span>}
          </>)}
          <button className="btn !py-0.5 !px-2 !text-xs whitespace-nowrap" title="Stop the copilot's voice now and drop the waiting alerts (the video keeps playing)" onClick={onStop}>■ Stop voice</button>
          <button className={`btn !py-0.5 !px-2 !text-xs whitespace-nowrap ${muted ? '!text-warn' : ''}`} title={muted ? 'Alerts are silent and wait for you; click to hear them again' : 'Keep the alerts on screen but silent; each waits until you press Next'} onClick={() => onMute(!muted)}>{muted ? '🔇 Unmute voice' : '🔊 Mute voice'}</button>
        </div>
      </div>
      <div className={`h-[128px] rounded-lg border p-2.5 flex flex-col ${a ? 'bg-ink-900/80 cursor-pointer hover:border-white/25' : 'border-dashed border-white/15'} ${speaking ? 'border-cyan2/70' : a ? 'border-white/10' : ''}`}
        style={s ? { borderColor: speaking ? undefined : s.color + '99' } : undefined}
        onClick={a ? () => onAlertClick(a) : undefined} title={a ? 'Click to jump the video to this moment' : undefined}>
        {a && s ? (<>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: s.color }}>{s.icon} {s.tag}</span>
            <span className="text-xs text-slate-300 whitespace-nowrap truncate min-w-0">{mmss(a.at_s)} · {status}</span>
            <span className="flex-1" />
            <button className="shrink-0 text-xs text-slate-300 hover:text-slate-50" title="Hear it again" aria-label="Hear it again" onClick={e => { e.stopPropagation(); onReplay(a) }}>▶</button>
            <button className="shrink-0 text-[15px] leading-none text-slate-300 hover:text-slate-50 px-1" title="Remove this alert" aria-label="Remove this alert" onClick={e => { e.stopPropagation(); onDismiss(a.uid) }}>×</button>
          </div>
          <div className="text-[14px] font-semibold mt-1 line-clamp-1" title={translations[a.uid]?.headline ?? a.headline}>{translations[a.uid]?.headline ?? a.headline}</div>
          <p className="text-[13px] text-slate-300 leading-snug mt-0.5 line-clamp-2" title={translations[a.uid]?.body ?? a.body}>{translations[a.uid]?.body ?? a.body}</p>
          <div className="flex justify-end items-end h-6 mt-auto">
            {queued > 0 && <button className="btn !py-0 !px-2 !text-xs btn-primary" onClick={e => { e.stopPropagation(); onNext() }} title="Show the next waiting alert now">Next › <span className="font-normal">+{queued} waiting</span></button>}
          </div>
        </>) : (
          <p className="m-auto text-[13px] text-slate-300 text-center leading-snug max-w-[42ch]">
            {alerts.length ? 'No alert showing. The next one comes at the next trigger dot, or press ⏭ Next trigger.'
              : 'Alerts appear here, one at a time, with a sound and a spoken headline: ✓ familiar ground, ★ you wanted this, 📚 where it came from, ⚠ legacy superseded. Press play or ⏭ Next trigger.'}
          </p>)}
      </div>
    </section>
    {between}
    <section className="panel p-3 flex-1 min-h-0 flex flex-col" aria-label="Earlier alerts">
      <div className="flex items-center justify-between mb-1.5">
        <span className="label">Earlier alerts, in talk order</span>
        {alerts.length > 0 && <button className="btn !py-0.5 !px-2 !text-xs" title="Remove every alert, waiting ones included" onClick={onClear}>Clear all</button>}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto pr-1">
        {history.length === 0 && <p className="text-[13px] text-slate-400 py-2">Alerts move here once they've been shown.</p>}
        {history.map(h => {
          const hs = STYLE[h.class] ?? STYLE.REINFORCES_KNOWN
          return (
            <div key={h.uid} className="group flex items-center gap-2.5 min-h-[32px] px-2 rounded-md hover:bg-white/5 text-[13px]">
              <button onClick={() => onAlertClick(h)} title="Click to jump the video to this moment" className="flex-1 min-w-0 flex items-center gap-2.5 text-left">
                <span className="text-xs text-slate-300 font-mono w-[38px] shrink-0">{mmss(h.at_s)}</span>
                <i className="w-2 h-2 rounded-full shrink-0" style={{ background: hs.color }} aria-label={hs.tag} />
                <span className="flex-1 truncate font-semibold" title={translations[h.uid]?.headline ?? h.headline}>{translations[h.uid]?.headline ?? h.headline}</span>
              </button>
              <button className="text-xs text-slate-300 hover:text-slate-50 opacity-0 group-hover:opacity-100 focus:opacity-100" title="Hear it again" onClick={() => onReplay(h)}>▶</button>
              <button className="text-[14px] leading-none text-slate-300 hover:text-slate-50 opacity-0 group-hover:opacity-100 focus:opacity-100" title="Remove" aria-label="Remove" onClick={() => onDismiss(h.uid)}>×</button>
            </div>)
        })}
      </div>
    </section>
  </>)
}
