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
GET  /api/health    -> {ok, gemini: bool, models: {...}, store: "sqlite"|"gcp", store_error,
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
POST /api/narrate      {session_id, text, sig, lang?}                    -> {audio_url|null, text, lang}   (null: the browser speaks it; 422 text_not_ours without a valid sig)
POST /api/translate    {text, sig, lang}                                 -> {text, lang, source, sig}      (422 text_not_ours without a valid sig; lang is a code such as es or zh-CN)

**Signed text.** Narrate and Translate work only on text the server wrote, so they are not an open text or speech service. The server signs the text it sends out (`services/signing.py`): `headline_sig` and `body_sig` on each alert from `/api/proactive/tick`, `sig` on a translation, and `takeaways_sig` on `/api/compare` (a signature of the takeaways joined with one space). The page sends the signature back with the text. Text without one stays as it is and is read by the browser's own voice.
```

## Conference

```text
POST /api/conference/candidates {about?: str}
     -> {videos: [{video_id, title, duration_s, covered_s, parsed, keynote, recommended, why[], est_parse_s}]}
POST /api/conference/scan {video_ids: [... up to 10], max_new?: 6}       -> parses exactly those talks
GET  /api/conference/status
GET  /api/conference/concepts                                            -> merged topics across scanned talks, keyed by normalized label
```

`scan` accepts a video id from the AWS channel feed, or one that belongs to the catalog named in `catalog` (a shipped id, `playlist:<id>` or `video:<id>`); any other id is ignored. Body: `{video_ids (<=10), max_new? (0-10), catalog?}`.

**Every error body** is `{detail: {code, message}}`: `message` is plain words for the visitor (what was refused, why, what to do, and whether anything was used), `code` names the kind (`invalid_request` names the field; `server_error` never leaks internals; `unknown_talk`, `unknown_conference`, `not_a_web_address`, `too_many_marks`). The UI builds its text with `explain()` (`frontend/src/utils/limits.ts`), so no screen shows a bare status code.

**Limit responses** are 429 with `{detail: {code, message, retry_after_s}}`. `message` is plain words for the visitor, and `code` names the limit:

- `rate`: too many requests in a minute.
- `new_playlists_per_day`: the visitor's daily allowance of new playlists is used.
- `loading_budget`: the service's daily YouTube budget is used.
- `loading_budget_too_small`: the playlist cannot fit today's remaining YouTube budget, so it is refused before anything is read.
- `playlist_too_large`: the playlist is over the per-playlist ceiling.
- `pasting_paused`: too many bad addresses; pasting is paused for a day.
- `parse_budget`: the shared daily parsing capacity is used up.
- `your_parse_allowance`: this viewer's own daily parsing allowance is used up.

A scan is checked before anything is queued, so a refusal never leaves half-started jobs.

**Identity headers** (sent by the app on every call): `X-Client-Id` (a random id the browser made for itself; only a salted hash is logged) and `X-Dev-Token` (only on the developer's browser). See `docs/DESIGN-DECISIONS.md`.

## Conference catalogs

```text
GET  /api/catalog, /api/catalog/match?url=, /api/catalog/{id}           -> shipped editions (parsed flags come from one cached session listing); the listing carries `dedup: {records, talks, merged, repeated_talks}` and a talk that runs more than once carries `runs: [session ids]`
POST /api/catalog/resolve {url}
     -> {kind: "catalog", id} | {kind: "playlist", id: "playlist:<list_id>", catalog} | {kind: "video", video_id} | {kind: "unknown"}
GET  /api/budget -> {parse: {available: bool, resets_in_s}}               // whether today's shared parsing capacity is left
POST /api/hello  -> {ok}                                                 // one per page load: logs a visit under the browser's pseudonym
POST /api/catalog/request {url, note?: <=300}                           -> {ok: true, count}
POST /api/catalog/rank {about, talks: [{id, title, abstract?}] (<=300)}            -> {picks: {talk_id: reason}} (at most 6; works without Gemini, with fewer matches)
```

- **resolve:**
  - An address that is not a public web address is 422 and counts as a strike. Enough strikes pause resolve and request for a day (429 with `Retry-After`).
  - A new playlist counts against the visitor's daily allowance and the service's daily YouTube budget (429 with a plain-words `detail`). A stored one is free. See the abuse controls in `docs/DATA.md`.
  - Only YouTube playlists are read. With `YOUTUBE_API_KEY` set, every video comes through the YouTube Data API. Without it, only the public page's first ~100 are read, with `complete: false` and a plain-words `note`.
  - Other pages are never crawled, so they stay `unknown`.
  - Every video is saved as its own record (`video:<id>`: title, description, published), kept for ever.
  - The playlist is only a cache of its ids and titles (`playlist:<list_id>`), kept a week and then read again.
  - A playlist larger than the per-playlist ceiling is refused up front with its size, never cut short.
  - An unreadable playlist is remembered for a day (`bad-link:`).
- **request:** stores only the normalised address, the note, first-seen time and a count in kv `conference-request:<sha1 of address>` (no expiry; nothing about the viewer) and logs a usage line `{event: "conference_request", url}`. There is no endpoint that lists requests; the developer reads them from the store.
- **feedback:** `POST /api/feedback {kind: conference|feature|improvement|problem|other, text: 5-600 chars, area?, rating?: 1-5, url?}` -> `{ok}`; rate limited per address. Write-only: no route lists it. A `conference` entry with a link also counts as a request.
- **rank:** plain word matching (`services/lexrank.py`, BM25) on the title, the first 400 characters of the description and the topics of parsed talks. The typed words are expanded once per text into related terms by one small Gemini call (`profile.expand_interests`, kept as `expand1:<hash>`; "kafka" brings "event streaming"); a multi-word term needs every word, and a related term counts 0.6 of a typed word. If Gemini is off or fails, only the typed words are used. The reason is the words that matched, such as "event streaming (from kafka)".
- **Rate limits:** resolve, request, rank and feedback are limited per address (429 with `Retry-After`). A limit is a count per minute, or per several minutes when the setting reads `count/minutes` (`rank=50/5`). The page pauses only the description box when a text route is limited.

- **Candidates** parse nothing. With `about`, Gemini picks up to 6 from the titles and `why[0]` starts with `for you: `. Without it, keynotes and already-parsed talks are recommended.
- **`duration_s`** is the real video length (looked up once and cached without expiry, kv `dur:<video_id>`); **`covered_s`** is how far the parsed ideas reach when that is shorter.

## Lang Compare

Find the same event in another language (zh first, ja fallback), have Gemini watch both by YouTube URL, and compare ideas, slide density, case studies and framing. No video is downloaded.

```text
POST /api/pairs/find {video_id, languages?: ["zh","ja"]}
     -> {pairs: [{lang, video_id, title, channel, duration_s|null, relation, confidence, reasons: [str], seed?: true}], source, notes: [str]}
GET  /api/pairs/known?video_id=&lang=  -> {pairs: [... as above, + compared: bool]}   // saved results only; never calls Gemini or YouTube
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
