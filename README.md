# Clipestry

**Turn any conference talk into a map of ideas that knows what *you* already know, and speaks up while you watch.**

🎬 **Demo video:** https://www.youtube.com/watch?v=DVUNJO_NdZ8

🚀 **Try the app:** https://clipestry-324539552127.asia-southeast1.run.app (desktop browser)

## 🎯 What it does

Clipestry takes a conference's YouTube talks and uses Gemini (all on Vertex AI) to:

- **Load a whole conference for free:** open a shipped catalog (for example AWS re:Invent 2026 or AI Engineer), or paste a YouTube playlist or a single video. Every talk is listed with its title, description and length, ready to filter, group and search.
- **Listen to you:** type or say what you work on and what you want from the conference
- **Pick talks for you** from their titles, before anything is parsed
- **Extract** each talk's ideas, the research and open-source work behind them, and the legacy tools they replace, but only for the talks you choose to parse
- **Suggest which topics you know or want to learn**, for you to confirm with one click
- **Explain** new ideas in terms of your own work, or a topic you already know
- **Speak up** at the moments in the video that matter to you
- **Compare** any two ideas, or the same event in two languages

## 🚀 How to use it

1. **Conference tab, ① Tell us about you:** type a sentence or press the 🎤 mic and say it (for example: "I'm a backend engineer running Kubernetes and Kafka. I want to learn how AWS builds AI chips"). Press **Find talks for me**: Gemini matches the catalog titles to what you wrote, and matching talks get a ★ and the **★ matches my topics** filter.
2. **② Choose a conference, then pick talks:** pick a shipped conference, or paste a link (a conference website, a YouTube playlist or a single video; all three open in the same picker). Search, filter, group, and tick talks with Ctrl+click, Shift+click or a lane title. Nothing is parsed until you press **Parse**; the tray shows how many are already parsed (free), how many are new, and a time estimate based on the videos' lengths (25 s plus 9 s per video minute, 3 talks at a time; a talk with unknown length counts as 25 minutes).
3. **Parse** only the talks you ticked. A progress row per talk shows while Gemini reads each video. If a daily limit is reached, the message says which one and when it resets.
4. **Your topics (Single video tab):** open **Your topics**, press **✦ Suggest marks** (Gemini suggests topics from what you wrote, tagged **suggested**), and change any mark with ✓ / ★. Marks stay in your browser and show as ★ on matching talks in the Conference tab.
5. **Watch a parsed talk:** pick one already-parsed talk and press **▶ Watch in Single video** (also in the expanded talk). The timeline under the video is woven from threads: the talk's topics run along the top, coloured by your marks, and each moment the copilot speaks up is a thread rising from it.
6. **Explore:** **Explain this in terms I know**, press **M** for the full map over the video (Esc to go back), open the sources, or **⇄ Compare** two ideas.
7. **Lang Compare:** put the English talk next to a Chinese or Japanese version, and click any idea to jump both videos to it.
8. **Feedback:** the box in the header takes conference requests, feature ideas and problems.

Your description and marks are **saved only in your browser** and sent with each request; there are no accounts and nothing about you is stored on the server except a random browser pseudonym used for usage and fairness limits (see `docs/DATA.md`).

## 📸 Screenshots

<table><tr>
<td width="50%" valign="top">

**Conference: pick talks from a conference catalog**

<img src="docs/screenshots/conference.png" alt="Conference picker: AWS re:Invent lane, parsed talks with the dedup line, and the matches-my-topics filter" width="100%">

- **① Tell us about you:** type, or press 🎤 and say it
- **② Choose talks:** pick a conference or paste a link, then tick talks; parsed talks are free, and the tray shows a time estimate before Parse
- **Matches:** talks that match your topics get a ★, and **★ matches my topics** filters the list. The Conference tab does not edit marks.

</td>
<td width="50%" valign="top">

**Your topics, above the video**

<img src="docs/screenshots/your-topics.png" alt="Your topics panel: about-you box with mic and suggested topic marks" width="100%">

- The same about-you box (type or 🎤) with **✦ Suggest marks**, and the two-button chips
- Marks are set here, show as ★ on matching talks in the Conference tab, and are saved only in your browser

