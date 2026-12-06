# Loading versus parsing

The central design rule for everything a visitor pastes: **loading a conference is comprehensive and cheap; parsing a talk is expensive and is always a manual choice.** Keeping them apart removes a whole class of problems (a "completely parsed" conference is not a goal, and no limit should be able to make a list look short).

## The two steps

| | Loading | Parsing |
|---|---|---|
| What it is | Finding every talk and what we know about it: title, speakers, track, level, description, length | Gemini watching a video and extracting its ideas, sources and timeline |
| Cost | A few YouTube quota units (1 per 50 videos), or nothing for a shipped catalog | Gemini tokens: the real money |
| Who decides | Automatic when a visitor pastes a link or opens a conference | **The visitor, one talk at a time**, in the picker's tray |
| Should be | **Complete.** Never silently cut short | **Bounded.** A daily budget and a per-scan cap |
| Result is stored | Per video (and a short-lived list of a playlist's ids) | Per video, kept for ever, shared by everyone |
| Never done | Crawling arbitrary pages | Parsing a whole channel, playlist or conference in one go |

A visitor can browse, filter, group and rank every talk of a conference without a single parse. Parsing is what they pay for with attention, and what we pay for with Gemini, and it only happens for talks they picked.

## The three inputs

| Input | Loading | Parsing |
|---|---|---|
| Conference website | Matched to a shipped catalog by address; never crawled by visitors. The developer seeds catalogs (site metadata joined with YouTube videos) | The talks the visitor selects |
| YouTube playlist | Every video, paged through the YouTube Data API | The talks the visitor selects |
| Single video | The one video | That video |

## Data model: the video is the unit

- **Video record** (durable, shared): id, title, length, description, publish date. Written when learned. The same video reached through a conference, a playlist or a single paste is one record.
- **Parsed graph** (durable, shared): keyed by video id only. A talk parsed through one input is recognised as parsed in every other. This is tested (`test_a_parsed_video_is_recognised_whichever_way_it_comes_back`).
- **Playlist list** (a cache, not a source of truth): the ordered video ids of a pasted playlist, with an expiry, so a revisit does not spend YouTube quota again. Losing it costs one re-read.
- **Conference catalog** (shipped): site metadata (track, level, speakers, abstract) joined to videos by session code, then title. Talks without a video yet are listed but cannot be parsed.
- **Nothing about a visitor is stored.** Marks, the about-me text and selections stay in the browser.

## Limits, by step

Loading and parsing have separate budgets, so using one never starves the other.

- **Loading:** a per-visitor daily allowance of new playlists (stored ones are free), a service-wide daily YouTube budget, a high safety ceiling on talks per playlist, and a day's memory of unreadable links. Strikes for pastes that are not public web addresses pause pasting for a day.
- **Parsing:** a service-wide daily budget of new parses and a per-scan cap. Already-parsed talks are always free.
- All values are settings (`LIMIT_*` in the git-ignored `.env`, copied to the service by `deploy.sh`); see the abuse controls in `docs/DATA.md`.

## Topics without parsing

Parsing is not needed to see what a conference is about.

- Embed each talk's title and description with the cheap embedding model, cluster the talks, and name the clusters with one Gemini call. Store the result per catalog.
- The picker offers it as a "Topic (auto)" grouping and filter, next to the site's own tracks and levels.
- Cost is a small, one-off charge per catalog, not per visitor.

## UX rules that follow

1. The list a visitor sees is never shorter than the source. If it is incomplete, it says why and how to get the rest.
2. The tray separates "already parsed (free)" from "new (uses today's parses)", and says how many parses remain today and when that resets.
3. A talk with no video yet is shown, with its abstract, but cannot be selected.
4. Stopping a parse because a budget ran out never loses the visitor's selection.

## Status

| Part | State |
|---|---|
| Parsed recognition across the three inputs | Built and tested |
| Loading and parsing as separate budgets | Built (YouTube units and parses are separate counters) |
| Playlist loading capped at a fixed number of talks | **Wrong for this design**: to become comprehensive paging with a high ceiling |
| Playlist stored as one long-lived record | **To change**: video records durable, playlist list an expiring cache (a record of several thousand talks also nears Firestore's 1 MB document limit) |
| YouTube descriptions in playlist catalogs | Not built |
| Topic (auto) grouping | Not built |
| AWS re:Invent 2026 listing (2,046 of 2,971 talks) | The browser stops loading more at the same count with or without a time limit; being diagnosed |
| Cloud Next 2026 site metadata (levels and so on) | Not built |
| Budget and reset time shown in the tray | Not built |

## Build order

1. Comprehensive playlist loading with paging; video records durable, playlist list an expiring cache.
2. YouTube descriptions loaded with each video.
3. Topic (auto) grouping.
4. Budget and reset time in the tray.

## Update

Implemented: separate loading and parsing budgets, up-front refusal of playlists that cannot load whole, the tray message with the reset time when parsing capacity is gone, a per-viewer parse allowance, and a scan check before anything is queued. Still to build: automatic topic grouping without parsing (embeddings of titles and descriptions, then named clusters). See `docs/DESIGN-DECISIONS.md`.
