# Clipestry

**Turn any conference talk into a concept graph that knows what *you* already know, and talks back while you watch.**

> **Status:** built for the JustBuildLah Gemini 4 Hackathon in stop-anytime slices (P0 to P5), still developed.
> Screenshots are in `docs/screenshots/`. Dev lessons are in `docs/LESSONS.md`.

## 🎯 What it does

Clipestry takes a conference's YouTube talks (default: AWS re:Invent 2026) and uses Gemini 4 to:

- **Listen to you:** type or say what you work on and what you want from the conference
- **Pick talks for you** from their titles, before anything is parsed
- **Extract** each talk's ideas, the research and open-source work behind them, and the legacy tools they replace
- **Suggest which topics you know or want to learn**, for you to confirm with one click
- **Explain** new ideas in terms of your own work, or a topic you already know
- **Speak up** at the moments in the video that matter to you
- **Compare** any two ideas, or the same event in two languages

## 🚀 How to use it

1. **Conference tab, ① Tell us about you:** type a sentence or press the 🎤 mic and say it (for example: "I'm a backend engineer running Kubernetes and Kafka. I want to learn how AWS builds AI chips"). Press **Find talks for me**.
2. **② Choose talks:** the talks picked for you are ticked and tagged **for you**. Nothing is parsed until you press **Scan**; already-parsed talks are free.
3. **③ Talks ranked for you:** Gemini marks the topics it thinks you know (✓) or want to learn (★), tagged **suggested**. Each talk shows what it covers ("Covers 3 things you want") with those topics as chips; fix a mark only where it's wrong, and the change applies to every talk with that topic. **See all topics** opens the full list.
4. **Open a talk** in Single video and press play. The copilot speaks at the moments that match your marks; **⏭ Next trigger** jumps to the next one.
5. **Explore:** **Explain this in terms I know**, press **M** for the full map over the video (Esc to go back), open the sources, or **⇄ Compare with another idea**.

Your description and marks are **saved only in your browser** and sent with each request; there are no accounts and nothing about you is stored on the server.

## 📸 Screenshots

<table><tr>
<td width="50%" valign="top">

**Conference: tell us about you, get talks picked**

<img src="docs/screenshots/conference.png" alt="Conference: about-you box with mic, talks picked for you, AI-suggested topic marks and talks ranked for you" width="100%">

- **① Tell us about you:** type, or press 🎤 and say it
- **② Choose talks:** Gemini 4 Hydrogen picks up to 6 from the titles (tagged for you); parsed talks are free, and a cost line shows before Scan
- **③ Talks ranked for you** by how many ★ topics they cover; each card shows its marked topics (tagged **suggested** when Gemini picked them), each chip with ✓ I know this and ★ I want to learn this

</td>
<td width="50%" valign="top">

**Your topics, above the video**

<img src="docs/screenshots/your-topics.png" alt="Your topics panel: about-you box with mic and AI-suggested topic marks" width="100%">

- The same about-you box (type or 🎤) with **✦ Suggest marks**, and the two-button chips
- Marks are shared between the Conference and Single video tabs, and saved only in your browser

</td>
</tr></table>

<table><tr>
<td width="50%" valign="top">

**Single video: the talk plays while Clipestry follows it**

<img src="docs/screenshots/single-video.png" alt="Single video: keynote playing, trigger lanes, Now discussing with an analogy in your terms, map around this idea and copilot alerts" width="100%">

- **Timeline:** a topic lane plus one lane per trigger type; click any dot to jump there and hear that alert; ▶ by a lane plays its sound
- **Now discussing:** the idea on screen, Before → Now when it replaces something, and **In your terms** (an analogy from your own words)
- **Map around this idea:** what it builds on and leads to; **Follow** keeps it in step
- **Copilot:** speaks each alert's headline; **×** closes an alert (and stops it speaking), **🔊 Voice / 🔇 Muted**, **■ Stop**, **Clear**, **▶ replay**; choose a language to translate

