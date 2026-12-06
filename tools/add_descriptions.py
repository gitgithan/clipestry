"""Fill each shipped talk's abstract and length from YouTube (official API, 1 quota unit per 50 videos). Needs YOUTUBE_API_KEY in .env.
  python tools/add_descriptions.py <catalog id> [<catalog id> ...]     (default: every catalog that has videos)
Only empty abstracts are filled, so a conference site's own abstract is never overwritten. Safe to run again."""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from dotenv import load_dotenv
load_dotenv(ROOT / ".env")
from backend.services import youtube_api as yt

if not yt.enabled():
    sys.exit("YOUTUBE_API_KEY is not set")
ids = sys.argv[1:] or [p.stem for p in sorted((ROOT / "fixtures" / "conferences").glob("*.json"))]
for cid in ids:
    path = ROOT / "fixtures" / "conferences" / f"{cid}.json"
    cat = json.loads(path.read_text(encoding="utf-8"))
    vids = [t["video_id"] for t in cat["talks"] if t.get("video_id")]
    if not vids:
        print(f"{cid}: no videos, skipped"); continue
    got = yt.video_details(vids)
    filled = timed = 0
    for t in cat["talks"]:
        d = got.get(t.get("video_id") or "")
        if not d:
            continue
        if not t.get("abstract") and d["description"]:
            t["abstract"] = d["description"][:900]; filled += 1
        if d["duration_s"] and not t.get("duration_s"):
            t["duration_s"] = d["duration_s"]; timed += 1
    path.write_text(json.dumps(cat, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{cid}: {len(vids)} videos, {len(got)} found on YouTube, {filled} abstracts and {timed} lengths added")
