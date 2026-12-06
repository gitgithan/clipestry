import type { KState } from '../types'

interface Props { label: string; state: KState; onSet: (s: KState) => void; why?: string; title?: string; extra?: string }

/** A topic with two explicit choices: ✓ I know this, ★ I want to learn this. Click the active one again to clear. */
export default function TopicChip({ label, state, onSet, why, title, extra }: Props) {
  const suggested = !!why && state !== 'neutral'
  const box = (state === 'known' ? 'border-known/70 bg-known/15' : state === 'want' ? 'border-want/70 bg-want/15' : 'border-white/20 bg-ink-700') + (suggested ? ' border-dashed' : '')
  const btn = (s: 'known' | 'want', icon: string, name: string) => (
    <button type="button" aria-pressed={state === s} title={state === s ? `Clear “${name}”` : name} onClick={() => onSet(state === s ? 'neutral' : s)}
      className={`w-6 h-6 rounded-full grid place-items-center text-[12px] font-bold transition ${state === s ? (s === 'known' ? 'bg-known text-ink-950' : 'bg-want text-ink-950') : 'text-slate-300 hover:bg-white/10 hover:text-slate-50'}`}>{icon}</button>)
  return (
    <span className={`inline-flex items-center gap-0.5 pl-2.5 pr-1 py-0.5 rounded-full border text-[13px] font-medium ${box}`} title={[title, why && `Suggested: ${why}`].filter(Boolean).join('\n')} data-suggested={suggested || undefined}>
      {suggested && <span className="sr-only">(suggested) </span>}
      <span className={`mr-1 ${state === 'known' ? 'text-known' : state === 'want' ? 'text-want' : 'text-slate-100'}`}>{label}</span>
      {extra && <span className="mr-1 text-xs font-mono text-slate-400">{extra}</span>}
      {btn('known', '✓', 'I know this')}{btn('want', '★', 'I want to learn this')}
    </span>)
}

/** Legend for the marks on topic chips; the dashed outline only when some marks were suggested. */
export function MarkLegend({ suggested }: { suggested?: boolean }) {
  return (
    <span className="text-[13px] text-slate-300">
      <span className="text-known">✓ I know this</span> · <span className="text-want">★ I want to learn this</span>
      {suggested && <> · <span className="inline-block w-5 h-3 align-[-1px] rounded-full border border-dashed border-slate-300" aria-hidden="true" /> suggested from what you said, check it</>}
    </span>)
}
