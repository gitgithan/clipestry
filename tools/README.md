# tools/

Developer scripts. None of them run inside the deployed app, and nobody triggers them from the UI. Run them from the repo root.

| Script | What it is for |
|---|---|
| `screenshots.mjs` | Takes the README screenshots from the real app |
| `playtest.sh` | Starts the app for a manual playtest (see `docs/PLAYTEST.md`) |
| `cs.sh` | Runs heavy work (test suites, browsers, the explorer) in the GitHub Codespace instead of the laptop; never copies `.env` |
| `sitemap_probe.py` | Live check: can we find each conference edition's sitemap? |
| `explorer_probe.py` | Live check: what the explorer (`backend/services/conference_agent.py`) finds on each edition |
| `render_catalog.mjs` | The explorer's browser helper: loads a public catalog page and saves the JSON the page itself fetches |
| `live_check.py` | Tests the real service and Firestore (feedback, playlist records, counters) with marked test records that it removes afterwards |
| `dev_link.sh` | Prints the one-time link that marks your browser as the developer (cost is tagged `developer`; your parses do not use visitors' limits) |
| `feedback.py` | Prints what visitors asked for and the conference requests (read-only) |
| `seed_playlists.py` | Builds a conference catalog from official YouTube playlists (needs `YOUTUBE_API_KEY` in `.env`) |
| `seed_conference.py` | Builds a catalog from an explorer result; merges runs and never shrinks a list |

The shipped catalogs in `fixtures/conferences/` are the output of the seed scripts. Secrets live only in `.env` (git-ignored) and in the service's settings, never in these files.
