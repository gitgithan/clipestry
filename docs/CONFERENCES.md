# Where the talks and videos come from

The app ships a **catalog** per conference edition (`fixtures/conferences/*.json`). The developer builds each one with the explorer (`python -m backend.services.conference_agent <link>`, then `tools/seed_conference.py`); the app only reads them, and a pasted address is matched to an edition, never crawled.

## Routes, cheapest first

| Route | Gives | Limit |
|---|---|---|
| YouTube Data API (`YOUTUBE_API_KEY`, official) | Every video of a playlist or channel, a channel's playlists, lengths | Needs a key restricted to the YouTube Data API; a service account cannot call it (`youtubeSignupRequired`) |
| YouTube playlist page (no key) | Title and video id of each video, in order | First page only (about 22 to 100); the page states the playlist's size |
| Channel uploads page (`UU` + channel id) | Up to 100 latest uploads | The RSS feed gives only 15 |
| Sitemap (`robots.txt`, then guessed paths, including year folders) | Page addresses; titles are often opaque ids | Not every site has one; the explorer rejects app pages that answer 200 for any path |
| Links followed from the page (2 levels, 30 pages) | Talk pages and YouTube links | Incomplete unless the schedule is found |
| The catalog's own JSON (headless browser) | Title, topic, level, abstract, speakers | "Show more" loads 50 at a time; slow (about 12 minutes for 2,971 talks) |

## Seeded editions (latest of each conference)

| Catalog | Talks | Source |
|---|---|---|
| AWS re:Invent 2026 | All 2,971 sessions, folded into 2,027 distinct talks; 4 keynotes have video so far | Event catalog (browser) joined to the AWS Events channel by title. AWS had posted only the keynotes by 2026-12-07 |
| Google I/O 2026 | 68 | Official 'All sessions' and 'Keynotes' playlists; tracks from the topic playlists (AI, Android, Chrome, Cloud, ...) |
| Google Cloud Next 2026 | 47 | 'Sessions Google Cloud Next 2026' playlist |
| Microsoft Build 2026 | 222 | 'Microsoft Build 2026' playlist (224 listed, private ones skipped); tracks from its 6 topic playlists |
| Microsoft Ignite 2026 | 715 | 'Microsoft Ignite 2026' playlist on the Microsoft Events channel; tracks from 21 topic playlists |
| AI Engineer World's Fair, NYC and CODE 2026 | 539, 160, 56 | Each event's 'Complete Playlist' |

Built with `tools/seed_playlists.py` (playlists) and `tools/seed_conference.py` (explorer output); `backend/services/video_join.py` joins site metadata to videos by session code, then title.

## Editions

Last checked 2026-12-07, from a home address (cloud addresses may answer differently).

| Conference | Year | Where the list is | Result | Status |
|---|---|---|---|---|
| AWS re:Invent | 2026 | Event catalog on `registration.awsevents.com` (Rainfocus), reached from `aws.amazon.com/events/reinvent/` | Topic, type, level, day, venue, role; no video links yet | Partial until the long run finishes; videos must be matched later from the AWS Events channel |
| AWS re:Invent | 2023 to 2025 | `reinvent.awsevents.com` has no working sitemap (robots.txt names one that returns 404) | Not explored | Open |
| Google Cloud Next | 2026 | YouTube playlist "Sessions Google Cloud Next 2026" (`PLIivdWyY5sqLZY4WH03ns4Pt2B8VzE1fq`) | 47 of 47 videos | **Seeded** (`cloud-next-2026-sessions`) |
| Google Cloud Next | 2024, 2025 | Marketing pages load no catalog; old session links redirect to the current registration site (Rainfocus) | 6 and 0 talks | Playlists not found yet |
| Google I/O | 2026 | `io.google/2026/sitemap.xml` (96 pages: sessions, keynotes, codelabs, workshops) | Page addresses only; details load with JavaScript | Not seeded |
| Google I/O | 2025 | No sitemap (the site answers 404) | Not explored | Open |
| Google I/O | 2024 | `io.google/2024/sitemap.xml` (3,483 pages) | Mostly speaker pages | Not seeded |
| Google I/O | 2023 | No site (`/2023/` redirects to 2026); playlist `PL590L5WQmH8dAqv03RCMbZrbzxqCn6W3O` | 22 of 22 videos | Playlist route works |
| Microsoft Ignite | 2025 | `ignite.microsoft.com/sitemap.xml` (1,422 sessions) | Titles are opaque ids; the session JSON was not found | Open |
| Microsoft Build | 2025 | `build.microsoft.com/sitemap.xml` (461 sessions) plus rendered pages | 369 titles and abstracts | Partial |
| AI Engineer | 2025 | `ai.engineer/talks/<youtube-id>-<slug>` (25 in the sitemap) plus links | 149 talks, 51 with video | Partial; full schedule not found |

Ignite and Build keep the same sitemap for every year, so past editions are not separate tests; their old years need the YouTube playlists.

## Rules for new editions

1. Start from the official page for that edition, then its sitemap, then the YouTube channel's playlists. If there is no site, a playlist is enough.
2. Record the address, the route that worked, the size the source states, and the date.
3. Never mark an edition complete unless the source states its size and we reached it.
4. Videos appear after the event; a talk without a video link stays in the list but cannot be parsed yet.

## AWS re:Invent 2026: the counts, explained

| Number | What it is |
|---|---|
| 2,971 | Sessions the catalog's own API reports, and the number it returned (one page uses a different response shape, which a first count missed) |
| 2,999 | What the explorer first produced: the 2,971 sessions plus 28 records that are not talks. 19 were the page's filter menu ("Embargo Session?", "Type", "Day Time") and 9 were fragments with only an id |
| 2,027 | Distinct talks after folding repeat runs (944 repeats of 732 talks) |

Lessons: see `docs/BUGS.md`.
