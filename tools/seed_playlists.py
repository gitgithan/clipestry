"""Build a shipped catalog from official YouTube playlists (every video, through the YouTube Data API; needs YOUTUBE_API_KEY in .env).
  python tools/seed_playlists.py <id> "<name>" <organizer> <year> <source-url> --all PLAYLIST [--track "Label=PLAYLIST" ...] [--match prefix ...]
--all gives the talk list; each --track playlist labels its videos with a track (a video in several gets all of them, joined by ', ').
Facets and the lane field come from the tracks. Existing files are merged: a retry never shrinks a catalog."""
import argparse, json, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parent.parent / ".env")
from backend.services import youtube_api as yt

ap = argparse.ArgumentParser()
for k in ("id", "name", "organizer"): ap.add_argument(k)
ap.add_argument("year", type=int); ap.add_argument("source_url")
ap.add_argument("--all", required=True, action="append"); ap.add_argument("--track", action="append", default=[]); ap.add_argument("--match", nargs="*", default=[])
a = ap.parse_args()
if not yt.enabled(): sys.exit("YOUTUBE_API_KEY is not set")
vids: dict[str, dict] = {}
specs = [s.rsplit("=", 1) for s in a.track]
with ThreadPoolExecutor(max_workers=8) as ex:          # pages of one playlist are a chain, but different playlists are independent
    all_got = list(ex.map(yt.playlist_items, a.all))
    track_got = list(ex.map(yt.playlist_items, [pl for _, pl in specs]))
for pl, got in zip(a.all, all_got):
    if got is None: sys.exit(f"could not read playlist {pl}")
    for v in got: vids.setdefault(v["video_id"], v)
tracks: dict[str, list[str]] = {}
for (label, pl), got in zip(specs, track_got):
    for v in got or []:
        tracks.setdefault(v["video_id"], [])
        if label not in tracks[v["video_id"]]: tracks[v["video_id"]].append(label)
talks = [{"title": v["title"], "track": ", ".join(tracks.get(i, [])) or None, "level": None, "speakers": [], "abstract": "", "url": f"https://www.youtube.com/watch?v={i}",
          "video_id": i, "provenance": "playlist", "attrs": {"Published": [v["published"]]}} for i, v in vids.items()]
counts: dict[str, int] = {}
for t in talks:
    for x in (t["track"] or "").split(", "):
        if x: counts[x] = counts.get(x, 0) + 1
facets = [{"field": "track", "label": "Track", "distinct_values": [{"value": k, "count": c} for k, c in sorted(counts.items(), key=lambda x: -x[1])],
           "coverage": round(sum(1 for t in talks if t["track"]) / max(1, len(talks)), 2)}] if len(counts) >= 2 else []
dest = Path(__file__).resolve().parent.parent / "fixtures" / "conferences" / f"{a.id}.json"
if dest.exists():
    old = json.loads(dest.read_text(encoding="utf-8"))
    have = {t["video_id"] for t in talks}
    talks += [t for t in old["talks"] if t.get("video_id") and t["video_id"] not in have]
out = {"id": a.id, "name": a.name, "organizer": a.organizer, "year": a.year, "source_url": a.source_url, "match": a.match, "explored_at": time.strftime("%Y-%m-%d"),
       "found_via": "playlist", "complete": True, "note": f"all {len(talks)} videos of the official playlist" + (f"; tracks from {len(a.track)} topic playlists" if a.track else ""),
       "lane_field": "track" if facets else None, "facets": facets, "talks": talks}
dest.write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(f"{a.id}: {len(talks)} talks, {sum(1 for t in talks if t['track'])} with a track, facets={[f['label'] for f in facets]}")
