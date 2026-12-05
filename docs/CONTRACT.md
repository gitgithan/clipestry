# Clipestry API contract (P0 → P3). Source of truth for backend + frontend agents.
All JSON. Backend on :8080 (`uvicorn backend.main:app --port 8080`), Vite dev on :5173 proxies `/api`, `/generated_assets` to :8080.
Every response that depends on Gemini includes `"source": "live" | "fixture"` so the UI can show a badge. Missing keys => fixture, never a 500.

## Types
Concept   { id, label, summary, start_s, end_s, kind: "CONCEPT"|"TECHNIQUE"|"SERVICE", level: 1-3, related: [concept_id] }
Lineage   { id, concept_id, kind: "RESEARCH_PAPER"|"OSS_PROJECT"|"ENGINEERING_BLOG", title, url, year, at_s }
Supersede { id, concept_id, legacy_label, note, at_s }          // legacy/deprecated thing the talk replaces
TrackItem { track: "concept"|"lineage"|"supersedes"|"personal", ref_id, label, start_s, end_s }
Edge      { id, source, target, relation: "RELATES"|"BUILDS_ON"|"SUPERSEDES" }
Graph     { video: {video_id, title, channel, duration_s, url}, session: {session_code?, title?, level?, speakers?[], abstract?}|null,
            concepts[], lineage[], supersedes[], edges[], timeline_tracks: TrackItem[], source, match: {score, reasons[]} , notes: [str] }
Knowledge { concept_id, state: "neutral"|"known"|"want" }
Analogy   { concept_id, anchor_concept_id|null, anchor_label, text, source }

## P0 endpoints
POST /api/discover   {youtube_channel_url?, event_url?, video_id?, topic?}  -> Graph   (defaults = AWS re:Invent 2026; video_id forces a video; cached by hash in KV/SQLite)
GET  /api/graph/{session_id}                                                 -> Graph   (session_id = video_id)
POST /api/analogies  {session_id, concept_ids?: [], knowledge?: {concept_id: "known"|"want"}, about?: str}
                                                                             -> {analogies: Analogy[]}   (bridges to the viewer's "known" concepts; with none, to their own words in `about` (anchor_label "your work"))
POST /api/profile/suggest {about: str, topics: [{key, label, summary?}]}     -> {suggestions: [{key, state: "known"|"want", why}], source}
   Marks are personal and live in the browser (localStorage, by normalized topic label); requests carry them. Nothing about a viewer is stored server-side.
GET  /api/health                                                             -> {ok, gemini: bool, cloudflare: bool, models:{...}}

## P1
POST /api/proactive/tick {session_id, t: seconds, simulate?: bool, trigger?: id, knowledge?: {concept_id: state}, viewer?: browser id}  -> {event: null | {class: "REINFORCES_KNOWN"|"UPDATES_PRIOR_BELIEF"|"WANT_TO_LEARN_HIT"|"LEGACY_SUPERSEDED", concept_id, headline, body, at_s, highlight_nodes:[ids], highlight_edges:[ids]}}
   simulate=true => returns the next trigger after t (cycles) and marks it fired. trigger=<id> fires that exact trigger. Otherwise fires only when t is within 3s of a trigger point, once each per viewer.
POST /api/concept/diff {session_id, a: concept_id|free text, b: concept_id|free text} -> {shared_foundation: str, differences: [{aspect,a,b}], tradeoffs: [str], graph_delta: {add_nodes:[], add_edges:[Edge]}, source}

## P2
POST /api/narrate {session_id, text, lang?}  -> {audio_url|null, text, lang}  (null => browser speechSynthesis)
POST /api/live/context {session_id: "<viewer>.<video_id>", items: Knowledge[]} -> {ok, live}   (send_context_update to this viewer's own Live session; not stored)
POST /api/translate {text, lang} -> {text, lang}

## P3

## Backend additions
- /api/health also returns `store` ("sqlite"|"cloudflare"), `cloudflare_error`, `models_missing` (["key=model"] not returned by models.list()), `models_check {listed, error}`.
- /api/translate also returns `source`. Edges with relation SUPERSEDES target a `supersedes[].id` (legacy node), not a concept id.
- /api/concept/diff `graph_delta.add_nodes` contains stub Concepts (id `free:<text>`) for free-text operands.
- Live discovery sends only the first 3600s of the video to Gemini (by YouTube URL, never downloaded) at low media resolution.

## Conference
POST /api/conference/candidates {about?: str} -> {videos: [{video_id, title, duration_s, parsed, keynote, recommended, why[], est_parse_s}]}   (with about: Gemini picks up to 6 from titles; why[0] = "for you: …"; parses nothing)
POST /api/conference/scan {video_ids: [..≤10], max_new?: 6} -> parses exactly those talks
GET  /api/conference/status, GET /api/conference/concepts  (merged topics across scanned talks, keyed by normalized label)

## P4 — Cross-language compare ("Lang Compare"). Backend: services/langcompare.py; Frontend: LangComparePanel.tsx
Idea: find the same event/keynote in another language (zh first, ja fallback), have Gemini watch both by YouTube URL, and compare slide density, concepts, case studies and framing. No video download.
Verified candidate pairs (seed as fixture + try live search first):
  zh: EN Q4zmoZfJdEs (CEO Keynote) <-> ZH EppbuUW2aNY (404K recap, 10:28)
  ja: EN 4AiKCcx825g (Developer Keynote) <-> JA duKQWmQvZlU (Classmethod recap, 7:11)
  ja: EN Q4zmoZfJdEs <-> JA 9gaNrMCXM7A (ねころびAWS CEO recap, 5:36)
Relations are honest: "DUB" | "OFFICIAL_LOCAL" | "RECAP" | "SAME_EVENT". These are RECAPs, not dubs. YouTube search results localise titles (same videoId, translated title), so never infer a language from the title alone: use Gemini + script detection.
POST /api/pairs/find {video_id, languages?: ["zh","ja"]} -> {pairs:[{lang, video_id, title, channel, duration_s|null, relation, confidence, reasons:[str]}], source, notes:[str]}
POST /api/compare {a_video_id, b_video_id, a_lang?:"en", b_lang?, window_s?: 900} -> {
   a: Profile, b: Profile,
   aligned: [{a_id, b_id, similarity}], only_a:[Concept], only_b:[Concept],      // cross-lingual alignment with gemini-embedding-2 (fixture: label token overlap)
   density: {a: Density, b: Density},
   case_studies: {a:[CaseStudy], b:[CaseStudy], shared:[{name}]},
   framing: [{aspect, a, b}], takeaways:[str], source, notes:[str]}
 Profile   {video_id, lang, title, duration_s, concepts:[Concept], summary_en}   // summary_en always English
 Density   {slides_per_min, words_per_slide, text_heavy_pct, visual_style, evidence:str}
 CaseStudy {name, industry, claim, at_s}
 Slow path (~1 min, live Gemini): run both profiles in parallel threads, cache in KV key compare:<a>:<b>. Long videos: only the first window_s seconds via video offsets. First call may be slow, so the UI shows progress; fixture mode returns instantly with source:"fixture".
