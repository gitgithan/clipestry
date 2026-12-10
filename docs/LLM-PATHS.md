# LLM call paths and how they can be abused

Written on 10 Dec from the code. Each entry says what a visitor controls, what comes back, and what protects it today.
"Budget" means a shared daily counter in Firestore. "Rate" means the per-address, per-minute limit.

**Summary**
- 11 paths call a Gemini model from a route. One more (`conference_agent.py`) is a developer tool with no route.
- **Daily budget today:** parsing, related terms, Lang Compare, Find pairs, Suggest marks and the typed-text analogies.
- **No daily budget:** Translate and Narrate. They accept only server-signed text since 10 Dec, and rate is their only limit. A replayed signed text costs one call each time.
- **Next gaps:** a daily budget for Translate and Narrate, the one-door rule below, and a per-visitor daily cap.

## The paths

### 1. Parse a video (`/api/discover`, `/api/conference/scan`; `services/discovery.py`)
- **Calls:** up to 3 video-reading windows, plus one search-grounded call for lineage.
- **Visitor controls:** which YouTube video (id format is checked).
- **Returns:** a structured graph, stored and shared.
- **Protected by:** shared daily parse budget, per-visitor allowance, an up-front check for batches, rate, stored results never re-run.
- **Risk:** low. Each call is costly, so the budgets are the protection.

### 2. Lang Compare (`/api/compare`; `services/langcompare.py`)
- **Fixed on 10 Dec:** a new pair now counts against a shared daily budget (`LIMIT_COMPARES_PER_DAY`) and is refused with `compare_budget` once it is used. A pair already compared is served from storage and costs nothing. The notes below describe the state before the fix.
- **Calls:** two video reads of up to 1,800 s each, one embedding call, one text call for framing.
- **Visitor controls:** any two video ids and the window.
- **Returns:** aligned ideas, framing and takeaways about the videos.
- **Protected by:** rate. The result is kept per pair.
- **Gap:** no daily budget and no use of the parse budget. Every new pair costs two video reads, and a visitor can make any number of new pairs.
- **Risk:** high (cost).

### 3. Find pairs (`/api/pairs/find`)
- **Fixed on 10 Dec:** a new search now counts against a shared daily budget (`LIMIT_PAIR_SEARCHES_PER_DAY`) and is refused with `pairs_budget` once it is used. A cached search is free. The notes below describe the state before the fix.
- **Calls:** a YouTube search and one search-grounded Gemini call that judges candidates.
- **Visitor controls:** any video id.
- **Protected by:** rate. Kept per video and languages.
- **Gap:** no daily budget.
- **Risk:** medium.

### 4. Translate (`/api/translate`)
- **Fixed on 10 Dec:** it now accepts only text the server signed, and the language must be a code. The notes below describe the state before the fix; the cost per call still has no daily budget.
- **Call:** one text call, "Translate to {lang}. Output only the translation:" followed by the text.
- **Visitor controls:** any text up to 2,000 characters and any language string up to 8 characters.
- **Returns:** whatever the model writes. An instruction inside the text is followed, so this is a general text service.
- **Protected by:** rate only. Not kept, no budget.
- **Risk:** high (open proxy).

### 5. Narrate (`/api/narrate`)
- **Fixed on 10 Dec:** it now accepts only text the server signed, the language must be a code, and the session id is checked. Repeats of the same signed text still make a new speech call and a new stored file, and there is no daily budget. The notes below describe the state before the fix.
- **Calls:** speech synthesis of up to 800 characters. If the language is not English it first runs the Translate call above.
- **Visitor controls:** the text, the language and the session id.
- **Returns:** an audio file stored in Cloud Storage under the visitor's session id, and a link.
- **Protected by:** rate only.
- **Risk:** high (free speech synthesis, the open Translate, and files written to storage).

### 6. Suggest marks (`/api/profile/suggest`)
- **Fixed on 10 Dec:** a new text counts against a shared daily budget (`LIMIT_SUGGESTIONS_PER_DAY`) and is refused with `suggest_budget` once it is used. The model now only answers known or want for topics the caller listed. The reason is made on the server from the words the visitor typed that the topic contains ("You said: kafka"), so no model-written text comes back. The notes below describe the state before the fix.
- **Call:** one text call.
- **Visitor controls:** the typed text (600 characters) and the topic list (up to 150 labels of 160 characters, each with 400 characters of summary).
- **Returns:** per topic a state and a free-text reason of up to 90 characters, up to 40 topics.
- **Protected by:** rate. Kept per text and topic list.
- **Gap:** no daily budget, and the reason is free text the visitor can steer.
- **Risk:** medium.

