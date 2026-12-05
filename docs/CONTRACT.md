# Clipestry API contract (P0 → P3). Source of truth for backend + frontend agents.
All JSON. Backend on :8080 (`uvicorn backend.main:app --port 8080`), Vite dev on :5173 proxies `/api`, `/a2a`, `/generated_assets` to :8080.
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
POST /api/profile/knowledge  {session_id, items: Knowledge[]}                -> {ok, known:[ids], want:[ids]}
GET  /api/profile/knowledge?session_id=                                      -> {items: Knowledge[]}
POST /api/analogies  {session_id, concept_ids?: []}                          -> {analogies: Analogy[]}   (bridges to "known" concepts; all non-known if omitted)
GET  /api/health                                                             -> {ok, gemini: bool, cloudflare: bool, models:{...}}
POST /api/playtest/note {text, state?: any, t?: number}                      -> {ok}   (appends to data/playtest.jsonl)

## P1
POST /api/proactive/tick {session_id, t: seconds, simulate?: bool}  -> {event: null | {class: "REINFORCES_KNOWN"|"UPDATES_PRIOR_BELIEF"|"WANT_TO_LEARN_HIT"|"LEGACY_SUPERSEDED", concept_id, headline, body, at_s, highlight_nodes:[ids], highlight_edges:[ids]}}
   simulate=true => returns the next not-yet-fired trigger after t (cycles). Non-simulate fires only when t is within 3s of a trigger point, once each.
POST /api/concept/diff {session_id, a: concept_id|free text, b: concept_id|free text} -> {shared_foundation: str, differences: [{aspect,a,b}], tradeoffs: [str], graph_delta: {add_nodes:[], add_edges:[Edge]}, source}

## P2
POST /api/narrate {session_id, text, lang?}  -> {audio_url|null, text, lang}  (null => browser speechSynthesis)
POST /api/live/context {session_id, items: Knowledge[]} -> {ok}   (send_context_update)
POST /api/translate {text, lang} -> {text, lang}
POST /a2a/discovery, /a2a/graph  (A2A JSON-RPC style agent endpoints; GET /a2a/*/.well-known/agent.json cards)

## P3
POST /api/visual-card {session_id, kind: "diff"|"alert", ref} -> {url, r2_key|null, source}

## Backend additions
- /api/health also returns `store` ("sqlite"|"cloudflare"), `cloudflare_error`, `models_missing` (["key=model"] not returned by models.list()), `models_check {listed, error}`.
- /api/translate also returns `source`. Edges with relation SUPERSEDES target a `supersedes[].id` (legacy node), not a concept id.
- /api/concept/diff `graph_delta.add_nodes` contains stub Concepts (id `free:<text>`) for free-text operands.
- Live discovery sends only the first 3600s of the video to Gemini (by YouTube URL, never downloaded) at low media resolution.
- A2A: POST body `{jsonrpc,id,method,params:{message:{parts:[{data:{...}}]}}}`; /a2a/graph data takes `skill` = graph|diff|tick.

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
