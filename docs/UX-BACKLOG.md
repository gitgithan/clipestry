# UX backlog from the 2026-12-06 review

Sources: **U** = fresh-user subagent, **D** = Impeccable detector (5 app states), **C** = design critique (F-numbers).
Each item is ticked with the commit that fixed it. Phases: 0 = fixes in the current look, 1 = timeline, lanes and alert slot, 1b = marks on each talk, 2 = Lang Compare as two warps, 3 = overall look.

## Phase 0: fixes in the current look

- [x] U: Single video dropdown misses scanned talks and lists ones never scanned; shows "Choose a parsed video…" while a talk is loaded (cause: `/api/sessions` reads only the server's local SQLite, not Firestore) (fbf5a8c)
- [x] U: CEO keynote 58 min in Conference vs 2:28:09 in the player (cause: Conference shows the parse's duration, and the parse covered only the first 58 min); show the real length and how much the ideas cover (fbf5a8c, c678868)
- [x] U: "Already parsed (free)" silently unticks your best picks; make it an explicit choice when picks need parsing (fbf5a8c)
- [x] U: After Scan, step 3 and 4 land below the fold; scroll to them (fbf5a8c)
- [x] U: 6 talks ticked as "★ recommended" before you've said anything; say why (keynotes by default) (fbf5a8c)
- [x] U: "score 22" unexplained; ranked cards with "0 … score 0" say nothing (fbf5a8c)
- [x] U/C F4: ★ means "recommended", "want" and "parsed"; keep ★ for "want" only (drop it from the talk dropdown and the "for you" badge) (fbf5a8c)
- [x] U: "AI" tag reads as a topic about AI; D: AI tag is 10 px and 3.3:1 contrast (fbf5a8c)
- [x] U: "🔊 Voice" shows a state, not the action; "■ Stop" could mean the video (fbf5a8c)
- [x] U: After × on the only alert, the copilot says "No alerts yet" (fbf5a8c)
- [x] U/C F14: Compare table has no column headers; result opens below the fold (fbf5a8c)
- [x] U/C F7: Lang Compare labels: "seed", "manually checked candidate", "404K", "duration differs 14.2x", "30% sure" next to "verified"; "Offline: showing saved results" (fbf5a8c)
- [x] U: the English talk box in Lang Compare looks like a picker but isn't (fbf5a8c)
- [x] U: unexplained words: "trigger", "Familiar ground", "Legacy superseded", "Follow", "Clear (1)", "line label = how similar" (fbf5a8c)
- [x] U: second ⏭ Next trigger did not update "Now discussing" (check; may be the black test video) (b3528aa, 761c53c: real bug, not the test video: the player's poll overwrote the jump target with the old time, so a trigger could repeat)
- [x] D: tiny text (10-10.5 px) in Conference, Lang Compare and the rail; 11 px floor everywhere outside the maps (fbf5a8c)
- [x] D: lines of ~157 characters in explainer paragraphs; cap the measure (fbf5a8c)
- [x] D: stragglers ("21m", "min" alone on a line) in ranked talk cards (fbf5a8c)
- [x] D: side-tab left borders on timeline chips (keep the alert cards' trigger colour) (fbf5a8c)
- [x] U: "How this talk was chosen · match 90%" toggle easy to miss (minor) (fbf5a8c)

## Phase 1: timeline, trigger lanes, alert slot

- [x] C F1/F2/F12: fixed alert slot below the Now card, "+N next" queue, time-ordered history; shows what is being spoken (1924ca3: muted alerts wait for Next)
- [x] C F3/U: timeline topic chips truncated to "C..", "P.." (1924ca3: one topic thread, full name above it; woven look chosen on the canvas, T3)
- [x] U: "Where it came from" and "what it replaces" sit far below the video (1924ca3: Before → Now and a From line in the Now card)
- [x] Mini map shrinks to a row to make room (1924ca3)

## Phase 1b: marks on each talk

- [x] C F5/U: 75-chip wall; AI marks hard to find; show "Covers N things you want" on each ranked talk, all topics behind "See all topics" (f9a3261)

## Phase 2: Lang Compare as two warps

- [x] C F8/D: coverage map as two aligned columns, text ≥ 11 px, threads for shared ideas (b56d57b, 2861bb2)
- [x] U: Chinese ideas have no English gloss (b56d57b)
- [x] U: clicking an idea scrolls the players half off screen; keep players in view (b56d57b: players stick to the top)

## Phase 3: overall look

- [x] C F9/U/D: map mode node text ~8 px, legend overlaps nodes and the mini player (text-occlusion) (361fcdf, 7c62c92)
- [x] D/C F10: Inter for 92-99% of text, glowing shadows (8), nested cards (8), blue/purple background gradients (34ee257, 7c62c92: loom look from canvas T3; map nodes stay boxes)

## Phase 1 review (fresh user, 2026-12-06)

- [x] "Now discussing" followed the voice, not the video (d111c67)
- [x] Old alert stayed in the slot after a jump; two "Next" buttons disagreed (d111c67)
- [x] "Clear all (N)" counted waiting alerts (d111c67)
- [x] Video and timeline did not fit at 1440x900 (d111c67)
- [x] Clipped text with no way to read it (d111c67: full text on hover)
- [x] Builds on / Leads to read backwards (d111c67: by talk order)
Found in this review after d111c67; done after the frontend refactor merged.

- [x] First ⏭ Next trigger right after loading sometimes does nothing (e34f453: a jump sent before the player is ready is queued and sent from onReady)
- [x] ‹ › in the Now card move the video (e34f453: they browse only, leaving Follow off)
- [x] No spinner while "Finding a bridge from what you know…" (e34f453: a spinner in both, which stops under prefers-reduced-motion)

## Colour instead of words (2026-12-06)

Decided: show meaning with colour plus a second cue (icon, shape or strike-through) and a legend, with the full words on hover, so the page carries less text and still works for colour-blind viewers. To do after the frontend refactor (`refactor-frontend`) merges, because it rewrites these components.

- [x] Conference ranked cards: "Covers 7 things you want, 3 you know" becomes coloured counts "★ 7 · ✓ 3"; suggested marks get a dashed outline instead of the word "suggested", explained in a legend (e8c3830)
- [x] Now card: Before → Now as one line, ~~old name~~ in the superseded red → new name, instead of two boxed labels (e8c3830)
- [x] Alert slot: drop the written trigger name ("⚠ LEGACY SUPERSEDED"); keep the icon, time and status, full name on hover; the timeline is the legend (e8c3830)
- [x] Map: drop the CONCEPT / TECHNIQUE / SERVICE words on nodes (the icon stays, explained in the map legend); supersedes badges become a red struck-through name (e8c3830)
- [x] Lang Compare candidates: "90% likely the same event" as a short confidence bar; reasons on hover (e8c3830)
- [x] Lang Compare case studies: the word "SHARED" becomes the green "in both" colour (e8c3830)
- [x] Timeline legend: the grey description under each trigger name moves to hover (e8c3830)

## After the refactor merge

- [x] Lang Compare: `langcompare._length_of` and `yt_search` fetch YouTube without the consent cookie and SSRF check, so the English length is likely missing on Cloud Run and recaps are not labelled by length; use `discovery._get`

## Final quality pass (2026-12-06)

Detector on the live site before: conference 1, single 1, map 3, sources 1, lang 3 (the earlier totals 2/3/12/3/9 had already dropped after the colour-coding work). Accepted hits: repeating-stripes weave texture, map node boxes ("nested cards"), Lang Compare warps SVG.

- [x] Language switch: going back to English cleared the on-screen translations but not the copy used for speech, so a replay or an unmute could be spoken in the old language; `transRef` is now cleared and speech ignores it when the language is English; unit test `useAlertSlot.test.ts` (5ce0d2d)
- [x] Detector: Lang Compare notes list and Concept Diff tradeoffs list ran past 80 characters; capped at 70ch (5ce0d2d)
- [x] Review: Conference card counts showed "★ 0" when nothing was wanted; zero counts are now left out (5ce0d2d)
- [ ] Review: "No confident matches" on suggest. Not a bug: the live `/api/profile/suggest` returns marks for a specific description; vague input legitimately yields none. Left as is
- [ ] Review: alert header is icon-only with the name on hover; kept by design (the timeline is the legend and the empty-state help lists the icons)
- [ ] Review: Before and Now are truncated; the full text is on hover (`title`) already; kept
- [ ] Review: `POST /api/pairs/find` 422 in the console on load is the intended availability probe (`probeCompare`); kept
- [ ] Review (open): map legend overlaps nodes, node icons are small, and edge kinds lean on colour (dashes differ); needs a map layout pass
- [ ] Review (open): single-video timeline does not mark the analysed range when only the first minutes were analysed
- [x] "Stop voice" was shown while idle; now disabled unless something is speaking or waiting (28aed90)
- [x] Review: Lang Compare now shows pairs already found, with "Compared before" on saved comparisons (read-only `GET /api/pairs/known`)
- [ ] Review (open): "Explain this" has no loading state
- [ ] Review (not verified): confidence bar, green "in both", dashed marks need a real pair and a matching suggest result; the e2e and unit tests cover them
- [x] Test coverage added (28aed90): SourcesPanel (links, empty, jump), Compare two ideas (loading, error, result, unavailable), Lang Compare density bars (中文 / 日本語 labels), framing, takeaways, Narrate (server audio, browser voice, idle), Conference very-long-video warning, Stop voice idle/active, Lang Compare with a player that never loads (e2e)

## Error messages (decided)

Every failure says three things in plain words: what did not happen, why, and what to do next (and whether anything was used, only when that is certain). No screen shows a bare status code. The server sends `{code, message}`; the UI wraps it with `explain()`. A failed talk shows its reason under its row (`parseFailReason`), not in a hover.
