# Clipestry

**Turn any conference talk into a concept graph that knows what *you* already know, and talks back while you watch.**

> **Status:** hackathon build (JustBuildLah Gemini 4 Hackathon), developed in four stop-anytime slices (P0 to P3).
> Screenshots are in `docs/screenshots/`. Dev lessons are in `docs/LESSONS.md`.

## 🎯 What it does

Clipestry takes a YouTube talk (default: AWS re:Invent 2026) and uses Gemini to:

- **Extract** the talk's concepts, the research and open-source work behind them, and the legacy tools they replace
- **Learn** what you already know and what you want to learn, from your clicks
- **Explain** new ideas through analogies to things you know
- **Speak up** at the moments in the video that matter to you
- **Compare** any two concepts, or the same event in two languages

## 🚀 How to use it

1. **Conference tab:** choose which talks to scan, then mark the topics you know or want to learn, once for all of them.
2. **Single video tab:** open a talk. The video plays above a timeline of triggers; the right rail shows the idea being discussed, a small map around it and the copilot.
3. **Listen:** at each trigger the copilot plays a sound and speaks a short, personal alert. Click any trigger dot on the timeline to jump there and hear it.
4. **Explore:** get an analogy for the current idea, open the full concept map or its sources, or compare two concepts.

## 📸 Screenshots

### Single video: the keynote plays while Clipestry follows it

- **Left:** the video, then the timeline: one lane for topics, plus one lane per trigger type (✓ familiar ground, ★ you wanted this, 📚 where it came from, ⚠ legacy superseded). **Click any dot to jump there and hear that alert.**
- **Right rail, top: Now discussing.** The idea on screen right now, with its type icon (technique, service or concept), a Before → Now pair when it replaces something, and **Explain this in terms I know** for an analogy built from topics you marked as known
- **Right rail, middle: Map around this idea.** What the current idea builds on and leads to, at most 2 on each side so it stays readable; **Follow** keeps it in step with the talk
- **Right rail, bottom: Copilot.** The newest spoken alert as a card, earlier ones as one-line rows; each trigger type has its own sound and colour
- **Models:** Gemini 4 Neon read the video; Gemini 4 Hydrogen wrote the analogy and the alert wording

![Single video view: keynote playing, trigger lanes, Now discussing card, map around this idea and copilot alerts](docs/screenshots/single-video.png)

### Full concept map, sources and what the talk replaces

- **Tabs under the video:** Sources & what it replaces, Full concept map, Compare two concepts
- **Full concept map:** all 22 concepts; red badges mark what each announcement replaces; the analogy card opens beside it
- **Sources:** each lineage source has a type tile (Paper solid, Blog outlined, Code dark), a link and a jump-to-moment link; every "what this talk replaces" item is listed too
- **Caveat:** lineage comes from Gemini 4 Neon with Google Search grounding; links and supersedes are model output and are not independently verified

![Full concept map tab with the analogy card open](docs/screenshots/concepts-lineage.png)

![Sources tab: papers, blogs and code behind each idea, and what the talk replaces](docs/screenshots/sources.png)

### Conference tab: choose talks, mark topics once, get talks ranked

- **Nothing is parsed until you press Scan**
- **The checklist** shows each talk's length, whether it is parsed already (free) or new, and a recommendation
- **Quick select, filter and cost estimate** help you scope the scan
- **Topics from all scanned talks** merge into one picker; your ✓ and ★ marks carry over to Single video

![Conference view: choose talks, scan progress, merged topic picker and talks ranked for you](docs/screenshots/conference.png)

### Lang Compare: an English keynote next to a Chinese recap of the same event

- **Shown:** both talks, a summary of each, slide density, concept coverage (shared vs unique to each language) and case studies
- **Models:** Gemini 4 Neon read both videos; `gemini-embedding-2` aligned the concepts across languages
- **Note:** the pair is a same-event recap, not a dub, and the screen labels it `RECAP`

![Lang Compare view: both talks, summaries, slide density, concept coverage and case studies](docs/screenshots/lang-compare.png)

## 😩 Pain points

