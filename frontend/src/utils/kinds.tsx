import type { ReactNode } from 'react'
/** Concept-type icons: a fixed set chosen from the kind Gemini already extracts (no per-video assets). */
const PATHS: Record<string, ReactNode> = {
  TECHNIQUE: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5M5.3 5.3l2.5 2.5M16.2 16.2l2.5 2.5M5.3 18.7l2.5-2.5M16.2 7.8l2.5-2.5" /></>,
  SERVICE: <><path d="M12 2.5l8.5 4.7v9.6L12 21.5l-8.5-4.7V7.2z" /><path d="M3.5 7.2L12 12l8.5-4.8M12 12v9.5" /></>,
  CONCEPT: <><path d="M9 18h6M10 21.5h4" /><path d="M12 2.5a6.5 6.5 0 0 0-3.8 11.8V16h7.6v-1.7A6.5 6.5 0 0 0 12 2.5z" /></>,
}
export const KIND_NAME: Record<string, string> = { TECHNIQUE: 'Technique', SERVICE: 'Service', CONCEPT: 'Concept' }
export const kindOf = (k?: string) => (k && PATHS[k] ? k : 'CONCEPT')

export function KindIcon({ kind, size = 14, color = 'currentColor', stroke = 2 }: { kind?: string; size?: number; color?: string; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      {PATHS[kindOf(kind)]}
    </svg>)
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
