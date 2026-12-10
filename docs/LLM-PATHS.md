# LLM call paths and how they can be abused

Written on 10 Dec from the code. Each entry says what a visitor controls, what comes back, and what protects it today.
"Budget" means a shared daily counter in Firestore. "Rate" means the per-address, per-minute limit.

**Summary**
- 11 paths call a Gemini model from a route. One more (`conference_agent.py`) is a developer tool with no route.
- **Every path now has a daily ceiling,** through the one door (below), and parsing, related terms, Lang Compare, Find pairs, Suggest marks and the typed-text analogies also have their own clear-message budgets.
- **Translate and Narrate** accept only server-signed text since 10 Dec, and their daily ceiling is the door's.
- **Per visitor:** one daily allowance of calls across all purposes.
- **Open:** an alert on refused calls, and real traffic to tune the numbers.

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

## The one door (built 10 Dec)

**Rule:** no Gemini call without a purpose, a daily ceiling for that purpose, and a daily allowance for the visitor.

- **Where:** `guard.gate()`, called first thing by each helper in `services/gemini_media.py` (`generate`, `generate_json`, `generate_text`, `embed`, `tts`). A new call site cannot skip it.
- **The purpose comes from the route,** not from the call site. The middleware sets it from the request path (`guard._PURPOSE_BY_PATH`). A route that is not in that table has no purpose, and its Gemini calls are refused.
- **Purposes:** `parse`, `compare`, `pairs`, `suggest`, `analogy`, `terms`, `wording`, `diff`, `translate`, `narrate`. Each has a daily ceiling in calls, from `LIMIT_GEMINI_CALLS` (every name required, no defaults).
- **Per visitor:** `LIMIT_GEMINI_CALLS_PER_VISITOR_PER_DAY` caps one visitor's calls across all purposes, counted on the browser's pseudonym and the address hash.
- **When the door says no:** the helper returns what it returns when Gemini is unavailable, so every feature already has a fallback (template text, the original text, the browser's voice, typed words only). Each refusal is logged as `gemini_refused` with the purpose and the reason (no purpose, daily ceiling, visitor allowance).
- **Two layers:** the feature budgets above count what a visitor understands (a parse, a compare) and give a clear message. The door counts every Gemini call and is the backstop under them. The stricter one wins.
- **Exempt:** developer requests (still logged and tagged) and developer tools (`CLIPESTRY_TOOL=1`).
- **Translate and Narrate budgets** are their door ceilings. Past them the page shows the original text and the browser's own voice.
- **Background threads must carry the request's identity.** A thread pool does not pass it on, and a call without a purpose is refused. Use `usage.carry(fn)` when submitting work. Three places did not and were fixed: the Lang Compare profiles, the alert wording and the video windows of a parse. This also gives those calls their route in the usage log (before, they showed as a blank "background job").
- **Gave up:** a denial is quiet, so a visitor past their own allowance sees features get plainer without being told why. The allowance is set high so normal use never reaches it.
- **Still open:** no alert on `gemini_refused` yet, and the ceilings are guesses until there is traffic. A replayed signed text still costs one call each time, now counted against the ceiling.