### 7. Analogies (`/api/analogies`)
- **Fixed on 10 Dec:** the call built from the typed text counts against a shared daily budget (`LIMIT_ANALOGIES_PER_DAY`). Past it, the plain analogy is shown, with no error. The text is capped at 400 characters and the prompt says the viewer text is data. The call that bridges from marked-known ideas uses only stored text, so it has no budget. The notes below describe the state before the fix.
- **Calls:** one embedding call to choose an anchor, and text calls: one for ideas bridged from marked-known ideas, one built from the typed text (up to 600 characters) for up to 8 ideas.
- **Visitor controls:** the typed text, which ideas, the marks. The idea text comes from stored graphs, so they steer the wording but not the subject.
- **Returns:** about two sentences (up to 55 words) per idea.
- **Protected by:** rate. Kept per text, talk and idea.
- **Gap:** no daily budget.
- **Risk:** medium.

### 8. Compare two concepts (`/api/concept/diff`)
- **Call:** one text call about two ideas of a stored talk.
- **Visitor controls:** which two ideas. The number of pairs per talk is finite.
- **Protected by:** rate. Kept per pair.
- **Risk:** low.

### 9. Alert wording (`/api/proactive/tick`; `_enrich`)
- **Call:** one text call per alert, 6 s limit, template fallback.
- **Visitor controls:** the playhead, the marks and a browser-chosen viewer id. A new viewer id fires the same alert again.
- **Returns:** a sentence built from stored ideas. Free text cannot steer it.
- **Protected by:** rate. The wording is kept after the first call.
- **Risk:** low.

### 10. Related terms for talk search (`/api/catalog/rank`, `/api/conference/candidates`)
- **Call:** one small text call.
- **Visitor controls:** the typed text.
- **Returns:** short plain terms, each tied to a word the visitor typed. Anything else the model writes is dropped.
- **Protected by:** daily budget (added 10 Dec), rate, kept per set of content words. Past the budget, search uses only the typed words.
- **Risk:** low.

### 11. Embeddings (analogy anchors, Lang Compare alignment)
- **Visitor controls:** nothing directly. The text comes from stored graphs and compare results.
- **Risk:** low.

## Proposal: one door, one rule (not built)

**Rule:** no Gemini call without a purpose and a budget for that purpose.

1. **One door.** All calls already go through `services/gemini_media.py`. Its functions get a required `purpose` argument (`parse`, `compare`, `pairs`, `translate`, `narrate`, `suggest`, `analogy`, `diff`, `wording`, `terms`). A call without a known purpose raises, so a new call cannot skip the rule.
2. **One budget table in settings,** like the rate table: one daily number per purpose in `LIMIT_GEMINI_DAILY`, every name required, no defaults. A refused start tells you which name is missing.
3. **Count only real calls.** The door counts when it is about to call Gemini. Stored results never reach it, so repeats stay free.
4. **One exhaustion behaviour per purpose, written in one place:**
   - **Refuse with a clear message:** parse, compare, pairs, suggest. The visitor needs to know why nothing came back.
   - **Fall back quietly:** terms (typed words only), wording (template text), translate (the original text), narrate (the browser's own voice, which the page already has), analogy (the template analogy).
5. **A per-visitor daily cap** across all purposes, using the same pseudonym and address hash as the parse allowance, so one visitor cannot use the whole shared budget.
6. **Stop sending text the server already wrote.** Translate and Narrate take text from the client today. They should take a reference (the talk, the alert or concept, and which field) and the server looks up its own text. Then neither can be used as an open service. This needs a small change in the page.
7. **Say in the prompt that the viewer text is data,** and keep outputs structured where we can. Free-text outputs (analogies, suggest reasons) stay short and are shown only to the person who typed.
8. **Record the purpose** on every call in the usage log, and add a daily-calls-by-purpose view, so an unusual day shows up.

**What it gives up:** a feature that runs out of its budget gets worse for the rest of the day, and the numbers have to be chosen and revisited.

**Build order, by risk:** Translate and Narrate (item 6, done 10 Dec), then Lang Compare and Find pairs (budgets, done 10 Dec), then Suggest marks and Analogies (done 10 Dec), then the door itself (items 1 to 4), then the per-visitor cap.