</td>
<td width="50%" valign="top">

**Full map: press M**

<img src="docs/screenshots/map-mode.png" alt="Map mode: full concept map over the video, player in the corner" width="100%">

- **M** lays the full concept map over the video and shrinks the player to a corner, without reloading it; **Esc** goes back
- Red badges mark what each announcement replaces

</td>
</tr></table>

<table><tr>
<td width="50%" valign="top">

**Sources**

<img src="docs/screenshots/sources.png" alt="Sources tab: papers, blogs and code behind each idea, and what the talk replaces" width="100%">

- Each idea's paper, blog or code, with a jump-to-moment link, and every "what this talk replaces" item
- Found by Gemini 4 Neon with Google Search grounding; model output, not independently verified

</td>
<td width="50%" valign="top">

**Compare two ideas**

<img src="docs/screenshots/compare-ideas.png" alt="Compare two concepts: shared foundation, key differences and trade-offs" width="100%">

- Choose two ideas, or press **⇄ Compare with another idea** on the Now card
- Shared foundation, key differences and trade-offs

</td>
</tr></table>

<table><tr>
<td width="50%" valign="top">

**Lang Compare: click one idea, both videos jump**

<img src="docs/screenshots/lang-seek.png" alt="Lang Compare: the English keynote and a Chinese recap side by side; clicking a shared idea in the coverage map jumps both videos to it" width="100%">

- **English talk ⇄ a version in 中文 or 日本語:** Clipestry finds the other-language version and labels it honestly (here a recap, not a dub)
- **Simultaneous seek:** click a shared idea in the map and **both videos jump** to where each talk covers it (here EN 11:13 and ZH 3:26); a one-language idea jumps its own video
- **Coverage map:** green lines join the same idea in both languages, labelled with how similar they are; blue is EN only, orange ZH only

</td>
<td width="50%" valign="top">

**Lang Compare: what differs**

<img src="docs/screenshots/lang-details.png" alt="Lang Compare: slide density, case studies, framing differences and takeaways" width="100%">

- Slide density, case studies each talk cites, how each frames the same news, and takeaways (**Narrate takeaways** reads them aloud)
- Gemini 4 Neon reads both videos; `gemini-embedding-2` aligns the ideas across languages

</td>
</tr></table>

## 😩 Pain points

| Pain | What Clipestry does |
|---|---|
| Hour-long keynotes where you only need 5 relevant minutes | Trigger lanes on the timeline, and alerts that fire when a topic you care about appears |
| Talks assume prior knowledge you may not have | Analogies built from your own description, or from topics you marked as known |
| New announcements hide what they replace | Explicit `SUPERSEDES` edges and legacy badges |
| Hard to see where an idea came from | Lineage: the papers, open-source projects and engineering blogs that came before the talk |
| "How is X different from Y?" needs a second search | Compare any two ideas from the talk |
| Watching passively, eyes on screen | Spoken commentary and a distinct sound per trigger type; works in a quiet room (the mic is used only when you press 🎤) |
| Too many talks to choose from | Say what you do and want; Gemini picks the talks and suggests your topics |
| Filling in profiles is a chore | One sentence, typed or spoken; suggested marks you only confirm |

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

### 🙋 Tell us about you (typed or spoken)
- **You get:** one sentence about your work and goals, typed or dictated with the 🎤 button, turns into talks picked for you and suggested ✓/★ marks to confirm.
- **Powered by:** browser speech recognition for the mic; **Gemini 4 Hydrogen** ranks talks from titles and suggests marks from topic summaries (cached by content).

### 🎯 Personal topic marks
- **You get:** each topic has a ✓ I know this and a ★ I want to learn this button; AI suggestions are tagged until you change them.
- **Stored in:** your browser only (localStorage). Marks are sent with each request, so two people never see each other's picks.

### 💡 Personal analogies
- **You get:** click a concept and read a short analogy built from something you already know.
- **Powered by:** **Gemini 4 Hydrogen** writes it; **gemini-embedding-2** picks the closest topic you marked known to anchor on. With nothing marked known, it uses your own description instead.