</td>
</tr></table>

<table><tr>
<td width="50%" valign="top">

**Single video: the talk plays while Clipestry follows it**

<img src="docs/screenshots/single-video.png" alt="Single video: keynote playing, the woven timeline, Now discussing with an analogy in your terms, the copilot's alert and earlier alerts" width="100%">

- **Woven timeline:** the topic thread is coloured by your marks (green know, orange want); each moment is a thread in its trigger colour rising to its topic. Hover for the name, click to jump there and hear that alert; ▶ plays a trigger's sound
- **Now discussing:** the topic the video is on, Before → Now when it replaces something, where it came from, and **In your terms** (an analogy from your own words)
- **Copilot:** one alert at a time in a fixed place, its headline spoken; more wait behind it (**Next › +2 waiting**). **🔊 Mute voice** keeps alerts on screen and each waits for you; **×** removes one; **■ Stop voice**; **▶** replays; choose a language to translate
- **Earlier alerts**, in talk order, and **Around this idea**: what it builds on and leads to

</td>
<td width="50%" valign="top">

**Full map: press M**

<img src="docs/screenshots/map-mode.png" alt="Map mode: full concept map over the video, player in the corner" width="100%">

- **M** lays the full concept map over the video and shrinks the player to a corner, without reloading it; **Esc** goes back
- Red badges mark what each announcement replaces; **Follow the talk** keeps the current idea in view

</td>
</tr></table>

<table><tr>
<td width="50%" valign="top">

**Sources**

<img src="docs/screenshots/sources.png" alt="Sources tab: papers, blogs and code behind each idea, and what the talk replaces" width="100%">

- Each idea's paper, blog or code, with a jump-to-moment link, and every "what this talk replaces" item
- Found by Gemini 4 Hydrogen with Google Search grounding; model output, not independently verified

</td>
<td width="50%" valign="top">

**Compare two ideas**

<img src="docs/screenshots/compare-ideas.png" alt="Compare two concepts: shared foundation, key differences and trade-offs" width="100%">

- Choose two ideas, or press **⇄ Compare** on the Now card
- Shared foundation, key differences and trade-offs

</td>
</tr></table>

<table><tr>
<td width="50%" valign="top">

**Lang Compare: click one idea, both videos jump**

<img src="docs/screenshots/lang-seek.png" alt="Lang Compare: the English keynote and a Chinese recap side by side; each talk's ideas run down its own thread and shared ideas are joined by curved lines" width="100%">

- **English talk ⇄ a version in 中文 or 日本語:** Clipestry searches YouTube for the other-language version, Gemini confirms it is the same event, and the label says what it is (here a recap, not a dub)
- **Simultaneous seek:** click a shared idea or the line between them and **both videos jump** to where each talk covers it (here 11:13 in English and 3:26 in Chinese); an idea in one talk only jumps its own video. The players stay in view while you scroll
- **Two threads:** each talk's ideas run down its own thread in talk order, with an English gloss under each Chinese or Japanese idea; curved lines join the same idea in both, labelled with how similar they are (1 = the same); hollow dots are ideas in one talk only

</td>
<td width="50%" valign="top">

**Lang Compare: what differs**

<img src="docs/screenshots/lang-details.png" alt="Lang Compare: slide density, case studies, framing differences and takeaways" width="100%">

- Slide density, case studies each talk cites, how each frames the same news, and takeaways (**Narrate takeaways** reads them aloud)
- Gemini 4 Hydrogen reads both videos and confirms the pairing; `gemini-embedding-2` aligns the ideas across languages

</td>
</tr></table>

## 🚶 User journeys

### 1. First-time viewer: "Get me to the part I care about"

1. On **Conference**, press 🎤 and say what you do and what you want, then **Find talks for me**.
2. Keep the talks picked for you (or **Already parsed (free)**) and press **Scan**.
3. On each ranked talk, glance over the suggested ✓/★ marks and fix any that are wrong.
4. Open the top-ranked talk and press play: the threads on the timeline show where your topics appear, and the copilot speaks at each one.

### 2. Learner: "Explain it in terms I already understand"

