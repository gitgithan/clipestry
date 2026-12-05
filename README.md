# Clipestry

**Turn any conference talk into a concept graph that knows what *you* already know, and talks back while you watch.**

Clipestry takes a YouTube channel plus an event homepage (default: AWS re:Invent 2026), finds the matching session video, and uses Gemini to extract the talk's concepts, their research and open-source lineage, and the legacy tools they replace. You tell it what you already know and what you want to learn. It then explains new ideas through analogies to things you know, flags the moments in the video that matter to you, and shows how two concepts differ.

> Status: hackathon build, developed in four stop-anytime slices (P0 to P3). Screenshots live in `docs/screenshots/`. Dev lessons are in `docs/LESSONS.md`.

## Pain points

| Pain | What Clipestry does |
|---|---|
| Hour-long keynotes where you only need 5 relevant minutes | A 4-track timeline plus alerts that fire when a concept you care about appears |
| Talks assume prior knowledge you may not have | Analogies are built from concepts you marked as "Already Know" |
| New announcements hide what they replace | Explicit `SUPERSEDES` edges and legacy badges |
| Hard to see where an idea came from | Lineage track: the papers, OSS projects and engineering blogs that came before the talk |
| "How is X different from Y?" needs a second search | Concept Diff Engine between any two concepts |
| Watching passively, eyes on screen | Spoken commentary and distinct audio chimes per event type; works in a quiet room (UI clicks, no mic) |

## Features

- **Discovery and matching:** reads the event page and catalog, reads the channel's RSS feed, and scores videos on title, year, upload window and session-code or speaker overlap. It never downloads video.
- **Knowledge picker:** every extracted concept is a 3-state chip: Neutral, Already Know or Want to Learn.
- **Analogy engine:** concrete bridges from unfamiliar concepts to your known ones.
- **Concept graph (2D):** interactive `@xyflow/react` graph. Clicking a node seeks the video and shows its analogy card.
- **4-track timeline:** Concept, Research/Blog Lineage, Supersedes/Legacy and Personal Match, synced to the player.
- **Proactive watcher:** classifies moments as `REINFORCES_KNOWN`, `UPDATES_PRIOR_BELIEF`, `WANT_TO_LEARN_HIT` or `LEGACY_SUPERSEDED`. Each has its own chime, a graph update and an alert card. A "Simulate Next Trigger" button makes this demoable without waiting.
- **Concept Diff:** shared foundation, key differences, trade-offs and graph delta.
- **Voice, live context and translation (P2):** spoken commentary, context updates when you change chips mid-session, and a Translate Briefing dropdown.
- **Semantic anchors and visual cards (P3):** embedding-picked analogy anchors, and generated diagram cards.

## How Clipestry uses Gemini

Model IDs are env vars (see `.env.example`). They were all confirmed present on our API key via `models.list`. Whether each call succeeds also depends on quota and billing.

| Model | Used for | How |
|---|---|---|
| `gemini-3.8-flash` | Discovery and extraction | Reads the matched YouTube URL (multimodal, with timestamp slicing) and returns structured JSON: `concepts[]`, `lineage[]`, `supersedes[]`, `timeline_tracks[]`. Uses `google_search` grounding to confirm lineage sources and `thinking_level="medium"` |
| `gemini-4-neon` | Concept Diff and analogies | Takes two concepts plus the user's knowledge set, and returns the structured diff |
| `gemini-embedding-2` | Analogy anchors (P3) | Embeds "Already Know" concepts and new concepts, then picks the closest known concept as the bridge |
| `gemini-4-live` | Spoken commentary (P2) | Narrates alerts and answers graph questions. `send_context_update` carries chip changes into the live session without reconnecting. Falls back to browser `speechSynthesis` if audio is blocked |
| `gemini-4-live-translate` | Translate Briefing (P2) | Translates the briefing and voice into the chosen language |
| `gemini-omni-1.2-flash` | Visual cards (P3) | Generates diagram cards for a diff or alert |