| Pain | What Clipestry does |
|---|---|
| Hour-long keynotes where you only need 5 relevant minutes | Trigger lanes on the timeline, and alerts that fire when a topic you care about appears |
| Talks assume prior knowledge you may not have | Analogies are built from topics you marked as known |
| New announcements hide what they replace | Explicit `SUPERSEDES` edges and legacy badges |
| Hard to see where an idea came from | Lineage: the papers, open-source projects and engineering blogs that came before the talk |
| "How is X different from Y?" needs a second search | Concept Diff between any two concepts |
| Watching passively, eyes on screen | Spoken commentary and a distinct sound per trigger type; works in a quiet room (UI clicks, no mic) |
| Too many talks to choose from | Conference tab: pick topics once, get the talks ranked for you |

## ✨ Features and the Google AI behind each

### 🎬 Video to concept graph
- **You get:** an interactive 2D graph of the talk's concepts, with a timeline synced to the video. No video is downloaded.
- **Powered by:** **Gemini 4 Neon** reads the YouTube URL directly. Long talks are split into time windows and read in parallel, so an 81-minute keynote is fully covered.

### 📚 Lineage: where the ideas came from
- **You get:** the papers, open-source projects and engineering blogs behind each concept, with links.
- **Powered by:** **Gemini 4 Neon with Google Search grounding**, keeping only sources it found through search.

### 🔄 Supersedes: what the talk replaces
- **You get:** legacy patterns and tools the talk retires, as badges and caution alerts.
- **Powered by:** **Gemini 4 Neon**. These are model judgements, not independently verified.

### 🎯 Personal knowledge picker
- **You get:** mark each concept ✓ Already know, ★ Want to learn, or neutral.
- **Stored in:** **Firestore** (or SQLite locally).

### 💡 Personal analogies
- **You get:** click a concept and read a short analogy built from something you already know.
- **Powered by:** **Gemini 4 Hydrogen** writes it from your picks; **gemini-embedding-2** picks the closest known concept to anchor on.

### 🔔 Proactive alerts: four triggers
- **You get:** the copilot speaks up at four kinds of moment, each with its own colour and sound, on its own timeline lane:
  - ✓ **Familiar ground:** the talk reaches a topic you know
  - ★ **You wanted this:** the talk reaches a topic you want to learn
  - 📚 **Where it came from:** a paper, blog or project behind an idea is mentioned
  - ⚠ **Legacy superseded:** the talk replaces an older tool
- **Powered by:** moment detection is rules over the graph; the wording is personalised by **Gemini 4 Hydrogen**.

### 🗣️ Spoken companion
- **You get:** each alert is spoken aloud; changing your picks mid-session changes later commentary without reconnecting.
- **Powered by:** **Gemini 4 Live** over a WebSocket (`send_context_update` carries your changes). Falls back to Gemini TTS, then browser speech.

### 🌏 Translate briefing
- **You get:** the briefing in another language.
- **Powered by:** **Gemini 4 Live Translate**, otherwise Gemini 4 Hydrogen text translation.

### ⚖️ Concept Diff
- **You get:** shared foundation, key differences, trade-offs and a graph delta for any two concepts.
- **Powered by:** **Gemini 4 Neon**, structured JSON output.

### 🌐 Cross-language compare
- **You get:** an English talk next to a Chinese or Japanese recap, compared on slide density, concepts, case studies and framing.
- **Powered by:** **Gemini 4 Neon** watches both videos; **gemini-embedding-2** aligns the concepts.

### 🗂️ Conference tab
- **You get:** scan several talks, mark topics once across all of them, and get the talks ranked for you.
- **Powered by:** the same parsed graphs, merged by concept name. Choosing talks costs nothing; only the talks you select are parsed.

### 🖼️ Visual cards
- **You get:** a generated explainer image for a diff or an alert.
- **Powered by:** **Gemini Omni 1.2 Flash** through the Interactions API (about 45-60 s per card), with an image model and then a local drawing as fallbacks.

### ☁️ Hosting
- **Cloud Run**, **Vertex AI** (Gemini 3.x text, embeddings, speech), **Firestore**, **Cloud Storage**, **Secret Manager**

> Every Gemini call has a fallback chain (`MODEL_FALLBACKS`) and falls back to a badged fixture instead of failing, so a rate limit never breaks the UI. The header badge shows `source: live` or `fixture`.