1. Your description already says you run Kubernetes; or mark a topic you know with ✓.
2. When a new idea comes up, the Now card shows **In your terms:** an analogy from your own work.
3. Press **M** to see where it sits in the whole talk, Esc to return.

### 3. Practitioner: "What does this replace?"

1. Watch the red **⚠ Legacy superseded** thread; the Now card shows Before → Now.
2. Click a dot: the video jumps there, a low caution sound plays, and the alert explains the switch.
3. Press **⇄ Compare** and read the shared foundation, differences and trade-offs.

### 4. Quiet-room demo: "No waiting"

1. Click **⏭ Next trigger** to step through the four trigger types.
2. Each one plays its own sound, moves the Now card and map, and takes the alert spot. With the voice muted, each alert waits until you press **Next**. The mic is only used if you press 🎤.

### 5. Mid-session change of mind

1. Open **Your topics** above the video and flip a topic to ✓ or ★.
2. The next alert request carries your new marks, so later commentary changes at once.
3. Choose 中文, 日本語 or Español in the copilot to hear the alerts in that language.

## 😩 Pain points

| Pain | What Clipestry does |
|---|---|
| Hour-long keynotes where you only need 5 relevant minutes | Coloured threads on the timeline for your moments, and alerts that fire when a topic you care about appears |
| Talks assume prior knowledge you may not have | Analogies built from your own description, or from topics you marked as known |
| New announcements hide what they replace | Explicit `SUPERSEDES` edges and legacy badges |
| Hard to see where an idea came from | Lineage: the papers, open-source projects and engineering blogs that came before the talk |
| "How is X different from Y?" needs a second search | Compare any two ideas from the talk |
| Watching passively, eyes on screen | Spoken commentary and a distinct sound per trigger type; works in a quiet room (the mic is used only when you press 🎤) |
| Too many talks to choose from | Say what you do and want; Gemini picks the talks and suggests your topics |
| Filling in profiles is a chore | One sentence, typed or spoken; suggested marks you only confirm |

## ✨ Features and the Google AI behind each

### 🎬 Video to concept graph

- **You get:** a map of the talk's ideas and a woven timeline synced to the video. No video is downloaded.
- **Powered by:** **Gemini 4 Hydrogen** reads the YouTube URL directly. Long talks are split into time windows and read in parallel, so an 81-minute keynote is fully covered.

### 📚 Lineage: where the ideas came from

- **You get:** the papers, open-source projects and engineering blogs behind each concept, with links.
- **Powered by:** **Gemini 4 Hydrogen with Google Search grounding**, keeping only sources it found through search.

### 🔄 Supersedes: what the talk replaces

- **You get:** legacy patterns and tools the talk retires, as badges and caution alerts.
- **Powered by:** **Gemini 4 Hydrogen**. These are model judgements, not independently verified.

### 🙋 Tell us about you (typed or spoken)

- **You get:** one sentence about your work and goals, typed or dictated with the 🎤 button, turns into talks picked for you and suggested ✓/★ marks to confirm.
- **Powered by:** browser speech recognition for the mic; word matching ranks talks (title, start of the description, and the topics of parsed talks) using your words plus related terms from one small **Gemini 4 Hydrogen** call ("kafka" brings "event streaming"), and Gemini also suggests marks from topic summaries (both cached by content).

### 🎯 Personal topic marks

- **You get:** each topic has a ✓ I know this and a ★ I want to learn this button; suggestions are tagged **suggested** until you change them. They are set in **Your topics** on the Single video tab (with **✦ Suggest marks**). The Conference tab shows them as ★ but does not edit them. A mark applies to every talk with that topic.
- **Stored in:** your browser only (localStorage). Marks are sent with each request, so two people never see each other's picks.

### 💡 Personal analogies

- **You get:** click a concept and read a short analogy built from something you already know.
- **Powered by:** **Gemini 4 Hydrogen** writes it; **gemini-embedding-2** picks the closest topic you marked known to anchor on. With nothing marked known, it uses your own description instead.

### 🔔 Proactive alerts: four triggers