### 🔔 Proactive alerts: four triggers
- **You get:** the copilot speaks up at four kinds of moment, each with its own colour and sound, on its own timeline lane:
  - ✓ **Familiar ground:** the talk reaches a topic you know
  - ★ **You wanted this:** the talk reaches a topic you want to learn
  - 📚 **Where it came from:** a paper, blog or project behind an idea is mentioned
  - ⚠ **Legacy superseded:** the talk replaces an older tool
- **Powered by:** moment detection is rules over the graph; the wording is personalised by **Gemini 4 Hydrogen**.

### 🗣️ Spoken companion
- **You get:** each alert's one-line headline is spoken aloud, with the detail on the card; changing your picks mid-session changes later commentary without reconnecting.
- **Powered by:** **Gemini 4 Live** over a WebSocket (`send_context_update` carries your changes). Falls back to Gemini TTS, then browser speech.

### 🌏 Alerts in your language
- **You get:** choose a language in the copilot and the alerts are translated and spoken in it straight away.
- **Powered by:** **Gemini 4 Live Translate**, otherwise Gemini 4 Hydrogen text translation.

### ⚖️ Compare two ideas
- **You get:** pick two ideas (or **⇄ Compare with another idea** from the Now card) for the shared foundation, key differences and trade-offs; related ideas are added to the full map.
- **Powered by:** **Gemini 4 Neon**, structured JSON output.

### 🌐 Cross-language compare
- **You get:** an English talk next to a Chinese or Japanese version, compared on slide density, concepts, case studies and framing. **Click an idea and both videos jump to it**, each to its own moment.
- **Powered by:** **Gemini 4 Neon** watches both videos; **gemini-embedding-2** aligns the concepts.

### 🗂️ Conference tab
- **You get:** talks picked for you, a scan of only the talks you choose, one merged topic list with suggested marks, and the talks ranked by your ★ topics.
- **Powered by:** the same parsed graphs, merged by concept name. Choosing talks costs nothing; only the talks you select are parsed.

### 🗺️ Map mode
- **You get:** press **M** to see the whole concept map over the video, Esc to return; the player keeps playing in a corner. YouTube's own keyboard shortcuts are turned off so M never mutes the video.

### ☁️ Hosting
- **Cloud Run**, **Vertex AI** (Gemini 3.x text, embeddings, speech), **Firestore**, **Cloud Storage**, **Secret Manager**

> Every Gemini call has a fallback chain (`MODEL_FALLBACKS`) and falls back to saved results instead of failing, so a rate limit never breaks the UI. When that happens the header says **Offline: showing saved results**.

## 🧠 How Clipestry uses Gemini

Gemini is the whole intelligence layer: there is no other model and no agent framework. Model IDs are env vars (see `.env.example`), so a model can be swapped without code changes.

### `gemini-4-neon`: reasoning and multimodal (the heavy lifting)
- **Jobs:** reads the video and extracts concepts, timestamps and relations; finds lineage and the supersedes list; Concept Diff; cross-language framing and case studies
- **How:** `generate_content` with the video passed by URL (no download)
  - Long talks are cut into up to 3 time windows (`video_metadata` start/end), read in parallel and merged
  - Structured JSON output, `thinking_level="low"`, and low `media_resolution` keep long videos affordable
  - Lineage turns on the **Google Search** tool and keeps only sources the search returned

### `gemini-4-hydrogen`: fast text
- **Jobs:** ranking talks and suggesting topic marks from what you said, personalised analogies, the wording of proactive alerts, text translation
- **How:** `generate_content` with short prompts; alert wording gets about 6 s before a template is used instead

### `gemini-4-carbon`: fallback
- **Job:** first fallback when Neon or Hydrogen is rate limited or overloaded (next entry in the `MODEL_FALLBACKS` chain)

