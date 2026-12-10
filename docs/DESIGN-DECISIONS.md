# Design decisions

Why the system is shaped the way it is. Each entry says what we decided, why, and what we gave up. The exact limit numbers are deliberately not here; they live in the git-ignored `.env` and in the service settings.

**How we record decisions**
- This file holds the **current answer** to each question: what we decided, why, what we gave up, and which options we rejected, each with one line of reason.
- `docs/LESSONS.md` holds the **path**: the wrong turns and why they were wrong. Each side names the other when both exist.
- When a decision changes, **edit the entry in place**. Git history keeps the old wording, so the file never contradicts itself.
- If the old decision shipped or was relied on, add a line "Changed on <date>: <what and why>".
- Every entry has a **Status** line: built, part built, or decided and not built, with the date.
- Do not paste a whole discussion here. Put the useful part of it in LESSONS.md.

## Loading and parsing are separate

**Status:** Built.

- **Loading** a conference or playlist (reading titles, descriptions, lengths) is cheap and must be complete. **Parsing** (a Gemini read of the video) is the expensive step and is always a manual selection by the visitor. We never parse a whole channel or conference automatically.
- Each has its own limit, and the message names which one was hit. A playlist that cannot be loaded whole today is refused up front with its size and the reset time, before anything is read; we never cut it short silently.
- Topic grouping must work without parsing, from titles and descriptions. Detail: `docs/LOADING-VS-PARSING.md`.

## Data is stored per video, not per playlist

**Status:** Built.

- Every video is its own record (`video:<id>`) and so is its parsed graph, so a talk parsed from a conference, a playlist or a single pasted link is recognised as parsed everywhere. A playlist is only a seven-day cache of ids and titles; nothing durable is kept about a playlist. Detail: `docs/DATA.md`.
- Bad links are remembered for a day so a malicious or broken address is not retried, and repeated bad pastes pause pasting for a day.

## Limits live in settings, counters in Firestore

**Status:** Built.

- Every limit comes from environment settings (`LIMIT_*`); the app refuses to start without them, so a missing value can never mean "unlimited". Values stay out of the repository and out of the docs, because the code is public and exact numbers help an abuser.
- Counters are shared in Firestore (transactional), not in each Cloud Run instance's memory, otherwise autoscaling multiplies every limit. Per-minute rate limits stay in memory: they only slow bursts, and the daily counters are the real guard.
- Budgets: a shared daily parsing budget, a shared daily YouTube-units budget, a per-viewer daily parse allowance (the browser pseudonym and the address hash both count, so clearing browser storage does not reset it), and a small daily allowance of new playlists per visitor.
- **Trade-off:** if Firestore is unreachable the counters fall back to per-instance. That is a safety net, and it hid a real bug once (see `docs/BUGS.md`), so the live check tests the shared path.

## Errors are typed and written for the visitor

**Status:** Built.

- Every error body is `{detail: {code, message, retry_after_s?}}`. The message says what was refused, why, what to do, and whether anything was used. The UI builds its text with `explain()`; no screen shows a bare status code.

## Who caused the cost

**Status:** Built.

- **Developer token:** a secret (`DEV_TOKEN`, Secret Manager `dev-token`). A browser opened once with `/#dev=<token>` sends it; the server tags the requests `developer`. A wrong or missing token is a visitor. Developer parses are still logged and priced, but do not use visitors' shared capacity.
- **Viewer pseudonym:** the browser makes a random id for itself and sends it; the server logs only a salted hash. It stays the same across days, so heavy users and returning visitors can be found by filtering on date. We chose this over a hash that changes daily because nothing in the data identifies a person (no address, no account), and the daily hash made weekly and repeat-user questions impossible. Clearing browser storage starts a new one, which is why allowances also count the address.
- Views in BigQuery: `daily_parsing` (by actor), `heavy_viewers`, `weekly_visitors`.

## Repeats in a schedule are one talk

**Status:** Built (7 Dec).

