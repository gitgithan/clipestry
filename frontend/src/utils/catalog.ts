/** Conference catalogs: types and the pure functions behind the lanes view (grouping, filtering, estimates). */
import { LOOM } from '../theme'

export interface CatalogInfo { id: string; name: string; organizer?: string | null; year?: number | null; talks: number; complete: boolean; note?: string | null; explored_at?: string | null; dedup?: Dedup | null }
export interface Dedup { records: number; talks: number; merged: number; repeated_talks: number }
export interface FacetValue { value: string; count: number }
export interface Facet { field: string; label: string; distinct_values: FacetValue[]; coverage?: number }
export interface CatalogTalk {
  id?: string; title: string; track?: string | null; level?: string | null; speakers?: string[]; abstract?: string; url?: string | null
  video_id?: string | null; duration_s?: number | null; provenance?: string; attrs?: Record<string, string[] | string>; parsed?: boolean; runs?: string[]
}
export interface Catalog {
  id: string; name: string; organizer?: string | null; year?: number | null; complete: boolean; note?: string | null; dedup?: Dedup | null
  lane_field?: string | null; facets: Facet[]; talks: CatalogTalk[]
}
/** A talk with a guaranteed id and the fields the view reads. */
export interface Talk extends CatalogTalk { id: string; speakers: string[]; abstract: string; hasVideo: boolean; isParsed: boolean }

/** Parse time model, from measured runs: a fixed start-up, then about 9 s of Gemini time per minute of video, and a talk is read in windows of 40 minutes at most (long ones in parallel). */
export const PARSE_BASE_S = 25
export const PARSE_S_PER_VIDEO_MIN = 9
export const PARSE_WINDOW_S = 2400
export const PARSE_WORKERS = 3
export const UNKNOWN_LENGTH_S = 1500
export const MAX_NEW = 10
export const RANK_CAP = 300
export const LANE_PAGE = 25
export const MORE_STEP = 100
export const FACET_MIN = 2
export const FACET_MAX = 40

/** Lane colours, cycled in order. Always shown next to the lane title, never alone. */
export const LANE_COLOURS = [LOOM.accent, LOOM.violet, LOOM.known, LOOM.want, LOOM.warn, LOOM.muted] as const
export const laneColour = (i: number) => LANE_COLOURS[i % LANE_COLOURS.length]

export function normTalks(talks: CatalogTalk[]): Talk[] {
  return talks.map((t, i) => ({
    ...t, id: t.id || t.video_id || `t${i}`, speakers: t.speakers ?? [], abstract: t.abstract ?? '',
    hasVideo: !!t.video_id, isParsed: !!t.parsed,
  }))
}

/** The values a talk has for a facet field (attrs are keyed by the conference's label, facets by its lower-case form). */
export function valuesOf(t: CatalogTalk, field: string): string[] {
  const f = field.toLowerCase()
  const attrs = t.attrs ?? {}
  for (const k of Object.keys(attrs)) if (k.toLowerCase() === f) { const v = attrs[k]; return (Array.isArray(v) ? v : [v]).filter(Boolean).map(String) }
  if (f === 'level' && t.level) return [t.level]
  if (f === 'track' && t.track) return t.track.split(',').map(s => s.trim()).filter(Boolean)
  return []
}

export const usableFacets = (c: Catalog | null) =>
  (c?.facets ?? []).filter(f => f.distinct_values.length >= FACET_MIN && f.distinct_values.length <= FACET_MAX)

export interface Filters {
  search: string
  facets: Record<string, string[]>   // field -> chosen values (any of them)
  parsed: 'any' | 'parsed' | 'new'
  hasVideo: boolean
  star: boolean
}
export const NO_FILTERS: Filters = { search: '', facets: {}, parsed: 'any', hasVideo: true, star: false }   // starts with Has video on: talks without a video cannot be opened or parsed
export const activeCount = (f: Filters) =>
  (f.search.trim() ? 1 : 0) + Object.values(f.facets).reduce((a, v) => a + v.length, 0) + (f.parsed !== 'any' ? 1 : 0) + (f.hasVideo ? 1 : 0) + (f.star ? 1 : 0)