- **You get:** the copilot speaks up at four kinds of moment, each with its own colour and sound, and its own thread on the timeline:
  - ✓ **Familiar ground:** the talk reaches a topic you know
  - ★ **You wanted this:** the talk reaches a topic you want to learn
  - 📚 **Where it came from:** a paper, blog or project behind an idea is mentioned
  - ⚠ **Superseded:** an announcement replaces something older
  - ⚠ **Legacy superseded:** the talk replaces an older tool
- **Powered by:** moment detection is rules over the graph; the wording is personalised by **Gemini 4 Hydrogen**.

### 🗣️ Spoken companion

- **You get:** each alert's one-line headline is spoken aloud, one alert at a time, with the detail on screen; the alert stays in one place so your eyes stay on the video. Changing your marks mid-talk changes later commentary, because every alert request carries your marks.
- **Powered by:** server speech from **gemini-3.8-flash-tts** (`/api/narrate`), then the browser's own `speechSynthesis` if that is unavailable. No live voice session.

### 🌏 Alerts in your language

- **You get:** choose a language in the copilot and the alerts are translated and spoken in it straight away.
- **Powered by:** **Gemini 4 Hydrogen** text translation, then spoken by the server voice.

### ⚖️ Compare two ideas

- **You get:** pick two ideas (or **⇄ Compare** from the Now card) for the shared foundation, key differences and trade-offs; related ideas are added to the full map.
- **Powered by:** **Gemini 4 Hydrogen**, structured JSON output.

### 🌐 Cross-language compare

- **You get:** an English talk next to a Chinese or Japanese version, with each talk's ideas on its own thread and shared ideas joined across, compared on slide density, case studies and framing. **Click an idea and both videos jump to it**, each to its own moment.
- **Powered by:** **Gemini 4 Hydrogen** reads each talk once, at parse time; the alerts are then timed to playback, and no model watches the video live. **gemini-embedding-2** aligns the concepts.

### 🗂️ Conference tab and catalogs

