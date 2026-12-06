import type { KState } from '../types'

interface Props { label: string; state: KState; onSet: (s: KState) => void; why?: string; title?: string; extra?: string }

/** A topic with two explicit choices: ✓ I know this, ★ I want to learn this. Click the active one again to clear. */
export default function TopicChip({ label, state, onSet, why, title, extra }: Props) {
  const box = state === 'known' ? 'border-known/70 bg-known/15' : state === 'want' ? 'border-want/70 bg-want/15' : 'border-white/20 bg-ink-700'
  const btn = (s: 'known' | 'want', icon: string, name: string) => (
    <button type="button" aria-pressed={state === s} title={state === s ? `Clear “${name}”` : name} onClick={() => onSet(state === s ? 'neutral' : s)}
      className={`w-6 h-6 rounded-full grid place-items-center text-[12px] font-bold transition ${state === s ? (s === 'known' ? 'bg-known text-ink-950' : 'bg-want text-ink-950') : 'text-slate-300 hover:bg-white/10 hover:text-slate-50'}`}>{icon}</button>)
  return (
    <span className={`inline-flex items-center gap-0.5 pl-2.5 pr-1 py-0.5 rounded-full border text-[13px] font-medium ${box}`} title={[title, why && `Suggested: ${why}`].filter(Boolean).join('\n')}>
      <span className={`mr-1 ${state === 'known' ? 'text-known' : state === 'want' ? 'text-want' : 'text-slate-100'}`}>{label}</span>
      {extra && <span className="mr-1 text-xs font-mono text-slate-400">{extra}</span>}
      {why && state !== 'neutral' && <span className="mr-0.5 text-[11px] font-semibold px-1 rounded border border-cyan2/70 text-slate-100" aria-label="suggested" title="Suggested from what you told us; change it if it is wrong">suggested</span>}
      {btn('known', '✓', 'I know this')}{btn('want', '★', 'I want to learn this')}
    </span>)
}
