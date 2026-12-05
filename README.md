# Clipestry

**Turn any conference talk into a concept graph that knows what *you* already know, and talks back while you watch.**

Clipestry takes a YouTube channel plus an event homepage (default: AWS re:Invent 2026), finds the matching session video, and uses Gemini to extract the talk's concepts, their research and open-source lineage, and the legacy tools they replace. You tell it what you already know and what you want to learn. It then explains new ideas through analogies to things you know, flags the moments in the video that matter to you, and shows how two concepts differ.

> Status: hackathon build, developed in four stop-anytime slices (P0 to P3). Screenshots live in `docs/screenshots/`. Dev lessons are in `docs/LESSONS.md`.

## 📸 Screenshots

**Single video (step 2): the keynote plays while Clipestry maps it.** The concept graph (22 concepts, with `SUPERSEDES` badges), a timeline whose lanes are the four trigger types (✓ familiar ground, ★ you wanted this, 📚 where it came from, ⚠ legacy superseded; click any dot to jump there and hear that alert), an analogy card built from topics you marked as known, the lineage sources, and the proactive copilot's spoken alerts, all on one screen. Gemini 4 Neon read the video, and Gemini 4 Hydrogen wrote the analogy and alert wording.

![Single video view: keynote playing, concept graph, analogy card, timeline, lineage sources and copilot alerts](docs/screenshots/single-video.png)

**Concepts and where they came from, side by side.** Left: the concept graph, with the red badges marking what each announcement replaces. Right: every lineage source (papers, blogs, open source, each with a link) and all 11 "what this talk replaces" items with jump links. Lineage comes from Gemini 4 Neon with Google Search grounding; the links and supersedes are model output and are not independently verified.

![Concept graph beside the lineage sources and the supersedes list](docs/screenshots/concepts-lineage.png)

**Conference tab (step 1): choose which talks to scan, mark topics once, get the talks ranked for you.** Nothing is parsed until you press Scan. The checklist shows each talk's length, whether it is already parsed (free) or new, and a recommendation, with quick-select presets, a title filter and a cost estimate. Topics from all scanned talks are merged into one picker, and your ✓ know / ★ want marks carry over when you open a talk in Single video.

![Conference view: choose talks, scan progress, merged topic picker and talks ranked for you](docs/screenshots/conference.png)

**Lang Compare: an English keynote next to a Chinese recap of the same event, with the full comparison.** Both talks, a summary of each, slide density, the concept-coverage graph (shared vs unique to each language) and case studies. Gemini 4 Neon read both videos and `gemini-embedding-2` aligned the concepts across languages. The pair is a same-event recap, not a dub, and the screen labels it `RECAP`.

![Lang Compare view: both talks, summaries, slide density, concept coverage and case studies](docs/screenshots/lang-compare.png)

## 😩 Pain points

| Pain | What Clipestry does |
|---|---|
| Hour-long keynotes where you only need 5 relevant minutes | A 4-track timeline plus alerts that fire when a concept you care about appears |
| Talks assume prior knowledge you may not have | Analogies are built from concepts you marked as "Already Know" |
| New announcements hide what they replace | Explicit `SUPERSEDES` edges and legacy badges |
| Hard to see where an idea came from | Lineage track: the papers, OSS projects and engineering blogs that came before the talk |
| "How is X different from Y?" needs a second search | Concept Diff Engine between any two concepts |
| Watching passively, eyes on screen | Spoken commentary and distinct audio chimes per event type; works in a quiet room (UI clicks, no mic) |

## ✨ Features and the Google AI that makes each one possible

