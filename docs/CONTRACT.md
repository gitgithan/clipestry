# Clipestry API contract

The source of truth for the backend and the frontend.

- All JSON. The backend runs on :8080 (`uvicorn backend.main:app --port 8080`); Vite dev on :5173 proxies `/api` and `/generated_assets` to :8080.
- Every response that depends on Gemini includes `"source": "live" | "fixture"`, so the UI can say when it shows saved results. Missing keys or a failed call give a fixture, never a 500.
- Nothing about a viewer is stored on the server. Marks live in the browser (localStorage, keyed by normalized topic label) and travel with each request.

## Types

```text
Concept   { id, label, summary, start_s, end_s, kind: "CONCEPT"|"TECHNIQUE"|"SERVICE", level: 1-3, related: [concept_id] }
Lineage   { id, concept_id, kind: "RESEARCH_PAPER"|"OSS_PROJECT"|"ENGINEERING_BLOG", title, url, year, at_s }
Supersede { id, concept_id, legacy_label, note, at_s }          // the legacy thing the talk replaces
TrackItem { track: "concept"|"lineage"|"supersedes"|"personal", ref_id, label, start_s, end_s }
Edge      { id, source, target, relation: "RELATES"|"BUILDS_ON"|"SUPERSEDES" }
Graph     { video: {video_id, title, channel, duration_s, url},
            session: {session_code?, title?, level?, speakers?[], abstract?} | null,
            concepts[], lineage[], supersedes[], edges[], timeline_tracks: TrackItem[],
            source, match: {score, reasons[]}, notes: [str] }
Knowledge { concept_id, state: "neutral"|"known"|"want" }
Analogy   { concept_id, anchor_concept_id|null, anchor_label, text, source }
```

Edges with relation `SUPERSEDES` target a `supersedes[].id` (the legacy item), not a concept id.

## Talks and graphs

```text
POST /api/discover  {youtube_channel_url?, event_url?, video_id?, topic?}  -> Graph
GET  /api/sessions                                                         -> {sessions: [{video_id, title, source, concepts, preparsed}]}
GET  /api/graph/{session_id}                                               -> Graph        (session_id = video_id)
POST /api/analogies {session_id, concept_ids?: [], knowledge?: {concept_id: "known"|"want"}, about?: str}
                                                                           -> {analogies: Analogy[]}
POST /api/concept/diff {session_id, a: concept_id|free text, b: concept_id|free text}
     -> {shared_foundation: str, differences: [{aspect, a, b}], tradeoffs: [str], graph_delta: {add_nodes: [], add_edges: [Edge]}, source}
POST /api/profile/suggest {about: str, topics: [{key, label, summary?}]}   -> {suggestions: [{key, state: "known"|"want", why}], source}
GET  /api/health    -> {ok, gemini: bool, cloudflare: bool, models: {...}, store: "sqlite"|"gcp"|"cloudflare", cloudflare_error,
                        models_missing: ["key=model"], models_check: {listed, error}}
```

- **Discover:** defaults to AWS re:Invent 2026; `video_id` forces a video; cached in kv by request hash. The video is read by YouTube URL, never downloaded, at low media resolution. Talks over an hour are cut into up to 3 windows of 2400 s, read in parallel and merged; a failed window adds a "coverage gap" note and the partial graph is not cached.
- **Sessions:** the shipped pre-parsed files plus every talk in the store (Firestore when configured, else local SQLite), newest first; empty talks and `zz_` test ids are left out. Cached for 60 s and cleared when a graph is saved.
- **Analogies:** bridge to the viewer's known concepts; with none, to their own words in `about` (`anchor_label` "your work").
- **Diff:** `graph_delta.add_nodes` holds stub concepts (id `free:<text>`) for free-text operands.

## Copilot

```text
POST /api/proactive/tick {session_id, t: seconds, simulate?: bool, trigger?: id, knowledge?: {concept_id: state}, viewer?: browser id}
     -> {event: null | {class: "REINFORCES_KNOWN"|"UPDATES_PRIOR_BELIEF"|"WANT_TO_LEARN_HIT"|"LEGACY_SUPERSEDED",
                        concept_id, headline, body, at_s, highlight_nodes: [ids], highlight_edges: [ids]}}
```

