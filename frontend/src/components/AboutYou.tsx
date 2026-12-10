import { useRef, useState } from 'react'
import { canDictate, dictate } from '../utils/dictation'

const QUICK = ['backend engineer', 'ML engineer', 'data engineer', 'platform / SRE', 'security', 'engineering manager']

interface Props {
  value: string; onChange: (v: string) => void
  onSubmit?: () => void; submitLabel?: string; busy?: boolean; compact?: boolean
  /** Set while the server is limiting text requests: the box and what it drives are off, and this says why and for how long. */
  pausedMsg?: string | null
}

/** "Tell us about you": type or speak a sentence; quick chips add a role. */
export default function AboutYou({ value, onChange, onSubmit, submitLabel = 'Use this', busy, compact, pausedMsg }: Props) {
  const paused = !!pausedMsg
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const base = useRef('')
  const mic = () => {
    if (listening) { stop.current?.(); return }
    setErr(null); setNotice(null); base.current = value.trim()
    stop.current = dictate((t, i) => { onChange([base.current, t].filter(Boolean).join(' ')); setInterim(i) },
      (e, n) => { setListening(false); setInterim(''); if (e) setErr(e); if (n) setNotice(n) })
    if (stop.current) setListening(true)
  }
  const add = (role: string) => onChange(value.trim() ? `${value.trim()} I'm a ${role}.` : `I'm a ${role}.`)
  return (
    <div className="space-y-2">
      <div className="relative">
        <textarea className={`input !text-[14px] resize-none pr-14 leading-snug ${compact ? 'h-[64px]' : 'h-[84px]'}`} value={listening && interim ? `${value} ${interim}` : value}
          onChange={e => onChange(e.target.value)} aria-label="About you" disabled={paused}
          placeholder="Type or press the mic and say it, e.g. “I'm a backend engineer running Kubernetes and Kafka. I want to learn how AWS builds AI chips and data centers.”" />
        {canDictate() && (
          <button type="button" onClick={mic} aria-pressed={listening} disabled={paused} title={listening ? 'Stop listening' : 'Speak instead of typing'}
            className={`absolute right-2 top-2 w-10 h-10 rounded-full grid place-items-center border transition ${listening ? 'bg-warn border-warn text-ink-950 animate-pulse' : 'bg-ink-600 border-white/20 text-slate-100 hover:bg-ink-500'}`}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>)}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {listening && <span className="text-[13px] text-warn font-semibold">● Listening… press the mic to stop</span>}
        {!listening && notice && <span className="text-[13px] text-slate-300">{notice}</span>}
        {!listening && QUICK.map(r => <button key={r} type="button" disabled={paused} className="btn !py-0.5 !px-2 !text-xs" onClick={() => add(r)}>+ {r}</button>)}
        {onSubmit && <button className="btn btn-primary ml-auto" disabled={paused || busy || !value.trim()} onClick={onSubmit}>{busy ? 'Thinking…' : submitLabel}</button>}
      </div>
      {err && <p className="text-xs text-warn">{err}</p>}
      {pausedMsg && <p className="text-[13px] text-warn" role="status" data-testid="text-paused">{pausedMsg}</p>}
    </div>)
}