| Feature | What the user gets | Google AI / service behind it |
|---|---|---|
| 🎬 **Video to concept graph** | Paste or pick a talk. Clipestry watches it and builds an interactive 2D graph of its concepts, with a 4-track timeline synced to the video. No video is downloaded. | **Gemini 4 Neon** reads the YouTube URL directly (multimodal video understanding). Long talks are split into time windows and read in parallel, then merged, so an 81-minute keynote is fully covered. |
| 📚 **Lineage: where the ideas came from** | Research papers, open-source projects and engineering blogs that preceded each concept, with links. | **Gemini 4 Neon with Google Search grounding**, which keeps only sources it found through search. |
| 🔄 **"Supersedes": what the talk replaces** | Legacy patterns and tools the talk retires, shown as badges and caution alerts. | **Gemini 4 Neon** infers these from the video. They are model judgements, not independently verified. |
| 🎯 **Personal knowledge picker** | Mark each concept Already Know, Want to Learn, or neutral. | Stored in **Firestore** (or SQLite locally). |
| 💡 **Personal analogies** | Click any concept and get a short analogy built from something you already know. | **Gemini 4 Hydrogen** writes it from your chips. **gemini-embedding-2** picks the closest known concept to anchor on. |
| 🔔 **Proactive alerts with 4 chimes** | While you watch, it flags moments that reinforce what you know, update an assumption, hit something you wanted to learn, or retire a legacy tool. Each has its own sound and a graph highlight. | Moment detection is rules over the graph. The wording is personalised by **Gemini 4 Hydrogen**. |
| 🗣️ **Spoken companion** | The alert is spoken aloud, and changing your chips mid-session changes later commentary without reconnecting. | **Gemini 4 Live** streams audio over a WebSocket (`send_context_update` carries your changes). Falls back to Gemini TTS, then browser speech. |
| 🌏 **Translate briefing** | Hear the briefing in another language. | **Gemini 4 Live Translate** when available, otherwise Gemini 4 Hydrogen text translation. |
| ⚖️ **Concept Diff** | Pick two concepts and get shared foundation, key differences, trade-offs and a graph delta. | **Gemini 4 Neon**, structured JSON output. |
| 🌐 **Cross-language compare** | Put an English talk next to a Chinese or Japanese recap and compare slide density, concepts, case studies and framing. | **Gemini 4 Neon** watches both videos. **gemini-embedding-2** aligns concepts across languages. |
| 🖼️ **Visual cards** | A generated explainer image for a diff or alert. | **Gemini Omni 1.2 Flash** through the Interactions API (about 45-60 s per card), with an image model and then a local drawing as fallbacks. |
| 📦 **Pre-parsed library** | A dropdown of already-parsed videos that load instantly, and a box to parse any other YouTube video (about 1-2 minutes). | Cached results in **Firestore**, plus shipped fixtures. |
| ☁️ **Hosting** | One container serving the app. | **Cloud Run**, **Vertex AI** (Gemini 3.x text, embeddings, speech), **Firestore**, **Cloud Storage**, **Secret Manager** |

Every Gemini call has a fallback chain (`MODEL_FALLBACKS`) and falls back to a badged fixture instead of failing, so a rate limit never breaks the UI. The header badge shows `source: live` or `fixture`.

## 🧠 How Clipestry uses Gemini

Gemini is the whole intelligence layer: there is no other model and no agent framework. Seven model families are used, each picked for a job. Model IDs are env vars (see `.env.example`), so a model can be swapped without code changes.

| Model | Job in Clipestry | How it is called |
|---|---|---|
| **`gemini-4-neon`** (reasoning, multimodal) | The heavy lifting: reads the YouTube video and extracts concepts, timestamps and relations; finds lineage (papers, blogs, open source) and the "supersedes" list; Concept Diff; cross-language framing and case studies in Lang Compare | `generate_content` with the video passed by URL (no download). Long talks are cut into up to 3 time windows (`video_metadata` start/end) read in parallel and merged. Structured JSON output, `thinking_level="low"`, and `media_resolution` low to keep long videos affordable. Lineage turns on the **Google Search** tool and keeps only sources the search returned |
| **`gemini-4-hydrogen`** (fast) | Latency-sensitive text: personalised analogies, the wording of proactive alerts, text translation | `generate_content` with short prompts. Alert wording gets about 6 s before a template is used instead |
| **`gemini-4-carbon`** | First fallback when Neon or Hydrogen is rate limited or overloaded | Next entry in the `MODEL_FALLBACKS` chain |
| **`gemini-4-live`** | The spoken proactive copilot: alerts are spoken in a natural voice, and the viewer's Know/Want picks are injected mid-session so later commentary adapts. Also the single narrator of the demo video | Live API over a WebSocket (AI Studio key route, `v1beta`), audio out plus transcription, first audio in about 1 s. `send_client_content` carries the text to say and the context updates |
| **`gemini-4-live-translate`** | Spoken translation of the briefing | Live API. Falls back to Hydrogen text translation if the live session does not answer |
| **`gemini-embedding-2`** | Aligns concepts across languages in Lang Compare (shared vs unique to each side); picks the closest known concept as the anchor for an analogy | `embed_content`, 3072 dimensions, cosine similarity |
| **`gemini-omni-1.2-flash`** | Visual cards for a diff or an alert | Interactions API; returns a short video, and the last frame is extracted with ffmpeg. About 45-60 s per card, so it is rate limited and budgeted, with image models and then a local drawing as fallbacks |
| **`gemini-3.8-flash`** / **`gemini-3.8-flash-tts`** | Last-resort text fallback, and speech clips for the HTTP narration path | Vertex AI route |

**Why this split:** Neon is slow and accurate, so it runs once per video and its result is cached for everyone. Hydrogen is fast, so it runs on every click and every alert. Live runs only while someone is listening. Embeddings are cheap and make cross-language matching a vector comparison, not another prompt. Omni is the most expensive call, so cards are on demand and capped per day.