### `gemini-4-live`: the spoken copilot
- **Jobs:** speaks the alerts in a natural voice; takes your ✓/★ marks mid-session so later commentary adapts (one Live session per browser); also the single narrator of the demo video
- **How:** Live API over a WebSocket (AI Studio key route, `v1beta`), audio out plus transcription, first audio in about 1 s; `send_client_content` carries the text to say and the context updates

### `gemini-4-live-translate`: spoken translation
- **Job:** spoken translation of the briefing; falls back to Hydrogen text translation if the live session does not answer

### `gemini-embedding-2`: embeddings
- **Jobs:** aligns concepts across languages in Lang Compare (shared vs unique to each side); picks the closest known concept as the anchor for an analogy
- **How:** `embed_content`, 3072 dimensions, cosine similarity

### `gemini-3.8-flash` and `gemini-3.8-flash-tts`: last resort
- **Jobs:** last-resort text fallback, and speech clips for the HTTP narration path (Vertex AI route)

### Why this split
- **Neon** is slow and accurate, so it runs once per video and the result is cached for everyone
- **Hydrogen** is fast, so it runs on every click and every alert
- **Live** runs only while someone is listening
- **Embeddings** are cheap and make cross-language matching a vector comparison, not another prompt

**Resilience:** every text call walks `MODEL_FALLBACKS`, and any failure ends in a badged fixture.

## 🏗️ Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React + Vite UI<br/>graph, timeline, chips, copilot<br/>your marks in localStorage"]
    MIC["Speech recognition<br/>(🎤 about you)"]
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
    G2["gemini-4-hydrogen<br/>talk picks, suggested marks,<br/>analogies, alert wording, translate"]
    G3["gemini-4-live / live-translate<br/>voice + translation"]
    G4["gemini-embedding-2"]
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
  MIC --- UI
  API --> AG
  AG --> G1
  AG --> G2
  AG --> G3
  AG --> G4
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
| Sessions, concepts, diffs, asset records | D1 tables | Firestore collections `sessions`, `concepts`, `concept_diffs`, `generated_assets` | SQLite at `data/clipestry.db` |
| Cached discovery, diffs, compares, suggestions | Workers KV: `discover:<hash>`, `diff:<c1>:<c2>`, `compare:<a>:<b>`, `suggest:<hash>`, `rank:<hash>`, `analogy:…` | Firestore `kv` collection with an `expires_at` field (7 days) | Same SQLite file |
| Generated audio | R2: `clipestry/<session_id>/<timestamp_ms>_<kind>` | GCS bucket `<project>-clipestry`, same key layout; signed URL if the credential can sign, else the local copy under `/generated_assets` | `public/generated_assets/` |

- **Google access:** `google-cloud-firestore` and `google-cloud-storage` with ADC (`gcloud auth application-default login` locally; on Cloud Run the runtime service account needs `roles/datastore.user` and object access on the bucket). Set `GCS_BUCKET` to override the bucket name.
- **Caveat:** Cloud Run's local disk is ephemeral. Without `STORE_BACKEND=gcp` the SQLite fallback loses data when the instance restarts. `deploy.sh` sets `STORE_BACKEND=gcp` and reads `GEMINI_API_KEY` from Secret Manager.
- **Caching is shared, people are not:** caches are keyed by content (video, concept pair, the words of a description), so the first visitor pays for a parse and everyone after gets it free. Your description and marks live only in your browser. There are no accounts.

## 🧰 Tech stack

| Layer | Choice |
|---|---|
| Frontend | Vite, React, TypeScript, Tailwind CSS |
| Graph | `@xyflow/react` (2D interactive graph) |
| Video | YouTube IFrame Player API (`seekTo`, playback polling) |
| Audio | Web Audio API chimes, browser `speechSynthesis` fallback, browser `SpeechRecognition` for the 🎤 input |
| Backend | Python 3.11+, FastAPI, httpx |
| AI | `google-genai` SDK only: `generate_content` (video by URL, Google Search grounding, structured JSON, `thinking_level`), the Live API (WebSocket audio), and `embed_content`. Gemini 4 first, with Gemini 3.x on Vertex AI as fallback. See the model table above |
| Persistence | Firestore + Cloud Storage (used on Cloud Run); SQLite and local files locally. A Cloudflare D1/KV/R2 backend is implemented but untested and unused |
| Hosting | Google Cloud Run (Docker, port 8080), Secret Manager for keys |
| Demo tooling | Playwright screenshots, Codespaces devcontainer |