/** Everything except the star toggle, which depends on the ranking of this very list. */
export function filterTalks(talks: Talk[], f: Filters): Talk[] {
  const words = f.search.toLowerCase().split(/\s+/).filter(Boolean)
  const chosen = Object.entries(f.facets).filter(([, v]) => v.length)
  return talks.filter(t => {
    if (f.parsed === 'parsed' && !t.isParsed) return false
    if (f.parsed === 'new' && t.isParsed) return false
    if (f.hasVideo && !t.hasVideo) return false
    for (const [field, vals] of chosen) { const have = valuesOf(t, field); if (!vals.some(v => have.includes(v))) return false }
    if (words.length) {
      const hay = `${t.title} ${t.speakers.join(' ')} ${t.abstract}`.toLowerCase()
      if (!words.every(w => hay.includes(w))) return false
    }
    return true
  })
}

export interface Lane { key: string; title: string; talks: Talk[]; colour: string }
export const NO_LANE = 'Other'

/** One lane per value of the field, in order of size; a talk sits in the lane of its first value. field=null: a single lane. */
export function groupLanes(talks: Talk[], field: string | null, label = 'All talks'): Lane[] {
  if (!field) return [{ key: '', title: label, talks, colour: laneColour(0) }]
  const m = new Map<string, Talk[]>()
  for (const t of talks) { const k = valuesOf(t, field)[0] ?? NO_LANE; const a = m.get(k); if (a) a.push(t); else m.set(k, [t]) }
  const lanes = [...m.entries()].sort((a, b) => (a[0] === NO_LANE ? 1 : 0) - (b[0] === NO_LANE ? 1 : 0) || b[1].length - a[1].length || a[0].localeCompare(b[0]))
  return lanes.map(([k, ts], i) => ({ key: k, title: k, talks: ts, colour: laneColour(i) }))
}

/** Expected seconds to parse one talk of this length (an unknown length is taken as 25 minutes). */
export function parseSeconds(durationS?: number | null): number {
  return PARSE_BASE_S + PARSE_S_PER_VIDEO_MIN * Math.min(durationS || UNKNOWN_LENGTH_S, PARSE_WINDOW_S) / 60
}

/** Expected seconds to parse these talks: the server runs a few at once, so the longest queue of talks decides, not the sum. */
export function estimateSeconds(newTalks: { duration_s?: number | null }[]): number {
  const lanes = new Array(Math.min(PARSE_WORKERS, Math.max(1, newTalks.length))).fill(0)
  for (const s of newTalks.map(t => parseSeconds(t.duration_s)).sort((a, b) => b - a)) lanes[lanes.indexOf(Math.min(...lanes))] += s
  return Math.round(Math.max(...lanes))
}
export const minutes = (s: number) => Math.max(1, Math.round(s / 60))

/** "partial: 2046 of 2971" from the catalog note, or plain "partial". */
export function partialText(c: Pick<CatalogInfo, 'complete' | 'note' | 'talks'>): string {
  if (c.complete) return ''
  const m = (c.note ?? '').match(/(\d[\d,]*)\s+of\s+(\d[\d,]*)/)
  return m ? `partial: ${m[1]} of ${m[2]}` : 'partial'
}

/** The talks between two positions of the visual order (inclusive, either direction). */
export function rangeIds(order: string[], a: string, b: string): string[] {
  const i = order.indexOf(a), j = order.indexOf(b)
  if (i < 0 || j < 0) return [b]
  return order.slice(Math.min(i, j), Math.max(i, j) + 1)
}

/** Catalog for a pasted single video: one talk, already selectable. */
export function videoCatalog(videoId: string): Catalog {
  return { id: `video:${videoId}`, name: 'Your video', complete: true, facets: [], lane_field: null,
    talks: [{ id: videoId, title: `YouTube video ${videoId}`, video_id: videoId, url: `https://www.youtube.com/watch?v=${videoId}`, speakers: [], abstract: '' }] }
}
