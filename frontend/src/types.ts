export type Source = 'live' | 'fixture'
export type KState = 'neutral' | 'known' | 'want'
export interface Concept { id: string; label: string; summary?: string; start_s: number; end_s: number; kind?: string; level?: number; related?: string[] }
export interface Lineage { id: string; concept_id: string; kind: string; title: string; url?: string; year?: number; at_s: number }
export interface Supersede { id: string; concept_id: string; legacy_label: string; note?: string; at_s: number }
export interface TrackItem { track: 'concept' | 'lineage' | 'supersedes' | 'personal'; ref_id: string; label: string; start_s: number; end_s: number }
export interface Edge { id: string; source: string; target: string; relation: 'RELATES' | 'BUILDS_ON' | 'SUPERSEDES' }
export interface Graph {
  video: { video_id: string; title: string; channel?: string; duration_s: number; url?: string }
  session?: { session_code?: string; title?: string; level?: string; speakers?: string[]; abstract?: string } | null
  concepts: Concept[]; lineage: Lineage[]; supersedes: Supersede[]; edges: Edge[]
  timeline_tracks: TrackItem[]; source: Source; match?: { score: number; reasons: string[] }; notes?: string[]
}
export interface Analogy { concept_id: string; anchor_concept_id: string | null; anchor_label: string; text: string; source?: Source }
export type EventClass = 'REINFORCES_KNOWN' | 'UPDATES_PRIOR_BELIEF' | 'WANT_TO_LEARN_HIT' | 'LEGACY_SUPERSEDED'
export interface ProactiveEvent {
  class: EventClass; concept_id: string; headline: string; body: string; at_s: number
  headline_sig?: string; body_sig?: string   // signatures from the server, sent back to speak or translate the text
  highlight_nodes: string[]; highlight_edges: string[]
}
export interface AlertItem extends ProactiveEvent { uid: number }
export interface DiffResult {
  shared_foundation: string; differences: { aspect: string; a: string; b: string }[]; tradeoffs: string[]
  graph_delta: { add_nodes: Partial<Concept>[]; add_edges: Edge[] }; source?: Source
}

// P4 Lang Compare
export type PairRelation = 'DUB' | 'OFFICIAL_LOCAL' | 'RECAP' | 'SAME_EVENT' | string
export interface LangPair { lang: string; video_id: string; title: string; channel?: string; duration_s: number | null; relation: PairRelation; confidence: number; reasons: string[]; compared?: boolean }
export interface CmpProfile { video_id: string; lang: string; title: string; duration_s: number; concepts: Concept[]; summary_en: string }
export interface CmpDensity { slides_per_min: number; words_per_slide: number; text_heavy_pct: number; visual_style: string; evidence?: string }
export interface CmpCaseStudy { name: string; industry?: string; claim?: string; at_s: number }
export interface CompareResult {
  a: CmpProfile; b: CmpProfile
  aligned: { a_id: string; b_id: string; similarity: number }[]
  only_a: Concept[]; only_b: Concept[]
  density: { a: CmpDensity; b: CmpDensity }
  case_studies: { a: CmpCaseStudy[]; b: CmpCaseStudy[]; shared: { name: string }[] }
  framing: { aspect: string; a: string; b: string }[]
  takeaways: string[]; takeaways_sig?: string; source: Source; notes?: string[]
}

// Conference mode
export interface ConfVideoStatus { video_id: string; title: string; duration_s: number | null; status: 'queued' | 'parsing' | 'done' | 'failed' | 'skipped'; concepts: number; elapsed_s: number; error: string | null }
export interface ConfStatus { videos: ConfVideoStatus[]; done: number; total: number; running: boolean }
export interface ConfConcept { key: string; label: string; summary: string; kind: string; level: number; videos: { video_id: string; concept_id: string; start_s: number }[] }
export interface ConfPool { concepts: ConfConcept[]; videos: { video_id: string; title: string; duration_s: number | null; concepts: number; covered_s?: number | null }[] }
export interface SessionRow { video_id: string; title: string; source: string; concepts: number; preparsed: boolean }
export const normKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}_\s]/gu, ' ').replace(/\s+/g, ' ').trim()
