"""Turn an explorer result into a shipped catalog file:  python tools/seed_conference.py <explorer.json> <id> "<name>" <organizer> <year> <source-url> [--match domain/path ...]
Writes fixtures/conferences/<id>.json (the app only reads these; nobody triggers a crawl)."""
import argparse, json, sys, time
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("explorer_json"); ap.add_argument("id"); ap.add_argument("name"); ap.add_argument("organizer"); ap.add_argument("year", type=int); ap.add_argument("source_url")
ap.add_argument("--match", nargs="*", default=[], help="addresses (domain/path prefixes) that open this catalog when pasted")
a = ap.parse_args()
d = json.load(open(a.explorer_json))
dest = Path(__file__).resolve().parent.parent / "fixtures" / "conferences" / f"{a.id}.json"
key = lambda t: t.get("source_id") or t.get("video_id") or " ".join((t.get("title") or "").lower().split())
talks, facets, lane = d["talks"], d.get("facets", []), d.get("lane_field")
if dest.exists():   # a retry never shrinks the list: keep every talk seen before, new records win
    old = json.loads(dest.read_text(encoding="utf-8"))
    merged = {key(t): t for t in old["talks"]}
    merged.update({key(t): t for t in talks})
    if len(old["talks"]) > len(talks):
        facets, lane = old.get("facets", facets), old.get("lane_field", lane)
    print(f"merged with the earlier file: {len(old['talks'])} before, {len(talks)} this run, {len(merged)} now")
    talks = list(merged.values())
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from backend.services.conference_agent import group_repeats
talks, dedup = group_repeats(talks)
print(f"repeat runs merged: {dedup['records']} records -> {dedup['talks']} talks ({dedup['merged']} repeats folded into {dedup['repeated_talks']} talks)")
out = {"id": a.id, "dedup": dedup, "name": a.name, "organizer": a.organizer, "year": a.year, "source_url": a.source_url, "match": a.match,
       "explored_at": time.strftime("%Y-%m-%d"), "found_via": d.get("source"), "complete": d["coverage"]["complete"], "note": d["coverage"]["note"],
       "lane_field": lane, "facets": facets, "talks": talks}
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(f"{dest}: {len(out['talks'])} talks, complete={out['complete']}, lane_field={out['lane_field']}")