**Resilience:** every text call walks `MODEL_FALLBACKS`, and any failure ends in a badged fixture, so a rate limit never breaks the UI. The header badge shows `source: live` or `fixture`.

## 🏗️ Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React + Vite UI<br/>graph, timeline, chips, copilot"]
    YT["YouTube IFrame player"]
    WA["Web Audio chimes and speechSynthesis"]
  end

  subgraph CloudRun["Google Cloud Run (port 8080)"]
    API["FastAPI<br/>/api"]
    STATIC["Serves built frontend"]
    AG["Service modules (plain Python)<br/>discovery, graph/diff/tick, compare"]
    STORE["Store adapter"]
  end

  subgraph Google["Google AI"]
    G1["gemini-4-neon<br/>video extraction + grounded lineage"]
    G2["gemini-4-hydrogen<br/>analogies, alert wording, translate"]
    G3["gemini-4-live / live-translate<br/>voice + translation"]
    G4["gemini-embedding-2"]
    G5["gemini-omni-1.2-flash<br/>visual cards"]
  end

  subgraph Web["Public web"]
    EV["Event page and catalog"]
    YRSS["YouTube RSS / oEmbed"]
  end

  subgraph Persistence
    GCP["Firestore + Cloud Storage<br/>(Google, via ADC)"]
    LOCAL["SQLite + local files<br/>(fallback, ephemeral on Cloud Run)"]
  end

  UI -->|HTTPS JSON| API
  STATIC --> UI
  YT --- UI
  WA --- UI
  API --> AG
  AG --> G1
  AG --> G2
  AG --> G3
  AG --> G4
  AG --> G5
  AG --> EV
  AG --> YRSS
  API --> STORE
  STORE -->|STORE_BACKEND=gcp| GCP
  STORE -->|otherwise or on init failure| LOCAL
