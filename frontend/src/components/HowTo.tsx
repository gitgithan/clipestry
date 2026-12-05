import { useState } from 'react'

export interface Step { n: number; title: string; hint: string; done: boolean }

/** Numbered guide: shows what to do next and ticks steps off as the user does them. */
export default function HowTo({ steps }: { steps: Step[] }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem('howto-hidden') === '1')
  const cur = steps.find(s => !s.done)?.n ?? 0
  if (hidden) return (
    <button className="text-sm text-accent underline underline-offset-2 text-left" onClick={() => { localStorage.removeItem('howto-hidden'); setHidden(false) }}>Show the how-to steps</button>)
  return (
    <section className="panel p-3 border-accent/40">
      <div className="flex items-center justify-between mb-2">
        <span className="label">How to use Clipestry</span>
        <button className="text-sm text-slate-300 hover:text-slate-50" onClick={() => { localStorage.setItem('howto-hidden', '1'); setHidden(true) }}>Hide ✕</button>
      </div>
      <ol className="grid grid-cols-2 gap-2">
        {steps.map(s => (
          <li key={s.n} className={`rounded-lg border p-2.5 flex gap-2.5 items-start transition ${s.done ? 'border-known/50 bg-known/10' : s.n === cur ? 'border-accent bg-accent/15 shadow-glow' : 'border-white/15 bg-ink-900'}`}>
            <span className={`shrink-0 w-6 h-6 rounded-full grid place-items-center text-sm font-bold ${s.done ? 'bg-known text-ink-950' : s.n === cur ? 'bg-accent text-ink-950' : 'bg-ink-500 text-slate-100'}`}>{s.done ? '✓' : s.n}</span>
            <span><b className="block text-sm text-slate-50 leading-tight">{s.title}</b>{!s.done && <span className="text-[13px] text-slate-300 leading-snug">{s.hint}</span>}</span>
          </li>))}
      </ol>
    </section>
  )
}
