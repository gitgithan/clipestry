# Data: what Clipestry stores and where

Status (verified 2026-12-06 against the project in `GOOGLE_CLOUD_PROJECT`): **Firestore and Cloud Storage are working.** When `GOOGLE_CLOUD_PROJECT` is set the app reads and writes Firestore (`/api/health` reports `store: "gcp"`) and keeps a SQLite mirror in `data/clipestry.db`. Without it, SQLite only.

## What is stored

| Collection / table | One document is | Written when | Read when |
|---|---|---|---|
| `sessions` | A discovered video's full concept graph (`graph_json`), source (`live`/`fixture`), title. Id = video id | After every discovery | Opening a graph (`GET /api/graph/{id}`), listing talks (`GET /api/sessions`) |
| `concepts` | One extracted concept (label, summary, start/end seconds, kind, level), a flattened copy of what is in `graph_json`. Id = `session:concept` | After discovery | Querying and joins; the UI reads the graph from `sessions` |
| `concept_diffs` | A cached Concept Diff result (JSON) for two concepts in one session. Id = `session:a:b` | After a diff | Repeat diffs |
| `generated_assets` | A record pointing at an audio object in Cloud Storage (`gcs_key`, public/local `url`, `kind`) | When a narration clip is stored | Replaying narration |
| `kv` | A cache entry, mostly with a 7-day `expires_at`: `discover:<hash>` (graphs), `compare:<a>:<b>` (Lang Compare results), `pairs:v2:<video>:<langs>` (Lang Compare candidates), `diff:<session>:<a>:<b>`, `suggest:<hash>` and `rank:<hash>` (topic marks and talk picks for one description's exact words), `analogy:<session>:<concept>:<anchor>` and `analogy-about:<hash>:<session>:<concept>`. `dur:<video>` (a video's real length) has no expiry. Expiry is checked on read; no TTL policy is configured | After expensive Gemini calls | Before repeating them. This is what makes the keynote load in 0.16 s |

**Cloud Storage** (`gs://<GOOGLE_CLOUD_PROJECT>-clipestry`) holds generated audio clips (and visual cards from earlier versions) at `clipestry/<session_id>/<timestamp_ms>_<kind>`. A copy is also written to `public/generated_assets/` so the local `/generated_assets` route can serve it.

**Not stored:** video files (never downloaded), and anything about a viewer. Each browser keeps its own description and ✓/★ marks in localStorage (`clipestry-about`, `clipestry-marks`, `clipestry-why`, plus a random `clipestry-viewer` id that only separates Live voice sessions and fired alerts in memory). The `suggest:`/`rank:` cache keys are hashes of a description's text, so the text itself is not stored.

## ERD (Firestore)

Firestore has no foreign keys. The relationships below are by field value, and the arrows show which field points where.

```mermaid
erDiagram
  sessions ||--o{ concepts : "session_id"
  sessions ||--o{ concept_diffs : "session_id"
  sessions ||--o{ generated_assets : "session_id"
  generated_assets }o--|| gcs_object : "gcs_key"

  sessions {
    string id PK "video id, e.g. 0wajYQ2eZGA"
    string session_id
    string title
    string source "live or fixture"
    string graph_json "full Graph: concepts, lineage, supersedes, edges, tracks"
    int created_at
  }
  concepts {
    string id PK "session:concept"
    string session_id FK
    string label
    string summary
    int start_s
    int end_s
    string kind
    int level
  }
  concept_diffs {
    string id PK "session:a:b"
    string session_id FK
    string a
    string b
    string json "shared foundation, differences, trade-offs, graph delta"
    int created_at
  }
  generated_assets {
    string id PK "hash of gcs_key"
    string session_id FK
    string kind "audio (card records are from older builds)"
    string gcs_key
    string r2_key "older name for gcs_key, kept so old records still read"
    string url
    int created_at
  }
  kv {
    string id PK "sanitized key"
    string k "discover, compare, pairs, diff, suggest, expand, analogy, dur"
    string v "JSON string"
    timestamp expires_at "now + 7 days; none for dur"
  }
  gcs_object {
    string name PK "clipestry/session/ts_kind"
  }
```

`kv` is a standalone cache with no relationships. Document ids are sanitized (slashes are URL-encoded, ids over 500 bytes are hashed).

## Known data issues