## 🧠 How Clipestry uses Gemini

Gemini is the whole intelligence layer: there is no other model and no agent framework. Model IDs are env vars (see `.env.example`), so a model can be swapped without code changes.

### `gemini-4-neon`: reasoning and multimodal (the heavy lifting)
- **Jobs:** reads the video and extracts concepts, timestamps and relations; finds lineage and the supersedes list; Concept Diff; cross-language framing and case studies
- **How:** `generate_content` with the video passed by URL (no download)
  - Long talks are cut into up to 3 time windows (`video_metadata` start/end), read in parallel and merged
  - Structured JSON output, `thinking_level="low"`, and low `media_resolution` keep long videos affordable
  - Lineage turns on the **Google Search** tool and keeps only sources the search returned

### `gemini-4-hydrogen`: fast text
- **Jobs:** personalised analogies, the wording of proactive alerts, text translation
- **How:** `generate_content` with short prompts; alert wording gets about 6 s before a template is used instead

### `gemini-4-carbon`: fallback
- **Job:** first fallback when Neon or Hydrogen is rate limited or overloaded (next entry in the `MODEL_FALLBACKS` chain)

### `gemini-4-live`: the spoken copilot
- **Jobs:** speaks the alerts in a natural voice; takes your Know/Want picks mid-session so later commentary adapts; also the single narrator of the demo video
- **How:** Live API over a WebSocket (AI Studio key route, `v1beta`), audio out plus transcription, first audio in about 1 s; `send_client_content` carries the text to say and the context updates

### `gemini-4-live-translate`: spoken translation
- **Job:** spoken translation of the briefing; falls back to Hydrogen text translation if the live session does not answer

### `gemini-embedding-2`: embeddings
- **Jobs:** aligns concepts across languages in Lang Compare (shared vs unique to each side); picks the closest known concept as the anchor for an analogy
- **How:** `embed_content`, 3072 dimensions, cosine similarity

### `gemini-omni-1.2-flash`: visual cards
- **Job:** the explainer image for a diff or an alert
- **How:** Interactions API returns a short video; the last frame is extracted with ffmpeg. About 45-60 s per card, so it is rate limited and budgeted, with image models and then a local drawing as fallbacks

### `gemini-3.8-flash` and `gemini-3.8-flash-tts`: last resort
- **Jobs:** last-resort text fallback, and speech clips for the HTTP narration path (Vertex AI route)

### Why this split
- **Neon** is slow and accurate, so it runs once per video and the result is cached for everyone
- **Hydrogen** is fast, so it runs on every click and every alert
- **Live** runs only while someone is listening
- **Embeddings** are cheap and make cross-language matching a vector comparison, not another prompt
- **Omni** is the most expensive call, so cards are on demand and capped per day

**Resilience:** every text call walks `MODEL_FALLBACKS`, and any failure ends in a badged fixture.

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

- **One container** (`Dockerfile`, port `8080`) builds the Vite frontend and serves it from FastAPI, so the app is a single Cloud Run service and the browser sees one origin
- **Stateless compute only:** it runs the API and calls Gemini
- **Deploy:** `./deploy.sh`, which runs `gcloud run deploy clipestry --source .`
- **Secrets** such as `GEMINI_API_KEY` come from Secret Manager, not the image

### 💾 How data persistence works

- **One store adapter** handles all reads and writes. This deployment uses **Firestore and Cloud Storage**; the Cloudflare backend is implemented but has never been run against a real account.
- **Backend order:** Cloudflare (all `CLOUDFLARE_*` set), then Google (`STORE_BACKEND=gcp` or `GOOGLE_CLOUD_PROJECT` set, and Application Default Credentials work), then local SQLite
- **Failures fall through** to the next backend, and the reason shows in `/api/health` (`store`, `cloudflare_error`); the app never crashes on a bad backend