No retired models and no deprecated `temperature` or `thinking_budget` parameters. Any missing key or failed call degrades to a clearly badged fixture (`source: fixture`) instead of an error.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React + Vite UI<br/>graph, timeline, chips, copilot"]
    YT["YouTube IFrame player"]
    WA["Web Audio chimes and speechSynthesis"]
  end

  subgraph CloudRun["Google Cloud Run (port 8080)"]
    API["FastAPI<br/>/api and /a2a"]
    STATIC["Serves built frontend"]
    AG["ADK agents<br/>DiscoveryMatcher, GraphDiff, ProactiveLiveNarrator"]
    STORE["Store adapter"]
  end

  subgraph Google["Google AI"]
    G1["gemini-3.8-flash<br/>extraction + grounding"]
    G2["gemini-4-neon<br/>diff + analogies"]
    G3["gemini-4-live / live-translate<br/>voice + translation"]
    G4["gemini-embedding-2"]
    G5["gemini-omni-1.2-flash<br/>visual cards"]
  end

  subgraph Web["Public web"]
    EV["Event page and catalog"]
    YRSS["YouTube RSS / oEmbed"]
  end

  subgraph Persistence
    CF["Cloudflare D1 + KV + R2<br/>(via REST, optional)"]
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
  STORE -->|keys set| CF
  STORE -->|keys missing| LOCAL
```

### Where Cloud Run fits

One container (`Dockerfile`, port `8080`) builds the Vite frontend and serves it from FastAPI, so the whole app is a single Cloud Run service and the browser sees one origin. Cloud Run is stateless compute only: it runs the API and the ADK/A2A agents and calls Gemini. Deploy with `./deploy.sh`, which runs `gcloud run deploy clipestry --source .`. Secrets such as `GEMINI_API_KEY` should come from Secret Manager, not the image.

### How data persistence works

All reads and writes go through one store adapter with two backends.

| Data | Cloudflare backend (keys set) | Fallback (keys missing) |
|---|---|---|
| Sessions, concepts, user knowledge, diffs, asset records | D1 tables `sessions`, `concepts`, `user_knowledge`, `concept_diffs`, `generated_assets` | SQLite at `data/clipestry.db` |
| Cached discovery results and diffs | Workers KV: `discover:<hash>`, `diff:<c1>:<c2>` | Same SQLite file |
| Generated images and audio | R2: `clipestry/<session_id>/<timestamp_ms>_<kind>` | `public/generated_assets/` |

The backend talks to Cloudflare over its REST API, so Cloud Run never runs on Cloudflare. It only reaches out to it for storage.

**Caveat:** Cloud Run's local disk is ephemeral. If the Cloudflare keys are not configured on Cloud Run, the SQLite fallback works, but data is lost when the instance restarts or scales to zero. For a durable deploy, set the `CLOUDFLARE_*` and R2 variables on the service. If you would rather keep everything inside Google Cloud, the same adapter could target Firestore and Cloud Storage. That is not built.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | Vite, React, TypeScript, Tailwind CSS |
| Graph | `@xyflow/react` (2D interactive graph) |
| Video | YouTube IFrame Player API (`seekTo`, playback polling) |
| Audio | Web Audio API chimes, browser `speechSynthesis` fallback |
| Backend | Python 3.11+, FastAPI, httpx |
| AI | `google-genai` SDK, `google-adk` agents, A2A endpoints (`/a2a/discovery`, `/a2a/graph`) |
| Persistence | Cloudflare D1, Workers KV, R2 over REST; SQLite and local files as fallback |
| Hosting | Google Cloud Run (Docker, port 8080), Secret Manager for keys |
| Demo tooling | Playwright screenshots, Codespaces devcontainer |

## User journeys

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
1. Click **Simulate Next Trigger** to step through the four alert types.
2. Each one plays its own chime, updates the graph and shows an alert card. Voice is spoken text-to-speech output, and nothing is recorded.

**5. Mid-session change of mind (P2)**
1. Flip a chip from Neutral to Already Know while watching.
2. The live session receives a context update, so later commentary changes immediately without reconnecting.
3. Pick a language in **Translate Briefing** to hear the briefing in Mandarin, Japanese or Spanish.

**6. Sharing a takeaway (P3)**
1. After a diff or an alert, generate a visual card.
2. The card is stored in R2 and shown in the right-hand panel.

## Run locally

```bash
cp .env.example .env            # add GEMINI_API_KEY; everything else is optional
uv venv && uv pip install -r requirements.txt
(cd frontend && npm install && npm run build)
uvicorn backend.main:app --port 8080
```

For frontend development, run `npm run dev` in `frontend/` (port 5173, proxies to 8080). Playtest instructions are in `docs/PLAYTEST.md`. The API contract is in `docs/CONTRACT.md`.

## Build slices

| Slice | Scope |
|---|---|
| P0 | Discovery, knowledge picker, analogies, YouTube embed, 4-track timeline, 2D graph |
| P1 | Proactive alerts with chimes, Concept Diff |
| P2 | ADK/A2A agents, live voice, `send_context_update`, translation |
| P3 | Embedding anchors, visual cards stored in R2 |
