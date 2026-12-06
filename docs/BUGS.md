# Bugs we hit, and how they were fixed

Newest first within each area. "Capture" means the demo-video and README screenshot scripts (Playwright), not the app.

## App

| Bug | What we saw | How we diagnosed it | Fix | How we prevent it |
|---|---|---|---|---|
| Alerts too long to listen to | Each alert spoke a headline plus one or two sentences (11-15 s each), so the demo spent about 40 s on three alerts | Timed the spoken clips; the voice read `headline. body` | The copilot speaks only the headline; the body stays as text on the card (`App.tsx`, also for ▶ replay) | Keep spoken text to one sentence; detail belongs on screen |
| Lang Compare didn't say what it compares | The language buttons alone did not make clear the other video is always compared with the English talk | User review | Header reads **EN talk ⇄ a version in [中文/日本語]**, one-line explanation above, button says **⇄ Compare with the English talk** | Name both sides of any comparison in the control itself |
| Simultaneous seek not visible | Clicking an idea in the coverage map jumps both videos, but the map sat below summaries and density, off screen from the players | Screenshot at 1600x900: players and map never in view together | Coverage map moved directly under the players; players capped at 1100 px wide, so both fit on one screen | Put a control next to what it changes |
| "OTHER ONLY" and "ALT" labels | Coverage map nodes said OTHER ONLY while the legend said ZH only; density bars said ALT | Read the node and bar components: hard-coded strings | Labels use the language code (ZH, JA) | Derive labels from data, not placeholders |
| Next trigger repeated an alert | After ⏭ Next trigger, normal playback fired the same alert again when it reached that moment | The simulated trigger did not mark the alert as fired for this viewer | Next trigger marks the alert as fired (`graph_diff_agent.py`) | One "fired" set per viewer session, used by every path that fires |
| M clashed with YouTube mute | Pressing M (map mode) also muted the video | YouTube's own keyboard shortcuts were active in the iframe | `disablekb: 1` in the player vars | Check embedded players' own shortcuts before adding keys |
| Shared marks between viewers | One viewer's ✓/★ marks changed what other viewers heard | Marks were stored server-side per talk (`user_knowledge`, kv `conference:knowledge`) | Marks, about-you text and voice session are per browser (localStorage) and sent with each request; old Firestore data deleted | Nothing personal is stored server-side |
| Slow deploys | Deploys were slow | The image carried the Omni card pipeline (Pillow, ffmpeg) | Removed Omni cards, Pillow and ffmpeg; deploys now take about 50 s | Keep heavy native dependencies out of the serving image |

## Capture (demo video and README screenshots)