| Data | Cloudflare | Google | Fallback |
|---|---|---|---|
| Sessions, concepts, user knowledge, diffs, asset records | D1 tables | Firestore collections `sessions`, `concepts`, `user_knowledge`, `concept_diffs`, `generated_assets` | SQLite at `data/clipestry.db` |
| Cached discovery, diffs, compares | Workers KV: `discover:<hash>`, `diff:<c1>:<c2>`, `compare:<a>:<b>` | Firestore `kv` collection with an `expires_at` field (7 days) | Same SQLite file |
| Generated images and audio | R2: `clipestry/<session_id>/<timestamp_ms>_<kind>` | GCS bucket `<project>-clipestry`, same key layout; signed URL if the credential can sign, else the local copy under `/generated_assets` | `public/generated_assets/` |

- **Google access:** `google-cloud-firestore` and `google-cloud-storage` with ADC (`gcloud auth application-default login` locally; on Cloud Run the runtime service account needs `roles/datastore.user` and object access on the bucket). Set `GCS_BUCKET` to override the bucket name.
- **Caveat:** Cloud Run's local disk is ephemeral. Without `STORE_BACKEND=gcp` the SQLite fallback loses data when the instance restarts. `deploy.sh` sets `STORE_BACKEND=gcp` and reads `GEMINI_API_KEY` from Secret Manager.
- **Caching is shared:** everything is keyed by content (video, concept pair, picks), not by person, so the first visitor pays for a parse and everyone after gets it free. There are no accounts.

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

### 1. First-time viewer: "Get me to the part I care about"
1. Open the **Conference** tab and press **Scan** on the recommended talks (parsed ones are free).
2. Mark a few topics **✓ know** and a few **★ want to learn**.
3. Open a talk in **Single video** and press play.
4. The timeline's trigger lanes show where your topics appear, and the copilot speaks at each one.

### 2. Learner: "Explain it in terms I already understand"
1. Mark a familiar concept (say, Kubernetes) as **✓ know**.
2. Click an unfamiliar node in the graph.
3. The video seeks to that moment, and an analogy card bridges the new idea to the one you know.

### 3. Practitioner: "What does this replace?"
1. Watch the **⚠ Legacy superseded** lane and the graph badges.
2. Click a dot: the video jumps there, a low caution sound plays, and the old tool and its replacement are highlighted.
3. Open **Concept Diff**, pick the legacy concept as A and the new one as B, and read the shared foundation, differences and trade-offs.

### 4. Quiet-room demo: "No microphone, no waiting"
1. Click **⏭ Next trigger** to step through the four trigger types.
2. Each one plays its own sound, highlights the graph and shows an alert card. Voice is spoken text-to-speech output, and nothing is recorded.

### 5. Mid-session change of mind
1. Flip a topic from neutral to ✓ know while watching.
2. The live session receives a context update, so later commentary changes immediately without reconnecting.
3. Pick a language in **Translate briefing** to hear the briefing in Mandarin, Japanese or Spanish.

### 6. Sharing a takeaway
1. After a diff or an alert, generate a visual card.
2. The card is stored in Cloud Storage and shown in the right-hand panel.

## 🔑 Gemini route: API key or Vertex AI

- **Vertex AI:** set `GEMINI_BACKEND=vertex` and `GOOGLE_CLOUD_PROJECT=<project>`. No API key; usage bills to the project's linked billing account.
  - Run `gcloud auth application-default login` once locally.
  - On Cloud Run the service account's credentials are used (grant it `roles/aiplatform.user`), so no secret is needed.
- **AI Studio:** leave it unset and use `GEMINI_API_KEY`.
- **Same code on both routes.** Vertex needs an explicit video mime type and returns one embedding per list unless items are sent separately; both are handled in `backend/services/gemini_media.py`.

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

- **No agent framework.** Discovery, graph, diff and proactive logic are plain Python functions behind a REST API. An earlier build had A2A-style endpoints and a Google ADK agent; nothing used them, so they were removed.
- **Lineage and supersedes are model output.** Links are not independently checked, and supersedes carry no source quote yet.
- **Video coverage is per window.** Long videos are split into up to 3 windows (~2400 s each) analysed in parallel. If a window fails, the graph notes a "coverage gap" and the partial result is not cached.
- **Quota (429)** can hit individual windows. Failed windows are retried briefly, then skipped, or the app falls back to the placeholder fixture.
- **First parse is slow:** about 1 minute when quota is healthy, up to ~10 minutes under load or retries. Later requests come from cache.
- **Shared state:** picks are stored per video, not per user, so visitors to the same video share them.