- Conference schedules list the same talk several times (AWS: 2,971 sessions, 2,027 distinct talks). We measured them before deciding: of the repeats with the same code root, 98% have identical abstracts and every one has the same session type; their speakers can differ only because a later run has not listed anyone yet.
- **Rule** (`group_repeats`): same title, same abstract and same type means one talk. Without an abstract, level and track must also match. Different abstracts or types are separate talks even when the title matches (a breakout and a meetup that share a title stay two). A talk with a video is never merged away.
- The merged talk keeps every run (the site's session ids), the union of speakers and of attributes such as day and time. The picker shows the stats ("2,971 schedule entries → 2,027 distinct talks") and marks a repeated talk "runs N×", so the numbers are never hidden.
- **Trade-off:** a repeat in another language or format with the same text would merge; the type and the abstract make that rare, and the original entries stay in the explorer output.

## Catalogs are built by the developer, never by visitors

**Status:** Built.

- Visitors never trigger a crawl. The explorer (a developer tool) reads a site, the seed tools write `fixtures/conferences/<id>.json`, and the app only reads those. A seeding run never shrinks a catalog, and a talk's identity is the video id, then the site's session id, never the title.

## Secrets

**Status:** Built.

- The YouTube key and the developer token are Secret Manager secrets attached to the service; each secret is readable only by the service's runtime account. Nothing secret is printed, committed or copied to the Codespace (`tools/cs.sh` excludes `.env`).

## Map order is conceptual

**Status:** Built (7 Dec). Talks parsed earlier keep their old edge direction until re-parsed.

- Left to right means foundations first. `source BUILDS_ON target` reads "source builds on target", so the target is the foundation and the map turns the link round to run from foundation to dependent.
- A plain `RELATES` link has no direction, so it is drawn from the idea that comes up first in the talk. Supersedes links point at the legacy item and are left as they are.
- "Builds on" and "Leads to" in "Around this idea" use the same rule, so the two views never disagree.
- The parse prompt defines the direction explicitly. Talks parsed earlier keep the direction the model gave them, so their order can be wrong until they are parsed again.
- A note on the map states the rule, and says the order is the model's reading and should be checked against the video.
- **Trade-off:** a talk that states its conclusion first now shows that conclusion on the right, which can differ from the order you hear it. The timeline under the video still shows talk order.

## Matching what you type to talks and topics (the chicken-and-egg problem)

**Status:** Part built (10 Dec): ranking uses abstracts and shows the reason. The rest is in the next entry.

**The problem**
- You type what you work on and what you want to learn. Topics only exist for talks that were parsed, and parsing is a manual, costly choice.
- Before a parse there are no topics to match your text against. After a parse, each talk has only its own concepts.
- Nothing searches the topics of all parsed talks together.

**What exists now**
- **Find talks for me** ranks talks with plain word matching (BM25, `services/lexrank.py`) on the title, the first 400 characters of the description and, for parsed talks, their 10 broadest topics. It needs no parsed talks and no Gemini call, and nothing is stored. It returns at most 6 picks. The reason is the words that matched.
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

## Topic matching uses the parsed talks in the request (decided, not built)

**Status:** Part built (10 Dec): Find talks now ranks with plain word matching, including each parsed talk's 10 broadest topics. Because it is computed on every request, it has no cache and no key to invalidate (the cache-key rule below applies only to a Gemini-based ranker). Not built: Suggest marks on the same topics, and the cap of 150 shared labels. Replaces a first draft the same day (a global pool with a counter, timer and snapshot). The path to it is in `docs/LESSONS.md`.

- **Decision:** a search request already carries the talks the picker is showing, at most 300. The topics to match against are the concepts of the parsed talks among them, read from their stored graphs. Merge labels by spelling (`norm_key`), keep the top 150 by how many talks share the label, and let Gemini match your text to them. There is no global pool, no stored cluster and no counter.
- **Why this is enough:** a parsed talk never changes, because the video does not change. The only thing that changes the topics is a new talk being parsed, and that adds one more stored graph.
- **Cache key:** cached picks are keyed by your text and the ids of the parsed talks in the request. A new parse adds an id, so the key changes and old picks are not reused. Every instance reads the same store, so every instance agrees at once.
- **Rejected: a version counter, a timed cache and a daily snapshot.** All three answer "did anything change?", which the cache key already answers. The daily snapshot also made a search right after your own parse miss the new talk.
- **Rejected for now: stored clusters.** Clusters need embeddings, a similarity threshold, naming, stable ids and migration of saved marks. We do not know yet whether near-duplicate labels hurt enough to pay for that.
- **Controls against too many topics:** the cap of 150, ties broken alphabetically so the order does not shuffle, and a prompt rule to prefer the most specific label ("agent security" over "agent").
- **Tuning:** change the cap or the prompt. Nothing is stored, so nothing needs migrating, and marks stay keyed by label.
- **Cost to watch:** each new parse changes the key, so a repeated search calls Gemini once more. The fast model is cheap. Reads are limited to the parsed talks in the request.
- **A re-parse of a stored talk** (a developer action after a prompt change) is rare. Cached picks refresh the next time the text or the parsed set changes. Clear the cached picks by hand if that matters.
- **If clusters are needed later:** keep an alias table (label to canonical label) first. Only then consider embedding clusters, with these rules: cluster names stay stable once users have marked them, a split copies the old mark to each child tagged "suggested", and a tune is run as a dry run and released on a schedule.
- **Build order:** put concept labels into the talk ranking, then make Suggest marks use the same topics so it works on the Conference page. Look at real use before anything else.

**Lesson from this decision.** The first version had a global pool, a counter, a timer and a snapshot. Three questions would have removed all of it:

- What can actually change? Parsed talks never change. Only the set of parsed talks grows.
- What does the request already carry? The list of talks, so the dependency can sit in the cache key.
- What is the least state that works? None. Add state only after a measured problem.

## Alerts are timed lookups on a one-time parse, not live video

**Status:** Built (6 Dec).

- **Decision:** Gemini reads each talk once, at parse time. While a talk plays, the page asks `/api/proactive/tick` every 2 seconds. The server returns an alert that is within 3 seconds of the current time and has not fired for this viewer. A text call may reword the alert (it waits up to 6 s, then uses the template). The alert is spoken with gemini-3.8-flash-tts.
- **Why:** understanding a video is the same for every viewer and talks are rewatched. Personal parts (your marks, your wording) are lookups, so a live session per viewer would repeat the expensive work.
- **History:** a Gemini Live voice and translation path existed on 5 and 6 Dec through an AI Studio key. It stopped when the prepaid balance ran out, and the Live model returned "not found" on Vertex in three regions. It was removed on 6 Dec.
- **Gave up:** no spoken conversation, and no alert for anything that is not in the saved parse. A Live session would suit a future "ask this talk a question" feature.
- **Known weak spots:** the record of fired alerts is in memory, so an instance restart can repeat an alert. A background tab can throttle the 2-second poll and miss the 3-second window.

## Google is the main store, SQLite is the fallback

**Status:** Built.

- **Decision:** Firestore and Cloud Storage hold the data and the shared limit counters. A local SQLite file is always written and is used when Google storage fails. `/api/health` shows `store` and `store_error`.
- **Why:** shared counters need one place that every Cloud Run instance sees. One cloud also keeps billing and secrets in one place.
- **Removed:** the Cloudflare backend, because nothing used it.
- **Gave up:** the fallback can hide a real failure, so the failure must show in the health route (see "Limits live in settings").

## Every parse path checks the limits before it counts

**Status:** Built (9 Dec).

- **Decision:** `guard.spend("parse")` calls `check_parse` first, so a refused request uses none of the visitor's allowance. The conference scan checks up front for the whole batch. Single video, playlist and conference all end at the same check.
- **Messages:** the refusal says how many talks you picked, how many fit, and when the limit resets.
- **Why:** a refused parse should cost nothing, and the message should tell you what to untick.

## The microphone stops itself

**Status:** Built (9 Dec). Not yet tested in a browser.

- **Decision:** dictation stops after 10 seconds without speech and shows "Stopped listening after 10 s of silence". If the browser ends a silent session first, the box shows "Stopped listening after a pause in speech". Pressing stop, or an error, adds no notice.
- **Why:** continuous dictation would otherwise listen until pressed again, and everything said nearby would become text. Audio goes to the browser's speech service, and our server stores none of it.

## The picker starts with Has video on

**Status:** Built (9 Dec).

- **Decision:** the conference picker opens with **Has video** checked, and **Clear filters** returns to that state. Parsed talks use the same contrast as others.
- **Why:** talks without a video cannot be opened in Single video or parsed, and many AWS talks had no video yet. Showing them first made clicking look broken.
- **Gave up:** counts are lower than the conference's total until you untick the filter. The filter chip shows it is on.

## Unit tests set state through props, not the interface

**Status:** Built (9 Dec).

- **Decision:** the picker takes an optional `initialFilters` prop, and the unit tests pass the filter they need. The Playwright tests still drive the real interface end to end.
- **Why:** clicking a control in every test ties unrelated tests to that control, and it is slower. A prop states the starting state in one line.

## Talk ranking is word matching in Python, with one small Gemini call for related terms

**Status:** Built (10 Dec). Changed on 10 Dec: the first version asked Gemini to pick the talks (git `a946c8b`). The same day it became plain word matching, and then word matching plus query expansion.

- **Decision:** rank talks with BM25 in Python (`backend/services/lexrank.py`). Words come from the title (weight 3), the topics of a parsed talk (2) and the start of the description (1). Filler words (want, learn, build, run, engineer) are dropped, and a light suffix strip lets "chips" meet "chip". A word in more than half the talks is ignored. At most 6 picks.
- **Query expansion:** one small Gemini call per typed text (`profile.expand_interests`) lists related terms for each tool or topic named, for example kafka gives event streaming, message queues and kinesis. A related term counts 0.6 of a typed word. A multi-word term counts only when all its words are in the talk. The reason shows which word it came from: "event streaming (from kafka)".
- **Why not let Gemini rank:** ranking is a minor feature. The ranking itself stays free, instant, testable and the same every time. Gemini is used only for what plain code can't do, which is knowing that two words mean related things. The call is about 760 tokens.
- **What is kept:** the related terms for one text, so a repeat gives the same terms. A failed call is not kept, so the next request tries again. The ranking is not stored.
- **Falls back:** if Gemini is off or fails, only the typed words are used, and nothing breaks.
- **Gave up:** the expansion can add noise. For "AWS" it listed gcp and azure. The weight of 0.6 keeps typed words ahead, and a bad term only matters if a talk contains it.
- **Tried and rejected:** squaring the word weight so rare words dominate. It made a one-word match outrank a match on both "security" and "agents".
- **Checked on real data (10 Dec, the first 300 AWS talks):** a single topic ("Trainium", "security for AI agents", "event streaming") gives sensible picks. The long mixed example now returns Trainium, EKS and event-streaming talks, where word matching alone ranked "data" and "centers" first. This is a spot check by one reader, not an evaluation: there is no labelled set yet.
- **Known gaps:** a pasted playlist whose videos have no description is ranked on titles alone. The suffix strip is crude ("messaging" and "message" do not meet). Related terms come from the model, so they can vary between texts.
- **Next:** build a labelled set of about 20 typed sentences, each written for one known talk, and count how often it lands in the top 6. If synonyms still miss, embed each talk once and rank by closeness.

## Narrate and Translate only work on text the server wrote

**Status:** Built (10 Dec).

- **Decision:** the server signs the text it sends out (alert headline and body, translations, Lang Compare takeaways) with a keyed hash. Narrate and Translate refuse text whose signature does not match, with `text_not_ours`.
- **Why:** anyone can call the routes directly, so a limit that lives only in the page is not a limit. Before this, Translate was a free general text service and Narrate was free speech synthesis that also stored files. See `docs/LLM-PATHS.md`.
- **How it works:** a signature is an HMAC of the text with a key made from `USAGE_SALT`. It needs no stored state and does not expire. The page keeps the signature next to the text and sends both back. Text without a signature is never sent to the server, and the browser's own voice reads it.
- **Also:** the language must be a code (`es`, `zh-CN`), and the session id on Narrate is checked like the others.
- **Gave up:** a caller who has one signed text can replay it. That costs one speech or translation call per request, bounded by the per-address rate. A daily budget and a stored copy of each audio file are the next steps. A changed `USAGE_SALT` makes old signatures fail, and the page falls back to the browser's voice.

## When the text limit is hit, only the description box pauses

**Status:** Built (10 Dec).

- **Decision:** the per-address limit on the text features (Find talks, candidates, Suggest marks) is a count per 5 minutes instead of per minute. The average rate is the same as before (50 per 5 minutes is 10 per minute). A burst, such as one search that sends several batches of talks, no longer trips it.
- **When it still trips:** the page pauses the description box, its mic, its role chips and the buttons it drives, and says how long. Search, filters, grouping and picking talks work as before, because they run in the browser.
- **After the pause:** the talks that were refused are ranked again by themselves. Before this change a refused batch was marked as ranked, so the page showed no matches and no message, and never retried.
- **Setting:** `LIMIT_RATES` accepts `count/minutes` for any name, such as `rank=50/5`. A plain number stays per minute.
- **Gave up:** a longer window means that after a burst a visitor waits longer, up to 5 minutes, before the next request. The daily budgets are the cost protection, not this limit.

## Text that steers a model gets a budget and a fixed shape

**Status:** Built (10 Dec).

- **Decision:** every path where the visitor's typed words reach Gemini has a shared daily budget, and the answer is cut to a fixed shape.
  - **Related terms:** short plain terms tied to typed words (quiet fallback to the typed words).
  - **Suggest marks:** the model answers known or want for listed topics. The reason ("You said: kafka") is made on the server. Past the budget the visitor gets a clear message.
  - **Analogies from your own words:** capped at 400 characters. Past the budget the plain analogy shows.
- **Why:** the typed words can carry instructions, so a free-text answer would let anyone use these routes as a free assistant. A fixed shape leaves nothing useful to take, and the budget caps the cost whoever calls.
- **Gave up:** Suggest marks reasons are plainer than the model's, and a visitor who has used up the day's budget gets no suggestions until 00:00 UTC.
- **Billing:** an account-wide alert already exists (see `docs/DATA.md`).

## One door for every Gemini call

**Status:** Built (10 Dec). Details and the list of purposes: `docs/LLM-PATHS.md`.

- **Decision:** every helper that calls Gemini first asks `guard.gate()`. The gate needs a purpose (set from the request path), a daily ceiling for that purpose and an allowance for the visitor. If any is missing or used up, the helper behaves as if Gemini were unavailable.
- **Why:** we had to add a budget path by path, and each new feature would have needed someone to remember. Now a route that is not in the table cannot call Gemini at all, and the worst case per day is a number we chose.
- **Rejected: a purpose argument on every call.** It would touch every call site and every test stub, and a forgotten argument is the same failure as a forgotten budget. Taking it from the route needs one table.
- **Rejected: counting feature units at the door** (a parse, a compare). The units differ per feature and the door sits below them. The door counts raw calls and the feature budgets keep their messages.
- **Gave up:** quiet degradation when the backstop is hit, and a thread that forgets `usage.carry` loses its Gemini calls. A test covers the carry itself, not every thread that exists.
