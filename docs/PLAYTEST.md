# Clipestry human playtest (about 15 min)

## Setup (GitHub Codespaces)
1. Open the repo in a Codespace (`.devcontainer` installs Python 3.12, Node 22 and deps).
2. Copy `.env.example` to `.env` and add keys if you have them (no keys: fixture mode, badge says "fixture").
3. Run `./tools/playtest.sh`. It builds the frontend, starts uvicorn on 0.0.0.0:8080 and prints the URL.
4. Ports tab: make port 8080 **Public** (the devcontainer already labels it "Clipestry"). Open the printed URL on your laptop or phone. Use headphones.

## Walk-through
Discover -> set chips on a few concepts -> play video -> click graph nodes -> Simulate Next Trigger (x4) -> Diff two concepts -> Copilot/voice -> visual card.

## What only a human can judge (tick or write a note)
- [ ] **Chip cycling clarity**: neutral / known / want is obvious on first sight; one click does what you expect.
- [ ] **Analogy usefulness**: analogies bridge to what you marked known; they help rather than pad.
- [ ] **The 4 chimes**: REINFORCES_KNOWN, UPDATES_PRIOR_BELIEF, WANT_TO_LEARN_HIT, LEGACY_SUPERSEDED are distinct from each other and not annoying after 10 repeats.
- [ ] **Voice**: narration is intelligible, pace and tone fine, no clipping or double audio; fallback speech works.
- [ ] **Alert timing**: alerts fire when the relevant moment plays, not early or late; not too frequent.
- [ ] **Timeline sync**: playhead, tracks and highlighted nodes track the video position.
- [ ] **Node-click seek**: clicking a node jumps the video to the right moment.
- [ ] **Diff readability**: shared foundation, differences and trade-offs scan quickly; graph delta is understandable.
- [ ] Anything confusing, slow (>3 s without feedback), or broken. Note the "live/fixture" badge when it happens.

## Leaving notes
Use the in-app **Playtest note** button. It saves your text plus current state and video time to `data/playtest.jsonl`. Review with `cat data/playtest.jsonl` (or download it from the Codespace). Screenshots for reference: `docs/screenshots/` (regenerate with `cd tools && npm i && npx playwright install chromium && node screenshots.mjs`).
