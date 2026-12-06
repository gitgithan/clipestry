import { useState } from 'react'
import type { CompareResult, Concept } from '../types'

type C = Concept & { english_label?: string }
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const MID = 240            // width of the crossing area between the two threads
const ROW_A = 44, ROW_B = 54  // the other language's rows carry an English gloss line

interface Props {
  res: CompareResult
  colors: { shared: string; a: string; b: string }
  /** Jump one or both videos: a = English seconds, b = other-language seconds. */
  onSeek: (aS?: number, bS?: number) => void
}

/** Two warps: each talk's ideas down its own thread in talk order; ideas in both are joined by a crossing thread. */
export default function LangWarps({ res, colors, onSeek }: Props) {
  const [hot, setHot] = useState<string | null>(null)   // "a_id|b_id" of the crossing under the pointer
  const A = [...res.a.concepts].sort((x, y) => x.start_s - y.start_s) as C[]
  const B = [...res.b.concepts].sort((x, y) => x.start_s - y.start_s) as C[]
  const pairA = new Map(res.aligned.map(al => [al.a_id, al])), pairB = new Map(res.aligned.map(al => [al.b_id, al]))
  const H = Math.max(A.length * ROW_A, B.length * ROW_B, 120)
  const yA = (i: number) => (i + 0.5) * (H / Math.max(1, A.length))
  const yB = (i: number) => (i + 0.5) * (H / Math.max(1, B.length))
  const iA = new Map(A.map((c, i) => [c.id, i])), iB = new Map(B.map((c, i) => [c.id, i]))
  const byA = new Map(A.map(c => [c.id, c])), byB = new Map(B.map(c => [c.id, c]))
  const lang = ({ zh: '中文', ja: '日本語' } as Record<string, string>)[res.b.lang] ?? res.b.lang.toUpperCase()

  // Click on either end or the crossing: both videos jump (one, if the idea is in only one talk).
  const seekA = (c: C) => { const al = pairA.get(c.id); onSeek(c.start_s, al ? byB.get(al.b_id)?.start_s : undefined) }
  const seekB = (c: C) => { const al = pairB.get(c.id); onSeek(al ? byA.get(al.a_id)?.start_s : undefined, c.start_s) }
  const key = (a: string, b: string) => `${a}|${b}`
  const hotA = (id: string) => { const al = pairA.get(id); return !!al && hot === key(al.a_id, al.b_id) }
  const hotB = (id: string) => { const al = pairB.get(id); return !!al && hot === key(al.a_id, al.b_id) }

  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_240px_minmax(0,1fr)] text-[12px] font-semibold text-slate-300 mb-2">
        <span className="text-right pr-4" style={{ color: colors.a }}>ENGLISH · IN TALK ORDER</span><span />
        <span className="pl-4" style={{ color: colors.b }}>{lang} · IN TALK ORDER</span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_240px_minmax(0,1fr)]" style={{ height: H }}>
        {/* English ideas, right-aligned against their thread */}
        <div className="relative">
          {A.map((c, i) => {
            const al = pairA.get(c.id), on = hotA(c.id)
            return (
              <button key={c.id} data-id={'a:' + c.id} onClick={() => seekA(c)} onMouseEnter={() => al && setHot(key(al.a_id, al.b_id))} onMouseLeave={() => setHot(null)}
                title={`${c.summary ?? c.label}\nClick: ${al ? 'both videos jump here' : 'the English video jumps here'}`}
                className="absolute right-0 pr-4 max-w-full -translate-y-1/2 text-right leading-tight whitespace-nowrap overflow-hidden text-ellipsis hover:brightness-125" style={{ top: yA(i) }}>
                <span className={`text-[14px] ${al ? 'text-slate-100' : 'text-slate-300'} ${on ? 'font-bold' : al ? 'font-semibold' : ''}`}>{c.label}</span>
                <span className="ml-2 text-[12px] font-mono text-slate-400">{fmt(c.start_s)}</span>
              </button>)
          })}
        </div>
        {/* the threads and their crossings */}
        <svg width={MID} height={H} className="overflow-visible" role="img" aria-label={`English ideas on the left thread, ${lang} ideas on the right; ideas in both are joined`}>
          <line x1={0} y1={4} x2={0} y2={H - 4} stroke="#efe8dc" strokeOpacity={0.3} strokeWidth={3} />
          <line x1={MID} y1={4} x2={MID} y2={H - 4} stroke="#efe8dc" strokeOpacity={0.3} strokeWidth={3} />
          {res.aligned.map(al => {
            const ia = iA.get(al.a_id), ib = iB.get(al.b_id); if (ia === undefined || ib === undefined) return null
            const y1 = yA(ia), y2 = yB(ib), on = hot === key(al.a_id, al.b_id)
            const d = `M0 ${y1} C ${MID / 2} ${y1}, ${MID / 2} ${y2}, ${MID} ${y2}`
            const a = byA.get(al.a_id)!, b = byB.get(al.b_id)!
            return (
              <g key={key(al.a_id, al.b_id)} className="cursor-pointer" onClick={() => onSeek(a.start_s, b.start_s)}
                onMouseEnter={() => setHot(key(al.a_id, al.b_id))} onMouseLeave={() => setHot(null)}>
                <title>{`${a.label} ⇄ ${b.label}: how similar ${al.similarity.toFixed(2)}. Click: both videos jump here`}</title>
                <path d={d} stroke="transparent" strokeWidth={14} fill="none" />
                <path d={d} stroke={colors.shared} strokeWidth={on ? 4.5 : 2.5} strokeOpacity={on ? 1 : 0.75} fill="none" />
                {/* label a quarter of the way along (t = 0.25 on the curve): English rows never share a y, so labels never collide */}
                <text x={MID * 0.297} y={y1 + (y2 - y1) * 0.156 - 6} textAnchor="middle" fontSize={on ? 13 : 12} fontWeight={on ? 700 : 500}
                  fill={on ? '#efe8dc' : '#ddd3c3'} stroke="#1d1913" strokeWidth={4} paintOrder="stroke">{al.similarity.toFixed(2)}</text>
              </g>)
          })}
          {A.map((c, i) => pairA.has(c.id)
            ? <circle key={'a' + c.id} cx={0} cy={yA(i)} r={hotA(c.id) ? 8 : 6} fill={colors.shared} stroke="#1d1913" strokeWidth={2} />
            : <circle key={'a' + c.id} cx={0} cy={yA(i)} r={5} fill="#1d1913" stroke={colors.a} strokeWidth={2} />)}
          {B.map((c, i) => pairB.has(c.id)
            ? <circle key={'b' + c.id} cx={MID} cy={yB(i)} r={hotB(c.id) ? 8 : 6} fill={colors.shared} stroke="#1d1913" strokeWidth={2} />
            : <circle key={'b' + c.id} cx={MID} cy={yB(i)} r={5} fill="#1d1913" stroke={colors.b} strokeWidth={2} />)}
        </svg>
        {/* the other language's ideas, with an English gloss */}
        <div className="relative">
          {B.map((c, i) => {
            const al = pairB.get(c.id), on = hotB(c.id)
            const gloss = c.english_label && c.english_label !== c.label ? c.english_label : ''
            return (
              <button key={c.id} data-id={'b:' + c.id} onClick={() => seekB(c)} onMouseEnter={() => al && setHot(key(al.a_id, al.b_id))} onMouseLeave={() => setHot(null)}
                title={`${c.summary ?? c.label}\nClick: ${al ? 'both videos jump here' : `the ${lang} video jumps here`}`}
                className="absolute left-0 pl-4 max-w-full -translate-y-1/2 text-left leading-tight whitespace-nowrap overflow-hidden hover:brightness-125" style={{ top: yB(i) }}>
                <span className="mr-2 text-[12px] font-mono text-slate-400">{fmt(c.start_s)}</span>
                <span className={`text-[14px] ${al ? 'text-slate-100' : 'text-slate-300'} ${on ? 'font-bold' : al ? 'font-semibold' : ''}`}>{c.label}</span>
                {gloss && <span className="block text-[12px] text-slate-400 mt-0.5 overflow-hidden text-ellipsis">{gloss}</span>}
              </button>)
          })}
        </div>
      </div>
    </div>
  )
}
