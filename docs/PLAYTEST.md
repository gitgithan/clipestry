# Clipestry human playtest (about 15 min)

## Setup (GitHub Codespaces)

1. Open the repo in a Codespace (`.devcontainer` installs Python 3.12, Node 22 and deps).
2. Copy `.env.example` to `.env` and add keys if you have them (no keys: fixture mode, badge says "fixture").
3. Run `./tools/playtest.sh`. It builds the frontend, starts uvicorn on 0.0.0.0:8080 and prints the URL.
4. Ports tab: make port 8080 **Public** (the devcontainer already labels it "Clipestry"). Open the printed URL on your laptop or phone. Use headphones.

## Walk-through

Conference: say or type about you (🎤) → Find talks for me → Scan → check the ✓/★ marks on the ranked talks → open a talk → play → ⏭ Next trigger (×4) → Mute voice and dismiss an alert → Explain this in terms I know → M for the map, Esc back → ⇄ Compare → choose a copilot language → Lang Compare: click a shared idea.

## What only a human can judge (tick or write a note)

Copy this list into your notes and tick it there. The boxes stay unticked here because this file is the template for the next playtest; results go in `docs/UX-BACKLOG.md`.

- [ ] **About you**: the mic picks up what you say; the talks picked for you and the suggested marks make sense for what you said.
- [ ] **Chip clarity**: the ✓ and ★ buttons are obvious on first sight; marks tagged **suggested** are easy to spot and fix.
- [ ] **Analogy usefulness**: "In your terms" bridges to your own work or what you marked known; it helps rather than pads.
- [ ] **The 4 chimes**: REINFORCES_KNOWN, UPDATES_PRIOR_BELIEF, WANT_TO_LEARN_HIT, LEGACY_SUPERSEDED are distinct from each other and not annoying after 10 repeats.
- [ ] **Voice**: narration is intelligible, pace and tone fine, no clipping or double audio; fallback speech works.
- [ ] **Alert timing**: alerts fire when the relevant moment plays, not early or late; not too frequent. Waiting alerts ("Next › +N waiting") make sense.
- [ ] **Timeline sync**: the playhead, the Now card and the highlighted map node follow the video position.
- [ ] **Seek**: clicking a timeline thread or a map node jumps the video to the right moment.
- [ ] **Compare readability**: shared foundation, differences and trade-offs scan quickly.
- [ ] **Map mode**: M opens the map without muting or reloading the video; Esc returns.
- [ ] **Lang Compare**: clicking a shared idea jumps both videos to it; the English glosses help.
- [ ] Anything confusing, slow (>3 s without feedback), or broken. Note it if the header says "Showing saved results (live search unavailable)".

## Leaving notes

Screenshots for reference: `docs/screenshots/` (regenerate with `cd tools && npm i && npx playwright install chromium && CLIPESTRY_URL=http://localhost:8080/ node screenshots.mjs`).
