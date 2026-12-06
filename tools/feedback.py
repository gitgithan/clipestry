"""Read what visitors asked for. Read-only; run from the repo root with Google credentials set up (the same ones the app uses).
  python tools/feedback.py                 summary, then every entry newest first
  python tools/feedback.py --kind conference --csv > wishes.csv
  python tools/feedback.py --requests      the conference addresses people requested, most requested first
Reads Firestore when the app is configured for it, else the local SQLite file (what a local run wrote)."""
import argparse, csv, json, sys
from collections import Counter
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parent.parent / ".env")
from backend.services.store import store


def read(prefix: str) -> list[dict]:
    out = []
    if store.gcp:
        q = store.gcp.db.collection("kv").where("k", ">=", prefix).where("k", "<", prefix[:-1] + ";")
        out = [json.loads(d.to_dict()["v"]) for d in q.stream(timeout=60)]
    else:
        out = [json.loads(r["v"]) for r in store.local.sql("SELECT v FROM kv WHERE k LIKE ?", [prefix + "%"])]
    return [o for o in out if isinstance(o, dict)]


ap = argparse.ArgumentParser()
ap.add_argument("--kind"); ap.add_argument("--area"); ap.add_argument("--csv", action="store_true"); ap.add_argument("--requests", action="store_true")
a = ap.parse_args()
if a.requests:
    for r in sorted(read("conference-request:"), key=lambda r: -r.get("count", 0)):
        print(f"{r.get('count', 0):>4}  {r['first_seen'][:10]}  {r['url']}  {r.get('note', '')[:80]}")
    sys.exit()
rows = sorted((r for r in read("feedback:") if (not a.kind or r["kind"] == a.kind) and (not a.area or r.get("area") == a.area)), key=lambda r: r["at"], reverse=True)
if a.csv:
    w = csv.writer(sys.stdout); w.writerow(["at", "kind", "area", "rating", "url", "text"])
    for r in rows: w.writerow([r["at"], r["kind"], r.get("area") or "", r.get("rating") or "", r.get("url") or "", r["text"]])
    sys.exit()
rated = [r["rating"] for r in rows if r.get("rating")]
print(f"{len(rows)} entries" + (f", average rating {sum(rated) / len(rated):.1f} of 5 ({len(rated)} rated)" if rated else ""))
print("by kind:", dict(Counter(r["kind"] for r in rows)), " by area:", dict(Counter(r.get("area") or "-" for r in rows)), "\n")
for r in rows:
    print(f"{r['at'][:16]}  {r['kind']:<11} {(r.get('area') or '-'):<17} {r.get('rating') or '-'}  {r['text']}" + (f"  <{r['url']}>" if r.get("url") else ""))