- `simulate=true` returns the next trigger after `t` (cycling) and marks it fired.
- `trigger=<id>` fires that exact trigger: `rk:<concept>` (known), `wl:<concept>` (want), `ub:<lineage id>`, `ls:<supersede id>`.
- Otherwise a trigger fires only when `t` is within 3 s of it, once per viewer.
- The UI speaks the `headline` only; the body stays on screen.

## Voice and translation

```text
POST /api/narrate      {session_id, text, lang?}                         -> {audio_url|null, text, lang}   (null: the browser speaks it)
POST /api/live/context {session_id: "<viewer>.<video_id>", items: Knowledge[]} -> {ok, live}           (context update to this viewer's own Live session; not stored)
POST /api/translate    {text, lang}                                      -> {text, lang, source}
WS   /ws/live?session_id=<viewer>.<video_id>                             Gemini Live voice; same-origin only, a few sessions per IP
```

## Conference

```text
POST /api/conference/candidates {about?: str}
     -> {videos: [{video_id, title, duration_s, covered_s, parsed, keynote, recommended, why[], est_parse_s}]}
POST /api/conference/scan {video_ids: [... up to 10], max_new?: 6}       -> parses exactly those talks
GET  /api/conference/status
GET  /api/conference/concepts                                            -> merged topics across scanned talks, keyed by normalized label
```

- **Candidates** parse nothing. With `about`, Gemini picks up to 6 from the titles and `why[0]` starts with `for you: `. Without it, keynotes and already-parsed talks are recommended.
- **`duration_s`** is the real video length (looked up once and cached without expiry, kv `dur:<video_id>`); **`covered_s`** is how far the parsed ideas reach when that is shorter.

## Lang Compare

Find the same event in another language (zh first, ja fallback), have Gemini watch both by YouTube URL, and compare ideas, slide density, case studies and framing. No video is downloaded.

```text
POST /api/pairs/find {video_id, languages?: ["zh","ja"]}
     -> {pairs: [{lang, video_id, title, channel, duration_s|null, relation, confidence, reasons: [str], seed?: true}], source, notes: [str]}
POST /api/compare {a_video_id, b_video_id, a_lang?: "en", b_lang?, window_s?: 900}
     -> {a: Profile, b: Profile,
         aligned: [{a_id, b_id, similarity}], only_a: [Concept], only_b: [Concept],
         density: {a: Density, b: Density},
         case_studies: {a: [CaseStudy], b: [CaseStudy], shared: [{name}]},
         framing: [{aspect, a, b}], takeaways: [str], source, notes: [str]}

Profile   {video_id, lang, title, duration_s, concepts: [Concept], summary_en}   // summary_en is always English
Density   {slides_per_min, words_per_slide, text_heavy_pct, visual_style, evidence: str}
CaseStudy {name, industry, claim, at_s}
```

- **Relations are honest:** `DUB` | `OFFICIAL_LOCAL` | `RECAP` | `SAME_EVENT`. YouTube localises titles (same video id, translated title), so the language is never inferred from a title: Gemini and script detection decide.
- **Hand-checked pairs** (`seed: true`) are recaps, not dubs:
  - zh: EN `Q4zmoZfJdEs` (CEO keynote) and ZH `EppbuUW2aNY` (404K recap, 10:28)
  - ja: EN `4AiKCcx825g` (Developer keynote) and JA `duKQWmQvZlU` (Classmethod recap, 7:11)
  - ja: EN `Q4zmoZfJdEs` and JA `9gaNrMCXM7A` (CEO keynote recap, 5:36)
- **Length:** a candidate much shorter or longer than the English talk is labelled a recap, with the reason "N× shorter than the English talk"; this sets the label only and never lowers the confidence.
- **Caching:** pair results in kv `pairs:v2:<video_id>:<langs>`; compares in `compare:<a>:<b>`. Aligned ideas come from `gemini-embedding-2` (fixture: label token overlap).
- **Speed:** a live compare takes about a minute (both profiles in parallel; long videos use only the first `window_s` seconds), so the UI shows progress. Fixture mode returns at once.
