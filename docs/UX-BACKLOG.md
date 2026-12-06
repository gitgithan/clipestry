# UX backlog from the 2026-12-06 review

Sources: **U** = fresh-user subagent, **D** = Impeccable detector (5 app states), **C** = design critique (F-numbers).
Each item is ticked with the commit that fixed it. Phases: 0 = fixes in the current look, 1 = timeline, lanes and alert slot, 1b = marks on each talk, 2 = Lang Compare as two warps, 3 = overall look.

## Phase 0: fixes in the current look
- [ ] U: Single video dropdown misses scanned talks and lists ones never scanned; shows "Choose a parsed video…" while a talk is loaded (cause: `/api/sessions` reads only the server's local SQLite, not Firestore)
- [ ] U: CEO keynote 58 min in Conference vs 2:28:09 in the player (cause: Conference shows the parse's duration, and the parse covered only the first 58 min); show the real length and how much the ideas cover
- [ ] U: "Already parsed (free)" silently unticks your best picks; make it an explicit choice when picks need parsing
- [ ] U: After Scan, step 3 and 4 land below the fold; scroll to them
- [ ] U: 6 talks ticked as "★ recommended" before you've said anything; say why (keynotes by default)
- [ ] U: "score 22" unexplained; ranked cards with "0 … score 0" say nothing
- [ ] U/C F4: ★ means "recommended", "want" and "parsed"; keep ★ for "want" only (drop it from the talk dropdown and the "for you" badge)
- [ ] U: "AI" tag reads as a topic about AI; D: AI tag is 10 px and 3.3:1 contrast
- [ ] U: "🔊 Voice" shows a state, not the action; "■ Stop" could mean the video
- [ ] U: After × on the only alert, the copilot says "No alerts yet"
- [ ] U/C F14: Compare table has no column headers; result opens below the fold
- [ ] U/C F7: Lang Compare labels: "seed", "manually checked candidate", "404K", "duration differs 14.2x", "30% sure" next to "verified"; "Offline: showing saved results"
- [ ] U: the English talk box in Lang Compare looks like a picker but isn't
- [ ] U: unexplained words: "trigger", "Familiar ground", "Legacy superseded", "Follow", "Clear (1)", "line label = how similar"
- [ ] U: second ⏭ Next trigger did not update "Now discussing" (check; may be the black test video)
- [ ] D: tiny text (10-10.5 px) in Conference, Lang Compare and the rail; 11 px floor everywhere outside the maps
- [ ] D: lines of ~157 characters in explainer paragraphs; cap the measure
- [ ] D: stragglers ("21m", "min" alone on a line) in ranked talk cards
- [ ] D: side-tab left borders on timeline chips (keep the alert cards' trigger colour)
- [ ] U: "How this talk was chosen · match 90%" toggle easy to miss (minor)

## Phase 1: timeline, trigger lanes, alert slot
- [ ] C F1/F2/F12: fixed alert slot below the Now card, "+N next" queue, time-ordered history; shows what is being spoken
- [ ] C F3/U: timeline topic chips truncated to "C..", "P.."
- [ ] U: "Where it came from" and "what it replaces" sit far below the video
- [ ] Mini map shrinks to a row to make room

## Phase 1b: marks on each talk
- [ ] C F5/U: 75-chip wall; AI marks hard to find; show "Covers N things you want" on each ranked talk, all topics behind "See all topics"

## Phase 2: Lang Compare as two warps
- [ ] C F8/D: coverage map as two aligned columns, text ≥ 11 px, threads for shared ideas
- [ ] U: Chinese ideas have no English gloss
- [ ] U: clicking an idea scrolls the players half off screen; keep players in view

## Phase 3: overall look
- [ ] C F9/U/D: map mode node text ~8 px, legend overlaps nodes and the mini player (text-occlusion)
- [ ] D/C F10: Inter for 92-99% of text, glowing shadows (8), nested cards (8), blue/purple background gradients