- **You get:** a catalog per conference edition (every talk, filterable and groupable by the conference's own fields), talks that match your topics (★), and **Parse** for only the talks you tick. Paste a YouTube playlist, a single video or a conference address and it opens as a catalog; a talk parsed from any of them counts as parsed everywhere.
- **Loading is complete and cheap; parsing is manual and bounded.** Nothing is parsed until you press Parse, and talks already parsed are free. When a limit is reached the message names which one (see the full list under Known limitations) and when it resets.
- **Repeats are shown once.** A schedule that lists one talk at several times is folded into one talk ("runs 3×"), and the picker shows the numbers (for example "2,971 schedule entries → 2,027 distinct talks").
- **Feedback box** in the header (conference wishes, features, problems); it is write-only for visitors.
- **Powered by:** the same parsed graphs, merged by concept name; shipped catalogs built by the developer with the explorer, never crawled by visitors. Design: [`docs/DESIGN-DECISIONS.md`](docs/DESIGN-DECISIONS.md).

### 🗺️ Map mode

- **You get:** press **M** to see the whole concept map over the video, Esc to return; the player keeps playing in a corner. YouTube's own keyboard shortcuts are turned off so M never mutes the video.

### ☁️ Hosting

- **Cloud Run**, **Vertex AI** (Gemini text, video, embeddings, speech), **Firestore** (data and the shared limit counters), **Cloud Storage**, **Secret Manager** (the YouTube key and the developer token), **BigQuery** (usage and cost views from the logs)

> Every Gemini call has a fallback chain (`MODEL_FALLBACKS`) and falls back to saved results instead of failing, so a rate limit never breaks the page. When that happens the header says **Showing saved results (live search unavailable)**.

## ⚠️ Known limitations

- **Lineage, supersedes and edge directions are model output.** Links are not independently checked, and supersedes carry no source quote yet.
- **Video coverage is per window.** Long videos are split into up to 3 windows (~2400 s each) analysed in parallel. If a window fails, the graph notes a "coverage gap" and the partial result is not cached.
- **Quota (429)** can hit individual windows. Failed windows are retried briefly, then skipped, or the app falls back to the placeholder fixture.
- **First parse is slow:** about 1 minute when quota is healthy, up to ~10 minutes under load or retries. Later requests come from cache.
- **No sync across devices:** your description and marks live in one browser; another browser or device starts fresh.
- **Voice input needs a browser with speech recognition** (Chrome, Edge, Safari); elsewhere the 🎤 button is hidden and you type.
- **Suggestions are guesses:** talk picks use titles only, and suggested marks are tagged **suggested** until you change them.
- **Desktop only:** the layout is designed for a laptop or desktop screen.
- **Shared daily capacity:** parsing and YouTube reads have daily budgets shared by all visitors, plus a per-viewer parse allowance and a small daily allowance of new playlists. When one runs out, new talks wait until 00:00 UTC; parsed talks always open free.
- **Every limit message names the limit and when it resets.** The codes are: `rate` (too many requests in the time window, usually a minute, 5 minutes for the text features: when it hits, only the description box and what it drives pause, and search and filters keep working); `new_playlists_per_day` (your allowance of new playlists is used up); `loading_budget` (today's shared loading capacity is used up); `loading_budget_too_small` (a playlist needs more loading capacity than is left today, so it is not started); `playlist_too_large` (a playlist over the per-playlist ceiling is refused up front with its size, never cut short); `pasting_paused` (pasting links is paused for you today after several links that were not public web addresses); `parse_budget` (today's shared parsing capacity is used up); `your_parse_allowance` (your own daily parsing allowance is used up); `compare_budget`, `pairs_budget` and `suggest_budget` (today's shared capacity for new Lang Compare results, Find pairs searches or Suggest marks calls is used up). Talks already parsed, and results already made, always open free.
- **Some talks have no video yet** (many AWS re:Invent 2026 talks were not on YouTube when the catalog was seeded). They are listed with "no video yet" and cannot be parsed until a video exists.

## 🧠 How Clipestry uses Gemini

Gemini is the whole intelligence layer: there is no other model and no agent framework. Model IDs are env vars (see `.env.example`), so a model can be swapped without code changes.

### `gemini-4-hydrogen`: reading talks and fast text

- **Jobs:** reads the video and extracts concepts, timestamps and relations; finds lineage (Google Search grounding) and the supersedes list; Concept Diff; cross-language framing and case studies; ranking talks and suggesting topic marks; personalised analogies; the wording of proactive alerts; text translation
- **How:** `generate_content` with the video passed by URL (no download)
  - Long talks are cut into up to 3 time windows (`video_metadata` start/end), read in parallel and merged
  - Structured JSON output, `thinking_level="low"`, and low `media_resolution` keep long videos affordable
  - Lineage turns on the **Google Search** tool and keeps only sources the search returned
  - Alert wording gets about 6 s before a template is used instead

### `gemini-3.8-flash`: backup

- **Job:** the one fallback in the `MODEL_FALLBACKS` chain, tried when Hydrogen is rate limited, overloaded or unavailable

### `gemini-embedding-2`: embeddings

- **Jobs:** aligns concepts across languages in Lang Compare (shared vs unique to each side); picks the closest known concept as the anchor for an analogy
- **How:** `embed_content`, 3072 dimensions, cosine similarity

### `gemini-3.8-flash-tts`: spoken alerts

- **Job:** server speech for alerts and takeaways (`/api/narrate`, voice "Kore"); the browser's `speechSynthesis` is the fallback

### Models: what runs where

Clipestry runs entirely on Vertex AI, billed to Google Cloud credits: gemini-4-hydrogen for reading talks, concept diffs, topic suggestions, analogies and alert wording; gemini-3.8-flash as backup; gemini-embedding-2 for matching ideas across languages; gemini-3.8-flash-tts for spoken alerts. The first version was built on gemini-4-neon and the Gemini Live voice, available only through the AI Studio API on a paid or prepaid account, not on Vertex. When that prepaid balance ran out we moved to the models above. Talks parsed before 6 December 2026 were read by gemini-4-neon; talks parsed since are read by gemini-4-hydrogen. Spoken alerts now use server speech instead of a live voice session.

### Why this split

- **Video reading** is slow, so it runs once per video and the result is cached for everyone
- **Hydrogen** is also fast enough to run on every click and every alert
- **Speech** is generated only when someone is listening, one alert at a time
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

  subgraph Google["Vertex AI"]
    G1["gemini-4-hydrogen<br/>video extraction, grounded lineage, diffs,<br/>talk picks, suggested marks,<br/>analogies, alert wording, translate"]
    G2["gemini-3.8-flash<br/>backup"]
    G3["gemini-3.8-flash-tts<br/>spoken alerts"]
    G4["gemini-embedding-2"]
  end

  subgraph Web["Public web"]
    EV["Event pages (developer tools only)"]
    YRSS["YouTube RSS / oEmbed"]
    YAPI["YouTube Data API<br/>playlists, descriptions, lengths"]
  end

  subgraph Secrets["Secret Manager"]
    SEC["YouTube API key<br/>developer token"]
  end

  subgraph Persistence
    GCP["Firestore + Cloud Storage<br/>(main; data, shared limit counters)"]
    LOCAL["SQLite + local files<br/>(fallback, ephemeral on Cloud Run)"]
  end

  subgraph Ops["Usage and cost"]
    LOGS["Cloud Logging usage lines"] --> BQ["BigQuery views<br/>cost by actor, heavy viewers"]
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
  AG --> YAPI
  SEC -.-> AG
  API --> LOGS
  API --> STORE
  STORE -->|STORE_BACKEND=gcp| GCP
  STORE -->|otherwise or on init failure| LOCAL
  UI -->|X-Client-Id, X-Dev-Token| API
```

### ☁️ Where Cloud Run fits

- **One container** (`Dockerfile`, port `8080`) builds the Vite frontend and serves it from FastAPI, so the app is a single Cloud Run service and the browser sees one origin
- **Stateless compute only:** it runs the API and calls Gemini on Vertex AI with the service account's credentials
- **Deploy:** `./deploy.sh` (build, then `gcloud run deploy clipestry`)
- **No Gemini key:** Gemini is reached with the service account's credentials, which need `roles/aiplatform.user`. The YouTube Data API key and the developer token are the only secrets, both in Secret Manager

### 💾 How data persistence works

- **One store adapter** handles all reads and writes. **Firestore and Cloud Storage are the main backend.** Local SQLite is always present: every write also lands there, and it serves reads when Google has nothing or is unreachable (local development uses it alone).
- **Selection:** Google is used when `STORE_BACKEND=gcp`, or when `GOOGLE_CLOUD_PROJECT` is set and Application Default Credentials work. `STORE_BACKEND=sqlite` forces SQLite even with the project set.
- **Failures fall back** to SQLite and the reason shows in `/api/health` (`store`, `store_error`); the app never crashes on a bad backend.

| Data | Google (main) | Fallback |
|---|---|---|
| Sessions, concepts, diffs, asset records | Firestore collections `sessions`, `concepts`, `concept_diffs`, `generated_assets` | SQLite at `data/clipestry.db` |
| Parsed graphs, one per video | Firestore, keyed by video id, shared by every input | SQLite |
| Video records and playlist caches | Firestore `kv`: `video:<id>` (kept), `playlist:<id>` (7 days), `bad-link:<id>` (1 day) | SQLite |
| Cached results | Firestore `kv`: `discover:<hash>`, `diff:<session>:<a>:<b>`, `compare:<a>:<b>`, `pairs:v2:…`, `suggest:<hash>`, `analogy:…`; entries expire after 7 days unless kept; `dur:<video>` has no expiry | Same SQLite file |
| Requests and feedback | Firestore `kv`: `conference-request:<sha1>`, `feedback:<ts>-<rand>` (kept, write-only for visitors) | SQLite |
| Limit counters | Firestore `limits`: daily budgets, per-viewer allowances, strikes, blocks; shared by every instance | Per instance in memory, only if Firestore fails |
| Generated audio | GCS bucket `<project>-clipestry`; signed URL if the credential can sign, else the local copy under `/generated_assets` | `public/generated_assets/` |

- **Google access:** `google-cloud-firestore` and `google-cloud-storage` with ADC (`gcloud auth application-default login` locally; on Cloud Run the runtime service account needs `roles/datastore.user` and object access on the bucket). Set `GCS_BUCKET` to override the bucket name.
- **Caveat:** Cloud Run's local disk is ephemeral. Without `STORE_BACKEND=gcp` the SQLite fallback loses data when the instance restarts. `deploy.sh` sets `STORE_BACKEND=gcp`.
- **Caching is shared, people are not:** caches are keyed by content (video, concept pair, the words of a description), so the first visitor pays for a parse and everyone after gets it free. Your description and marks live only in your browser. There are no accounts.
- Details of every record and the abuse controls: `docs/DATA.md`.

## 🧰 Tech stack

| Layer | Choice |
|---|---|
| Frontend | Vite, React, TypeScript, Tailwind CSS |
| Graph | `@xyflow/react` for the full map; SVG for the woven timeline and Lang Compare threads |
| Video | YouTube IFrame Player API (`seekTo`, playback polling) |
| Audio | Web Audio API chimes, server speech (`/api/narrate`) with browser `speechSynthesis` fallback, browser `SpeechRecognition` for the 🎤 input |
| Backend | Python 3.11+, FastAPI, httpx |
| AI | `google-genai` SDK on Vertex AI only: `generate_content` (video by URL, Google Search grounding, structured JSON, `thinking_level`), speech output (`gemini-3.8-flash-tts`), and `embed_content`. Gemini 4 Hydrogen first, Gemini 3.8 Flash as backup. See the model section above |
| Persistence | Firestore + Cloud Storage on Cloud Run; SQLite and local files for local development and as the fallback |
| Hosting | Google Cloud Run (Docker, port 8080) |

## 🛠️ For developers

### Gemini route: Vertex AI only

- Set `GOOGLE_CLOUD_PROJECT=<project>` (and optionally `GEMINI_LOCATION`, default `global`). There is no API key; usage bills to the project's linked billing account or credits.
  - Run `gcloud auth application-default login` once locally.
  - On Cloud Run the service account's credentials are used (grant it `roles/aiplatform.user`).
- With `GOOGLE_CLOUD_PROJECT` set, data also goes to Firestore and Cloud Storage; add `STORE_BACKEND=sqlite` to keep data local while still using Vertex for Gemini.
- Vertex needs an explicit video mime type and returns one embedding per list unless items are sent separately; both are handled in `backend/services/gemini_media.py`.

### Run locally

```bash
cp .env.example .env            # set GOOGLE_CLOUD_PROJECT, STORE_BACKEND=sqlite and every LIMIT_* value (the app refuses to start without them; there are no defaults in code)
uv venv && uv pip install -r requirements.txt
(cd frontend && npm install && npm run build)
uvicorn backend.main:app --port 8080
```

For frontend development, run `npm run dev` in `frontend/` (port 5173, proxies to 8080). Playtest instructions are in `docs/PLAYTEST.md`. The API contract is in `docs/CONTRACT.md`. Screenshots: `cd tools && npm i && npx playwright install chromium && node screenshots.mjs` (set `CLIPESTRY_URL`; it only uses already-parsed talks).

### Code layout

Backend: `main.py` only builds the app; routes live in `backend/routers/` by area, all storage goes through `services/store.py`, and every limit goes through `guard.py` and `limits.py`.

```mermaid
flowchart TD
  FE[React frontend] -->|/api/*| MAIN[main.py<br/>rate limits, shipped talks, static files]
  MAIN --> RG[routers/graph<br/>discover, sessions, graph, health]
  MAIN --> RP[routers/proactive<br/>analogies, tick, concept diff]
  MAIN --> RL[routers/voice<br/>narrate, translate]
  MAIN --> RC[routers/conference<br/>candidates, scan, status, concepts]
  MAIN --> RCT[routers/catalog<br/>catalogs, resolve, request, rank, budget, hello]
  MAIN --> RFB[routers/feedback<br/>write-only feedback]
  RCT --> GUARD[guard + limits<br/>shared Firestore counters, abuse controls]
  RC --> GUARD
  RCT --> CAT[services/catalog and resolve<br/>shipped catalogs, playlists, per-video records] --> YTA[(YouTube Data API)]
  RFB --> FB[services/feedback]
  GUARD --> STORE
  FB --> STORE
  CAT --> STORE
  MAIN --> RLC[routers/langcompare<br/>pairs, compare]
  MAIN --> RPF[routers/profile<br/>suggest]
  RG --> DISC[services/discovery<br/>RSS, oEmbed, windowed parse, lineage]
  RP --> GDA[agents/graph_diff_agent<br/>analogies, triggers, diff, translate]
  RL --> GDA
  RL --> GM
  RC --> CONF[services/conference] --> DISC
  RPF --> PROF[services/profile]
  RLC --> LC[services/langcompare<br/>pairs, duration gate, compare]
  DISC -->|one fetch helper: SSRF guard, consent cookie| YT[(YouTube and event pages)]
  LC --> DISC
  DISC & LC & GDA & PROF --> GM[services/gemini_media<br/>generate, JSON, embed, speech] --> GEM[(Gemini)]
  DISC & CONF & LC & GDA & PROF --> STORE[services/store<br/>Store and cached]
  STORE --> SL[store_local: SQLite<br/>fallback]
  STORE --> SG[store_gcp: Firestore and Cloud Storage<br/>main backend]
```

Frontend: `App.tsx` composes; the alert slot, voice queue and marks are hooks, with one pure reducer for the slot.

```mermaid
flowchart TD
  App[App.tsx: playhead, ticks, seeks, layout] --> useProfile[hooks/useProfile: marks and about, in localStorage]
  App --> useAlertSlot[hooks/useAlertSlot: alerts, mute, language]
  useAlertSlot --> reducer[hooks/alertSlot: pure slotReducer]
  useAlertSlot --> useVoiceQueue[hooks/useVoiceQueue: one utterance at a time]
  App --> Conf[ConferencePanel] --> Picker[CatalogPicker: catalogs, filters, tray, parse]
  App --> FBX[FeedbackBox]
  Picker -.-> lim[utils/limits: explain, reset times]
  App --> Lang[LangComparePanel] --> Warps[LangWarps]
  App --> VT[VideoTimeline: player, woven timeline] --> Map[ConceptGraph2D: map mode]
  App --> Now[NowCard]
  App --> Copilot[ProactiveCopilot: alert slot, earlier alerts] --> Mini[MiniMap]
  App --> api[api.ts] --> backend[(FastAPI)]
  VT & Copilot & Now & Lang & Conf -.-> shared[utils/format, utils/langs, utils/triggers, theme.ts]
```

### Tests

- Backend: `pip install -r requirements-dev.txt && pytest` (171 tests through the HTTP API; Gemini, YouTube and Firestore are faked; test-only limits are set in `backend/tests/conftest.py`).
- Frontend: in `frontend/`, `npm test` (Vitest, 116 tests in 18 files) and `npm run test:e2e` (31 Playwright tests in 5 files at 1440x900 with the API and YouTube mocked).
- Live: `tools/live_check.py` exercises the deployed service's shared counters and record paths with marked test records that it removes. Heavy runs (the explorer, e2e) go through the Codespace with `tools/cs.sh`, which never copies `.env`.

### Developer docs

- [`docs/CONTRACT.md`](docs/CONTRACT.md): the API contract
- [`docs/PLAYTEST.md`](docs/PLAYTEST.md): how to playtest
- [`docs/LOADING-VS-PARSING.md`](docs/LOADING-VS-PARSING.md): the design rule that loading a conference is complete and cheap while parsing is a manual, bounded choice
- [`docs/DATA.md`](docs/DATA.md) and [`docs/PAIRS.md`](docs/PAIRS.md): data and the language pairs
- [`docs/CONFERENCES.md`](docs/CONFERENCES.md): where each conference's talks and videos come from
- [`docs/BUGS.md`](docs/BUGS.md): bugs we hit, how we found them, and how we prevent them
- [`docs/DESIGN-DECISIONS.md`](docs/DESIGN-DECISIONS.md): why the system is shaped this way (loading vs parsing, per-video data, limits, cost tracking, repeats)
- [`docs/LESSONS.md`](docs/LESSONS.md): lessons learned
- [`tools/README.md`](tools/README.md): the developer tools (explorer, seeding, descriptions, feedback reader, live check, developer link)
- [`docs/UX-BACKLOG.md`](docs/UX-BACKLOG.md): UX review findings and their fixes
- [`PRODUCT.md`](PRODUCT.md): the product and design brief