| Bug | What we saw | How we diagnosed it | Fix | How we prevent it |
|---|---|---|---|---|
| README shots with no marks | Single video shots said "Your topics: 0 ✓ 0 ★", the topics panel was open, and the Your topics crop showed only the header row | Marks were seeded right after `goto`, before the app loaded; the app's first save overwrote them with `{}`. The panel auto-opens with no marks, so the tool's "open" click closed it | Wait for the app to load before seeding; open the panel only if closed; fail if marks did not carry over | The tool throws instead of saving a wrong shot; look at every shot after retaking |
| Screenshot run hung for minutes | The full README run stalled after the Your topics shot with no output | Step logs showed it stopped at the video brightness check: an element screenshot of the YouTube iframe never returns in full Chromium | Page clip of the iframe's bounding box with a 15 s timeout | Default 60 s timeout on every page, step logs, and probe a new step in a tiny script before the full run |
| Page closed mid-run | "Target page, context or browser has been closed" after ⏭ Next trigger | A crash handler plus the difference from the demo capture: the screenshot tool left the Live voice WebSocket open, and the page died once alerts started speaking | Block the Live socket in the screenshot tool, as the capture already does | `page.on('crash')` logging in every capture script |
| ✓ clicks silently missed | Hand-marked ✓ topics never showed in the Conference shot | `getByRole('button', { name: 'I know this' })` found nothing: the button's accessible name is "✓", the text is only its title | Select by `button[title="I know this"]` | Avoid `.catch(() => {})` on clicks that matter |
| One Lang Compare player stuck | After clicking a shared idea, one of the two videos stayed black at 0:00 (readyState 0), a different one each run; clicking again or calling `play()` did not help | 17-second probe scripts, one question each: logged each iframe's readyState, currentTime and player mode. The player says "playing" but never loads; waiting 3 s, 8 s or 15 s before the click made no reliable difference (random). Once both players have loaded, every later jump works | The tool clicks a shared idea, checks both players moved, and on failure retries in a fresh browser context (a reload in the same context kept failing) | Check that video really plays before a shot or recording, and retry fresh. Not seen in a normal browser; recheck there if users report it |
| Language button matched twice | `getByRole('button', { name: '中文' })` failed in strict mode after the Find button became "Find 中文 versions" | Playwright error listed both buttons | `exact: true` | Use exact names for short labels |
| YouTube froze after a seek | Black video or a frozen frame in the recording; `readyState` 1 after seeking | Logged the iframe's video state; the headless shell Chromium stalls YouTube after seeks | Full Chromium (`channel: 'chromium'`), seek before play, a stall monitor, and `recseg.sh` re-records a segment with more than 5 stalled seconds | Every capture uses full Chromium and checks the video clock moves |
| Single video never started | With the iframe made click-through (to hide YouTube's hover controls), segment B's video did not start | Clock never moved in the ensure-playing loop | Start B with a seek on a timeline lane | Start playback through the app's own controls |
| Rate limited when recording in parallel | 429 on the talk ranking call | Five segments ran at once from one IP | Record segments one after another | Run captures sequentially |
| Translations bypassed the pin | Alerts translated differently from the harvested wording | Translation went through the Live WebSocket, not `/api/translate` | The capture blocks the Live socket, so translation uses the pinned `/api/translate` | Block any path that would make the recording differ from the harvest |
| Waited for the wrong Chinese text | The wait for translated text passed immediately | The selector matched the 中文 option in the language dropdown | Count completed translation calls instead | Wait on network results, not page text, where text can appear elsewhere |
| Analogy appeared too early | The analogy showed before the beat that introduces it | Clicking a topic chip also fetched the analogy | Scrub an empty timeline lane instead | Script each beat to trigger only what it narrates |
| Ranked picks included new talks | The demo's "Find talks for me" picked talks that are not parsed yet; scanning them would parse (cost and prod writes) | The talk list changed since the script was written | Switch to "Already parsed (free)" and check "0 new to parse" before Scan; narration changed to match | Capture and screenshot scripts stop if Scan would parse anything |
| Blank screen at the start of Lang Compare | About 10 s of "Searching…" at the start of segment E | The pair search runs live | Run the search before the recording clock starts | Do slow, non-visual setup before T0 |
| Silent gap in segment D | About 4 s with no narration at 2:54 | `silencedetect` on the final mix | Narration split so the Compare result has its own line (in the v3 re-record) | Run `silencedetect` on every assembled cut |
| Element screenshot timed out | `locator.screenshot` timed out on the Your topics panel | Element kept re-rendering | Screenshot a page clip from the bounding box | Prefer page clips for live panels |

## Lessons

- **Probe first:** put each risky step (a new selector, a video seek, a screenshot of an iframe) in a script that runs in under a minute, before running a 10-minute pipeline.
- **Never wait silently:** every page gets a default timeout, step logs and a crash handler; check long runs after a few minutes.
- **Make wrong output fail:** throw when state is wrong (no marks, video not playing, would parse new talks) rather than saving a misleading shot.
- **Same bug, two tools:** the README screenshot tool and the demo capture hit the same problems (YouTube stalls, Live socket, seeding). Fix both, or share the helpers.

## Data safety

| Risk | What could happen | Prevention |
|---|---|---|
| Local backend shares Firestore with prod | A test parse or discover writes real data | Never POST a valid parse or discover in tests; capture scripts only scan already-parsed talks and stub playback ticks |
| Stale data after a design change | Unused collections linger and confuse later reads | Delete them once nothing reads them (done for `user_knowledge` and `conference:knowledge`) |