- **Test leftovers:** deleted on 2026-12-06 (the `zz_test` session with its concept and diff, kv `diff:a:b` and `discover:abc`, and the old `pairs:<video>:<lang>` entries from before `v2`).
- **A document we did not write:** the `(default)` database also contains `app_state/tracking` (fields `isTracking`, `source`, `tracks`, `updatedAt`). Clipestry never writes `app_state`, so another tool or app is using this database. It is left alone.
- **Cache expiry:** `discover:` entries expire after 7 days. The talk itself stays in `sessions`, so opening it is still instant, but pressing Parse on that link again runs Gemini again (about a minute).
- **Fixed 2026-12-05:** `concept_diffs` were keyed by the two concept ids alone, so the same ids from different videos would have overwritten each other. They are now keyed by session as well.


## Shared records for conferences and playlists

Public facts are stored once and shared by everyone; nothing here depends on who asked. Everything personal (marks, the "about me" text, selections) stays in the visitor's browser.

| Record (kv key) | Holds | Kept |
|---|---|---|
| `video:<video id>` | Facts about a video: title, description, published date, channel. Written for every video of a loaded playlist, shared by every input. | For ever. |
| `playlist:<list id>` | A cache of a pasted playlist's ids and titles. Not a source of truth. | A week, then read again (videos stay). |
| `bad-link:<list id>` | That a playlist could not be read (private, deleted). | Honoured for 1 day. |
| `dur:<video id>`, graph by video id | Facts about the video itself: length and the parsed graph. Written only when learned (a parse, a length lookup), so the same video in several playlists or conferences is stored once. | For ever. |
| `conference-request:<hash of address>` | Normalised address, first note, first-seen time, count. | For ever. |
| `feedback:<time>-<random>` | Kind, area, 1-5 rating, text and optional link, as typed. Nothing identifies the sender. | For ever. Read with `python tools/feedback.py`. |

A scan accepts a video that has a record (it was loaded from some playlist or conference) or the one video a visitor pasted alone (`catalog: video:<id>`).

## Abuse controls

All enforced on the server, so reading this page or the code gives nobody a way round them. **No value is in the repository.** Each limit is a setting: a `LIMIT_*` line in your git-ignored `.env`, copied to the Cloud Run settings by `deploy.sh`. `.env.example` lists the names. The app refuses to start when one is missing, and `deploy.sh` stops if `.env` has none, so a limit can never silently default.

