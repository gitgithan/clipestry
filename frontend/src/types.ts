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
  highlight_nodes: string[]; highlight_edges: string[]
}
export interface AlertItem extends ProactiveEvent { uid: number; image?: string | null }
export interface DiffResult {
  shared_foundation: string; differences: { aspect: string; a: string; b: string }[]; tradeoffs: string[]
  graph_delta: { add_nodes: Partial<Concept>[]; add_edges: Edge[] }; source?: Source
}
