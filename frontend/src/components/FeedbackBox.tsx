import { useState } from 'react'
import { api } from '../api'
import { explain } from '../utils/limits'

const KINDS: [string, string, string][] = [
  ['conference', 'A conference to add', 'Tell us which event you want, with its link if you have one'],
  ['feature', 'A feature I want', 'Something the app cannot do yet'],
  ['improvement', 'Make something better', 'Something works but could be easier or clearer'],
  ['problem', 'Something is broken', 'A mistake, a crash or a wrong result'],
  ['other', 'Something else', ''],
]
const AREAS: [string, string][] = [['', 'Not sure'], ['conference-picker', 'Conference picker'], ['single-video', 'Single video'], ['lang-compare', 'Language compare'], ['voice', 'Voice'], ['map', 'Concept map'], ['other', 'Other']]

/** A small structured feedback form in a popover. Anonymous: nothing identifies the sender; the developer reads the answers. */
export default function FeedbackBox() {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState('conference')
  const [area, setArea] = useState('')
  const [rating, setRating] = useState(0)
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const [problem, setProblem] = useState('')
  const ok = text.trim().length >= 5

  const send = async () => {
    setState('sending')
    const r = await api('/api/feedback', { kind, text: text.trim(), area: area || null, rating: rating || null, url: kind === 'conference' && url.trim() ? url.trim() : null })
    if (r.ok) { setState('sent'); setText(''); setUrl(''); setRating(0) } else { setProblem(explain(r, 'Your feedback was not sent.')); setState('failed') }
  }

  return (
    <div className="relative">
      <button className="btn !text-[13px]" onClick={() => { setOpen(o => !o); if (state === 'sent') setState('idle') }} aria-expanded={open} title="Tell the developer what you want or what is wrong">Feedback</button>
      {open && (
        <div role="dialog" aria-label="Send feedback" className="absolute right-0 top-full mt-2 w-[380px] z-30 rounded-lg border border-white/20 bg-ink-800 p-4 shadow-xl space-y-3 text-sm">
          {state === 'sent' ? (
            <div className="space-y-2">
              <p className="font-semibold">Thank you. The developer reads every note.</p>
              <p className="text-slate-300 text-[13px]">Nothing about you was saved: no name, address or contact.</p>
              <button className="btn" onClick={() => setState('idle')}>Send another</button>
            </div>
          ) : (<>
            <fieldset className="space-y-1.5">
              <legend className="text-[13px] text-slate-300 mb-1">What is this about?</legend>
              <div className="flex flex-wrap gap-1.5">
                {KINDS.map(([k, label, tip]) => (
                  <button key={k} type="button" title={tip} aria-pressed={kind === k} onClick={() => setKind(k)}
                    className={`px-2.5 py-1 rounded-full border text-[13px] ${kind === k ? 'border-accent bg-accent/15 text-slate-50' : 'border-white/15 text-slate-300 hover:text-slate-50'}`}>{label}</button>))}
              </div>
            </fieldset>
            {kind === 'conference' && (
              <label className="block text-[13px] text-slate-300">Link to the conference site or playlist (optional)
                <input className="input mt-1" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…" maxLength={2000} /></label>)}
            <label className="block text-[13px] text-slate-300">Tell us more
              <textarea className="input mt-1 h-24 resize-none" value={text} onChange={e => setText(e.target.value)} maxLength={600}
                placeholder={kind === 'conference' ? 'Which event and year, and which talks matter to you?' : 'What do you want, and what were you trying to do?'} />
              <span className="block text-right text-xs text-slate-400">{text.length}/600</span></label>
            <div className="flex items-center gap-3 text-[13px] text-slate-300">
              <label className="flex items-center gap-1.5">Where
                <select className="input !w-auto" value={area} onChange={e => setArea(e.target.value)}>{AREAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <span className="flex items-center gap-1" role="group" aria-label="How useful has the app been, 1 to 5">
                <span>Useful?</span>
                {[1, 2, 3, 4, 5].map(n => (
                  <button key={n} type="button" aria-label={`${n} of 5`} aria-pressed={rating === n} onClick={() => setRating(rating === n ? 0 : n)}
                    className={`w-6 h-6 rounded text-xs border ${rating >= n ? 'border-accent bg-accent/20 text-slate-50' : 'border-white/15 text-slate-400'}`}>{n}</button>))}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button className="btn btn-primary" disabled={!ok || state === 'sending'} onClick={() => void send()}>{state === 'sending' ? 'Sending…' : 'Send'}</button>
              <span className="text-xs text-slate-400">{ok || state === 'sending' ? 'Anonymous: we store only what you type here.' : `Write at least 5 characters to send (${text.trim().length} so far).`}</span>
            </div>
            {state === 'failed' && <p className="text-want text-[13px]">{problem}</p>}
          </>)}
        </div>)}
    </div>
  )
}
