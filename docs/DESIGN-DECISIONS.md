# Design decisions

Why the system is shaped the way it is. Each entry says what we decided, why, and what we gave up. The exact limit numbers are deliberately not here; they live in the git-ignored `.env` and in the service settings.

## Loading and parsing are separate

- **Loading** a conference or playlist (reading titles, descriptions, lengths) is cheap and must be complete. **Parsing** (a Gemini read of the video) is the expensive step and is always a manual selection by the visitor. We never parse a whole channel or conference automatically.
- Each has its own limit, and the message names which one was hit. A playlist that cannot be loaded whole today is refused up front with its size and the reset time, before anything is read; we never cut it short silently.
- Topic grouping must work without parsing, from titles and descriptions. Detail: `docs/LOADING-VS-PARSING.md`.

## Data is stored per video, not per playlist

- Every video is its own record (`video:<id>`) and so is its parsed graph, so a talk parsed from a conference, a playlist or a single pasted link is recognised as parsed everywhere. A playlist is only a seven-day cache of ids and titles; nothing durable is kept about a playlist. Detail: `docs/DATA.md`.
- Bad links are remembered for a day so a malicious or broken address is not retried, and repeated bad pastes pause pasting for a day.

## Limits live in settings, counters in Firestore

- Every limit comes from environment settings (`LIMIT_*`); the app refuses to start without them, so a missing value can never mean "unlimited". Values stay out of the repository and out of the docs, because the code is public and exact numbers help an abuser.
- Counters are shared in Firestore (transactional), not in each Cloud Run instance's memory, otherwise autoscaling multiplies every limit. Per-minute rate limits stay in memory: they only slow bursts, and the daily counters are the real guard.
- Budgets: a shared daily parsing budget, a shared daily YouTube-units budget, a per-viewer daily parse allowance (the browser pseudonym and the address hash both count, so clearing browser storage does not reset it), and a small daily allowance of new playlists per visitor.
- **Trade-off:** if Firestore is unreachable the counters fall back to per-instance. That is a safety net, and it hid a real bug once (see `docs/BUGS.md`), so the live check tests the shared path.

## Errors are typed and written for the visitor

- Every error body is `{detail: {code, message, retry_after_s?}}`. The message says what was refused, why, what to do, and whether anything was used. The UI builds its text with `explain()`; no screen shows a bare status code.

## Who caused the cost

- **Developer token:** a secret (`DEV_TOKEN`, Secret Manager `dev-token`). A browser opened once with `/#dev=<token>` sends it; the server tags the requests `developer`. A wrong or missing token is a visitor. Developer parses are still logged and priced, but do not use visitors' shared capacity.
- **Viewer pseudonym:** the browser makes a random id for itself and sends it; the server logs only a salted hash. It stays the same across days, so heavy users and returning visitors can be found by filtering on date. We chose this over a hash that changes daily because nothing in the data identifies a person (no address, no account), and the daily hash made weekly and repeat-user questions impossible. Clearing browser storage starts a new one, which is why allowances also count the address.
- Views in BigQuery: `daily_parsing` (by actor), `heavy_viewers`, `weekly_visitors`.

## Repeats in a schedule are one talk

- Conference schedules list the same talk several times (AWS: 2,971 sessions, 2,027 distinct talks). We measured them before deciding: of the repeats with the same code root, 98% have identical abstracts and every one has the same session type; their speakers can differ only because a later run has not listed anyone yet.
- **Rule** (`group_repeats`): same title, same abstract and same type means one talk. Without an abstract, level and track must also match. Different abstracts or types are separate talks even when the title matches (a breakout and a meetup that share a title stay two). A talk with a video is never merged away.
- The merged talk keeps every run (the site's session ids), the union of speakers and of attributes such as day and time. The picker shows the stats ("2,971 schedule entries → 2,027 distinct talks") and marks a repeated talk "runs N×", so the numbers are never hidden.
- **Trade-off:** a repeat in another language or format with the same text would merge; the type and the abstract make that rare, and the original entries stay in the explorer output.

## Catalogs are built by the developer, never by visitors

- Visitors never trigger a crawl. The explorer (a developer tool) reads a site, the seed tools write `fixtures/conferences/<id>.json`, and the app only reads those. A seeding run never shrinks a catalog, and a talk's identity is the video id, then the site's session id, never the title.

## Secrets

- The YouTube key and the developer token are Secret Manager secrets attached to the service; each secret is readable only by the service's runtime account. Nothing secret is printed, committed or copied to the Codespace (`tools/cs.sh` excludes `.env`).

## Map order is conceptual

- Left to right means foundations first. `source BUILDS_ON target` reads "source builds on target", so the target is the foundation and the map turns the link round to run from foundation to dependent.
- A plain `RELATES` link has no direction, so it is drawn from the idea that comes up first in the talk. Supersedes links point at the legacy item and are left as they are.
- "Builds on" and "Leads to" in "Around this idea" use the same rule, so the two views never disagree.
- The parse prompt defines the direction explicitly. Talks parsed earlier keep the direction the model gave them, so their order can be wrong until they are parsed again.
- A note on the map states the rule, and says the order is the model's reading and should be checked against the video.
- **Trade-off:** a talk that states its conclusion first now shows that conclusion on the right, which can differ from the order you hear it. The timeline under the video still shows talk order.

## Matching what you type to talks and topics (the chicken-and-egg problem)

**The problem**
- You type what you work on and what you want to learn. Topics only exist for talks that were parsed, and parsing is a manual, costly choice.
- Before a parse there are no topics to match your text against. After a parse, each talk has only its own concepts.
- Nothing searches the topics of all parsed talks together.

**What exists now**
- **Find talks for me** ranks talks from their titles and the first 160 characters of their descriptions (up to 300 talks per call), with Gemini. It needs no parsed talks. It returns at most 6 picks, each with a reason of up to 10 words.
- The reason now shows on the card under the speakers, and in the expanded talk. Before, it was only in the hover text.
- **Suggest marks** matches your text to the concepts of the open, parsed talk (up to 150). It works only on a talk that is already parsed.
- Marks are keyed by a normalized label (lowercase, punctuation removed), so the same label in another talk gets the same mark. This matches spelling, not meaning.

**How far it is solved**
- **Solved:** you get picks before any parse, and you can see why each talk was picked.
- **Partly solved:** descriptions add context, but only the first 160 characters, and only 6 picks come back. A talk whose title and opening text do not mention your topic is missed.
- **Not solved:** your text is never matched against the concepts of talks that are already parsed. Suggest marks cannot match a concept the open talk does not contain.
- **Not measured:** we have no test of pick quality, so we do not know how often a pick is wrong or a good talk is missed.

**Open issues**
- **No shared topic vocabulary.** Similar concepts in different talks, such as "Kafka" and "event streaming", are separate. Building one needs embeddings and clustering over all parsed talks, and naming the clusters.
- **Topic auto grouping** (picker lanes formed from our own topics instead of the conference's track field) is not built.
- **Only 6 picks per request,** and ranking uses at most 300 talks. A large conference is ranked in slices.
- **Abstract text is cut at 160 characters** to keep the prompt small. A longer cut would improve matches and cost more tokens.
- **Parsed concepts are not used for ranking,** even for talks that already have them.
- **Cached picks** are kept per text and talk list. Old title-only results are not reused (the cache key changed), so the first search after this change pays the full cost.

**Next steps, in order**
1. Measure pick quality on a few typed examples against known talks.
2. Include the concepts of already-parsed talks in the ranking.
3. Decide on the shared topic vocabulary once there is data from step 1.
