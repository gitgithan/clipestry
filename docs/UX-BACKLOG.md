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
- [x] C F5/U: 75-chip wall; AI marks hard to find; show "Covers N things you want" on each ranked talk, all topics behind "See all topics" (phase 1b commit)

## Phase 2: Lang Compare as two warps
- [ ] C F8/D: coverage map as two aligned columns, text ≥ 11 px, threads for shared ideas
- [ ] U: Chinese ideas have no English gloss
- [ ] U: clicking an idea scrolls the players half off screen; keep players in view

## Phase 3: overall look
- [ ] C F9/U/D: map mode node text ~8 px, legend overlaps nodes and the mini player (text-occlusion)
- [ ] D/C F10: Inter for 92-99% of text, glowing shadows (8), nested cards (8), blue/purple background gradients