```

### ☁️ Where Cloud Run fits

One container (`Dockerfile`, port `8080`) builds the Vite frontend and serves it from FastAPI, so the whole app is a single Cloud Run service and the browser sees one origin. Cloud Run is stateless compute only: it runs the API and calls Gemini. Deploy with `./deploy.sh`, which runs `gcloud run deploy clipestry --source .`. Secrets such as `GEMINI_API_KEY` should come from Secret Manager, not the image.

### 💾 How data persistence works

All reads and writes go through one store adapter. **This deployment uses Firestore and Cloud Storage; the Cloudflare backend is implemented but has never been run against a real account.** Backend order: Cloudflare (all `CLOUDFLARE_*` set), then Google (`STORE_BACKEND=gcp` or `GOOGLE_CLOUD_PROJECT` set, and Application Default Credentials work), then local SQLite. Any init failure falls through to the next backend and the reason shows up in `/api/health` (`store`, `cloudflare_error`). The app never crashes on a bad backend.

| Data | Cloudflare | Google | Fallback |
|---|---|---|---|
| Sessions, concepts, user knowledge, diffs, asset records | D1 tables | Firestore collections `sessions`, `concepts`, `user_knowledge`, `concept_diffs`, `generated_assets` | SQLite at `data/clipestry.db` |
| Cached discovery, diffs, compares | Workers KV: `discover:<hash>`, `diff:<c1>:<c2>`, `compare:<a>:<b>` | Firestore `kv` collection with an `expires_at` field (7 days) | Same SQLite file |
| Generated images and audio | R2: `clipestry/<session_id>/<timestamp_ms>_<kind>` | GCS bucket `<project>-clipestry`, same key layout; signed URL if the credential can sign, else the local copy under `/generated_assets` | `public/generated_assets/` |

Cloudflare is reached over REST. Google uses `google-cloud-firestore` and `google-cloud-storage` with ADC (`gcloud auth application-default login` locally, the runtime service account on Cloud Run, which needs `roles/datastore.user` and object access on the bucket). Set `GCS_BUCKET` to override the bucket name.

**Caveat:** Cloud Run's local disk is ephemeral. Without Cloudflare keys or `STORE_BACKEND=gcp` the SQLite fallback loses data when the instance restarts. `deploy.sh` sets `STORE_BACKEND=gcp` and reads `GEMINI_API_KEY` from Secret Manager.

## 🧰 Tech stack

| Layer | Choice |
|---|---|
| Frontend | Vite, React, TypeScript, Tailwind CSS |
| Graph | `@xyflow/react` (2D interactive graph) |
| Video | YouTube IFrame Player API (`seekTo`, playback polling) |
| Audio | Web Audio API chimes, browser `speechSynthesis` fallback |
| Backend | Python 3.11+, FastAPI, httpx |
| AI | `google-genai` SDK only: `generate_content` (video by URL, Google Search grounding, structured JSON, `thinking_level`), the Live API (WebSocket audio), `embed_content`, and the Interactions API (visual cards). Gemini 4 first, with Gemini 3.x on Vertex AI as fallback. See the model table above |
| Persistence | Firestore + Cloud Storage (used on Cloud Run); SQLite and local files locally. A Cloudflare D1/KV/R2 backend is implemented but untested and unused |
| Hosting | Google Cloud Run (Docker, port 8080), Secret Manager for keys |
| Demo tooling | Playwright screenshots, Codespaces devcontainer |

## 🚶 User journeys

**1. First-time viewer: "Get me to the part I care about"**
1. Open the app. The AWS re:Invent 2026 channel and event URLs are pre-filled; click **Discover**.
2. Clipestry matches the keynote video and shows its concepts as chips.
3. Mark a few chips **Already Know** and a few **Want to Learn**.
4. Press play. The timeline's Personal Match track shows where your topics appear, and alerts fire when they do.

**2. Learner: "Explain it in terms I already understand"**
1. Mark a familiar concept (say, Kubernetes) as **Already Know**.
2. Click an unfamiliar node in the graph.
3. The video seeks to that moment and an analogy card bridges the new idea to the one you know.

**3. Practitioner: "What does this replace?"**
1. Watch the Supersedes/Legacy track and graph badges.
2. A `LEGACY_SUPERSEDED` alert plays a low caution chime and highlights the old tool and its replacement.
3. Open the Concept Diff, pick the legacy concept as A and the new one as B, and read the shared foundation, differences and trade-offs. The graph updates with the delta.

**4. Quiet-room demo: "No microphone, no waiting"**
1. Click **⏭ Next trigger** to step through the four trigger types (✓ familiar ground, ★ you wanted this, 📚 where it came from, ⚠ legacy superseded).
2. Each one plays its own chime, updates the graph and shows an alert card. Voice is spoken text-to-speech output, and nothing is recorded.

**5. Mid-session change of mind (P2)**
1. Flip a chip from Neutral to Already Know while watching.
2. The live session receives a context update, so later commentary changes immediately without reconnecting.
3. Pick a language in **Translate Briefing** to hear the briefing in Mandarin, Japanese or Spanish.

**6. Sharing a takeaway (P3)**
1. After a diff or an alert, generate a visual card.
2. The card is stored in Cloud Storage and shown in the right-hand panel.

## 🔑 Gemini route: API key or Vertex AI

Set `GEMINI_BACKEND=vertex` plus `GOOGLE_CLOUD_PROJECT=<project>` to call Gemini through Vertex AI with Application Default Credentials. There is no API key, and usage bills to the project's linked billing account. Run `gcloud auth application-default login` once locally. On Cloud Run the service account's credentials are used, so no secret is needed (grant it `roles/aiplatform.user`). Leave it unset to use `GEMINI_API_KEY` (AI Studio). Both routes run the same code; Vertex needs an explicit video mime type and returns one embedding per list unless items are sent separately, both handled in `backend/services/gemini_media.py`.

## ▶️ Run locally

```bash
cp .env.example .env            # add GEMINI_API_KEY; everything else is optional
uv venv && uv pip install -r requirements.txt
(cd frontend && npm install && npm run build)
uvicorn backend.main:app --port 8080
```

For frontend development, run `npm run dev` in `frontend/` (port 5173, proxies to 8080). Playtest instructions are in `docs/PLAYTEST.md`. The API contract is in `docs/CONTRACT.md`.

## 🧱 Build slices

| Slice | Scope |
|---|---|
| P0 | Discovery, knowledge picker, analogies, YouTube embed, 4-track timeline, 2D graph |
| P1 | Proactive alerts with chimes, Concept Diff |
| P2 | Live voice, `send_context_update`, translation |
| P3 | Embedding anchors, visual cards stored in Cloud Storage |

## ⚠️ Known limitations

- **No agent framework.** Discovery, graph, diff and proactive logic are plain Python functions behind a REST API. An earlier build had A2A-style endpoints and a Google ADK root agent; nothing used them, so they were removed.
- **Lineage links and supersedes are model output.** Lineage comes from Gemini with Google Search grounding and links are not independently checked; supersedes carry no source quote yet.
- Video coverage is per window: long videos are split into up to 3 windows (~2400s each) analysed in parallel; if a window fails, the graph notes a "coverage gap" for it and the partial result is not cached.
- Gemini quota (429) can hit individual windows; failed windows are retried briefly, then skipped or the app falls back to the placeholder fixture.
- The first live discovery of a video takes a while (up to ~10 minutes under load or retries; ~1 minute when quota is healthy); later requests are served from cache.
