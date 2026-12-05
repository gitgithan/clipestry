# Clipestry human playtest (about 15 min)

## Setup (GitHub Codespaces)
1. Open the repo in a Codespace (`.devcontainer` installs Python 3.12, Node 22 and deps).
2. Copy `.env.example` to `.env` and add keys if you have them (no keys: fixture mode, badge says "fixture").
3. Run `./tools/playtest.sh`. It builds the frontend, starts uvicorn on 0.0.0.0:8080 and prints the URL.
4. Ports tab: make port 8080 **Public** (the devcontainer already labels it "Clipestry"). Open the printed URL on your laptop or phone. Use headphones.

## Walk-through
Conference: say or type about you (🎤) -> Find talks for me -> Scan -> check the suggested ✓/★ marks -> open a talk -> play -> Next trigger (x4) -> Explain this in terms I know -> M for the map, Esc back -> Compare with another idea -> choose a copilot language.

## What only a human can judge (tick or write a note)
- [ ] **About you**: the mic picks up what you say; the talks picked for you and the suggested marks make sense for what you said.
- [ ] **Chip clarity**: the ✓ and ★ buttons are obvious on first sight; AI-tagged marks are easy to spot and fix.
- [ ] **Analogy usefulness**: "In your terms" bridges to your own work or what you marked known; it helps rather than pads.
- [ ] **The 4 chimes**: REINFORCES_KNOWN, UPDATES_PRIOR_BELIEF, WANT_TO_LEARN_HIT, LEGACY_SUPERSEDED are distinct from each other and not annoying after 10 repeats.
- [ ] **Voice**: narration is intelligible, pace and tone fine, no clipping or double audio; fallback speech works.
- [ ] **Alert timing**: alerts fire when the relevant moment plays, not early or late; not too frequent.
- [ ] **Timeline sync**: playhead, tracks and highlighted nodes track the video position.
- [ ] **Node-click seek**: clicking a node jumps the video to the right moment.
- [ ] **Compare readability**: shared foundation, differences and trade-offs scan quickly.
- [ ] **Map mode**: M opens the map without muting or reloading the video; Esc returns.
- [ ] Anything confusing, slow (>3 s without feedback), or broken. Note it if the header says "Offline: showing saved results".

## Leaving notes
Screenshots for reference: `docs/screenshots/` (regenerate with `cd tools && npm i && npx playwright install chromium && CLIPESTRY_URL=http://localhost:8080/ node screenshots.mjs`).