| Control | What it protects | Setting |
|---|---|---|
| Per-visitor allowance of new playlists per day (a playlist someone already added is free) | YouTube quota and storage | `LIMIT_NEW_PLAYLISTS_PER_DAY` |
| Service-wide daily budget of YouTube quota for reading new playlists | Keeps most of the project's own YouTube quota free | `LIMIT_YOUTUBE_UNITS_PER_DAY` |
| Service-wide daily budget of new video parses | Gemini cost | `LIMIT_PARSES_PER_DAY` |
| Service-wide daily budget of related-term lookups for talk search (past it, search uses only the typed words) | Gemini cost | `LIMIT_EXPANSIONS_PER_DAY` |
| Service-wide daily budget of new Lang Compare results (two video reads each; a pair already made is free) | Gemini cost | `LIMIT_COMPARES_PER_DAY` |
| Service-wide daily budget of new Find pairs searches (a search already made is free) | Gemini cost | `LIMIT_PAIR_SEARCHES_PER_DAY` |
| Service-wide daily budget of new Suggest marks calls (a stored answer is free) | Gemini cost | `LIMIT_SUGGESTIONS_PER_DAY` |
| Service-wide daily budget of analogy calls built from the typed text (past it, the plain analogy shows) | Gemini cost | `LIMIT_ANALOGIES_PER_DAY` |
| Daily ceiling on Gemini calls for each purpose (parse, compare, pairs, suggest, analogy, terms, wording, diff, translate, narrate), all visitors together | Gemini cost | `LIMIT_GEMINI_CALLS` |
| Daily allowance of Gemini calls for one visitor, all purposes together | Fairness and cost | `LIMIT_GEMINI_CALLS_PER_VISITOR_PER_DAY` |
| Strikes for pastes that are not a public web address (malformed, or an internal host); enough of them pause pasting for a day | Probing, internal-address tricks | `LIMIT_STRIKES` |
| A cap on talks read from one pasted playlist | Storage and parse fan-out | `LIMIT_PLAYLIST_TALKS` |
| Per-viewer daily parse allowance (a browser's pseudonym and its address both count, so clearing storage does not reset it) | One person using up the shared parsing capacity | `LIMIT_PARSES_PER_VIEWER_PER_DAY` |
| Per-address requests per minute, per costly route | Bursts | `LIMIT_RATES` |
| Remembering unreadable playlists for a day | Repeated pastes of the same dead link | none |
| Write-only feedback and requests; no route lists them | Nobody can read other people's notes | none |
| Billing alert and Cloud Run instance cap (set in the cloud console, not in this repo) | The worst case whatever the code does | console |

**Where the counters live.** Daily budgets, the per-visitor allowance and strikes are shared counters in Firestore (collection `limits`, one small document each, updated in a transaction), so they are exact however many instances run. If Firestore fails, they fall back to per-instance counters instead of switching off. The per-minute limits stay in each instance's memory: they stop bursts, not cost. A visitor is only a salted hash of their address, kept for at most a day. Messages to the visitor say what happened and when to try again, never the rule behind it.

## The YouTube key on the live service

`YOUTUBE_API_KEY` is a Secret Manager secret (`youtube-api-key`) shown to the service as an environment variable by `deploy.sh` (`--update-secrets`). Only the service's runtime account can read it (`roles/secretmanager.secretAccessor` on that one secret). The key itself is restricted to the YouTube Data API. To rotate it: add a new secret version, then deploy; never put it in the repo or the console's plain environment variables.

## Who caused the cost: developer or visitors

- **Developer token.**
  - `DEV_TOKEN` lives in the git-ignored `.env` and in the Secret Manager secret `dev-token` on the service.
  - Run `tools/dev_link.sh` and open the printed link once per browser. The token is kept in that browser and the address bar is cleaned.
  - Requests carrying it are tagged `actor: developer` in the usage log and in the Vertex request labels, so billing can be split too.
  - Developer parses do not use the visitors' shared parsing capacity or any visitor allowance. They are still logged and priced.
  - A wrong or missing token is just a visitor.
  - A "developer" badge shows in the header of a marked browser.
- **Viewer pseudonym.** The browser makes a random id for itself once (localStorage `clipestry-client`) and sends it as `X-Client-Id`. The server logs only a salted hash of it (`c…`), never the id, the address or the browser agent. The same browser keeps the same pseudonym across days, so analysis can follow one heavy user over weeks or count weekly and returning visitors, always by filtering on the date. Clearing the browser's storage starts a new pseudonym. Allowances also count the address hash, so that does not reset them.
- **`refused_calls` view:** one row per day, purpose, reason (`no purpose`, `daily ceiling`, `visitor allowance`) and route, with the number of refused Gemini calls and the viewers behind them. No rows means the door never said no. Read it with `SELECT * FROM clipestry_usage.refused_calls ORDER BY day DESC`. It is free at this size: a view stores nothing, and queries stay inside the 1 TiB a month of free query processing (storage has its own 10 GiB free allowance).
- **Billing alerts:** a budget named "Clipestry (this project only)" (25 USD a month, this project, alerts at 50%, 80% and 100%) was added on 10 Dec. The number is a guess to adjust once there is real spend. The billing account also has a budget named "Agentic Hackathon" (70 USD a month, all projects on the account, alerts at 30%, 60% and 100% to the account's default recipients). It covers this project but is shared with the account's other projects. A budget for this project alone was not added.
- **Cost per route:** the view `cost_by_path` gives calls, tokens and estimated dollars per day, actor, route, kind and model (Singapore days; a blank route is a background job such as a parse). Checked on 10 Dec: usage lines flow from Cloud Logging to BigQuery and are priced from the `prices` table. The first calls were on 7 Dec Singapore time.
- **Views in `clipestry_usage`:** `gemini_calls` and `daily_parsing` carry `actor` (`developer`, `visitor`, or `untagged` for records before this change); `heavy_viewers` ranks visitors by parsing per day; `weekly_visitors` counts browsers per week and how many came back.
- **Background parse jobs keep who asked.** Each parse thread runs with the request's identity, so its Gemini calls are tagged with the right feature, viewer and actor.