## 🚶 User journeys

### 1. First-time viewer: "Get me to the part I care about"
1. On **Conference**, press 🎤 and say what you do and what you want, then **Find talks for me**.
2. Keep the talks picked for you (or **Already parsed (free)**) and press **Scan**.
3. Glance over the suggested ✓/★ marks and fix any that are wrong.
4. Open the top-ranked talk and press play: the trigger lanes show where your topics appear, and the copilot speaks at each one.

### 2. Learner: "Explain it in terms I already understand"
1. Your description already says you run Kubernetes; or mark a topic you know with ✓.
2. When a new idea comes up, the Now card shows **In your terms:** an analogy from your own work.
3. Press **M** to see where it sits in the whole talk, Esc to return.

### 3. Practitioner: "What does this replace?"
1. Watch the **⚠ Legacy superseded** lane; the Now card shows Before → Now.
2. Click a dot: the video jumps there, a low caution sound plays, and the alert explains the switch.
3. Press **⇄ Compare with another idea** and read the shared foundation, differences and trade-offs.

### 4. Quiet-room demo: "No waiting"
1. Click **⏭ Next trigger** to step through the four trigger types.
2. Each one plays its own sound, moves the Now card and map, and shows an alert card. The mic is only used if you press 🎤.

### 5. Mid-session change of mind
1. Open **Your topics** above the video and flip a topic to ✓ or ★.
2. Your own Live session receives a context update, so later commentary changes without reconnecting.
3. Choose 中文, 日本語 or Español in the copilot to hear the alerts in that language.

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

For frontend development, run `npm run dev` in `frontend/` (port 5173, proxies to 8080). Playtest instructions are in `docs/PLAYTEST.md`. The API contract is in `docs/CONTRACT.md`. Screenshots: `cd tools && npm i && npx playwright install chromium && node screenshots.mjs` (set `CLIPESTRY_URL`; it only uses already-parsed talks).

## 🧱 Build slices

| Slice | Scope |
|---|---|
| P0 | Discovery, knowledge picker, analogies, YouTube embed, 4-track timeline, 2D graph |
| P1 | Proactive alerts with chimes, Concept Diff |
| P2 | Live voice, `send_context_update`, translation |
| P3 | Embedding anchors for analogies |
| P4 | Lang Compare, Conference tab |
| P5 | Tell us about you (typed or spoken), picked talks, suggested marks, per-browser profile, map mode |

## ⚠️ Known limitations

- **No agent framework.** Discovery, graph, diff and proactive logic are plain Python functions behind a REST API. An earlier build had A2A-style endpoints and a Google ADK agent; nothing used them, so they were removed.
- **Lineage and supersedes are model output.** Links are not independently checked, and supersedes carry no source quote yet.
- **Video coverage is per window.** Long videos are split into up to 3 windows (~2400 s each) analysed in parallel. If a window fails, the graph notes a "coverage gap" and the partial result is not cached.
- **Quota (429)** can hit individual windows. Failed windows are retried briefly, then skipped, or the app falls back to the placeholder fixture.
- **First parse is slow:** about 1 minute when quota is healthy, up to ~10 minutes under load or retries. Later requests come from cache.
- **No sync across devices:** your description and marks live in one browser; another browser or device starts fresh.
- **Voice input needs a browser with speech recognition** (Chrome, Edge, Safari); elsewhere the 🎤 button is hidden and you type.
- **Suggestions are guesses:** talk picks use titles only, and suggested marks are tagged AI until you change them.
