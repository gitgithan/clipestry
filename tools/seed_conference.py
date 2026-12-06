"""Turn an explorer result into a shipped catalog file:  python tools/seed_conference.py <explorer.json> <id> "<name>" <organizer> <year> <source-url> [--match domain/path ...]
Writes fixtures/conferences/<id>.json (the app only reads these; nobody triggers a crawl)."""
import argparse, json, sys, time
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("explorer_json"); ap.add_argument("id"); ap.add_argument("name"); ap.add_argument("organizer"); ap.add_argument("year", type=int); ap.add_argument("source_url")
ap.add_argument("--match", nargs="*", default=[], help="addresses (domain/path prefixes) that open this catalog when pasted")
a = ap.parse_args()
d = json.load(open(a.explorer_json))
out = {"id": a.id, "name": a.name, "organizer": a.organizer, "year": a.year, "source_url": a.source_url, "match": a.match,
       "explored_at": time.strftime("%Y-%m-%d"), "found_via": d.get("source"), "complete": d["coverage"]["complete"], "note": d["coverage"]["note"],
       "lane_field": d.get("lane_field"), "facets": d.get("facets", []), "talks": d["talks"]}
dest = Path(__file__).resolve().parent.parent / "fixtures" / "conferences" / f"{a.id}.json"
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(f"{dest}: {len(out['talks'])} talks, complete={out['complete']}, lane_field={out['lane_field']}")
