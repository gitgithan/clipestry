import { useState } from 'react'

export interface Step { n: number; title: string; hint: string; done: boolean }

/** Numbered guide: shows what to do next and ticks steps off as the user does them. */
export default function HowTo({ steps }: { steps: Step[] }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem('howto-hidden') === '1')
  const cur = steps.find(s => !s.done)?.n ?? 0
  if (hidden) return (
    <button className="text-sm text-accent underline underline-offset-2 text-left" onClick={() => { localStorage.removeItem('howto-hidden'); setHidden(false) }}>Show the steps</button>)
  // One line: numbered steps with the current one's hint inline.
  const now = steps.find(s => s.n === cur)
  return (
    <section className="flex items-center gap-2 text-[13px] min-w-0">
      <ol className="flex items-center gap-1.5 shrink-0">
        {steps.map(s => (
          <li key={s.n} title={s.hint} className={`flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full border ${s.done ? 'border-known/40 text-known' : s.n === cur ? 'border-accent bg-accent/15 text-slate-50' : 'border-white/10 text-slate-300'}`}>
            <span className={`w-5 h-5 rounded-full grid place-items-center text-xs font-bold ${s.done ? 'bg-known text-ink-950' : s.n === cur ? 'bg-accent text-ink-950' : 'bg-ink-500 text-slate-100'}`}>{s.done ? '✓' : s.n}</span>
            <span className="font-semibold">{s.title}</span>
          </li>))}
      </ol>
      {now && <span className="text-slate-300 truncate">{now.hint}</span>}
      <button className="ml-auto shrink-0 text-xs text-slate-400 hover:text-slate-100" onClick={() => { localStorage.setItem('howto-hidden', '1'); setHidden(true) }} title="Hide the steps">✕</button>
    </section>
  )
}
