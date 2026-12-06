"""Join a conference catalog (site metadata: track, level, speakers, abstract) with YouTube videos (video id, title, date).

A catalog from the event site has the metadata but usually no video; a playlist has the video but no metadata. Matching, strictest first:
  1. the session code (for example NET307 or NET307-R1) found in the video title or description;
  2. the same title after removing event prefixes and channel suffixes;
  3. a title that overlaps by at least 85% of its words and is the clear best match for both sides.
Each video is used at most once. Nothing is guessed below that: an unmatched talk stays without a video.
"""
import re
from typing import Optional

CODE = re.compile(r"\b([A-Z]{2,5}\d{3}[A-Z]?)(?:-[A-Z0-9]+)?\b")
_NOISE = re.compile(r"^(aws\s+)?(re:?\s?invent\s+\d{4}|google cloud next\s*(\d{2,4})?|microsoft (ignite|build)\s*\d{4})\s*[-:|–]\s*|\s*[|–-]\s*(amazon web services|aws|google cloud)\s*$", re.I)


def norm(title: str) -> str:
    t = _NOISE.sub("", title or "")
    t = _NOISE.sub("", t)
    t = re.sub(r"^\s*aws\s+", "", t, flags=re.I)
    return " ".join(re.sub(r"[^a-z0-9]+", " ", t.lower()).split())


def code_of(text: str) -> Optional[str]:
    m = CODE.search(text or "")
    return m.group(1) if m else None


def _jac(a: set, b: set) -> float:
    return len(a & b) / len(a | b) if a and b else 0.0


def join(talks: list[dict], videos: list[dict]) -> dict:
    """Fills talk['video_id'] and talk['url'] in place; returns {matched, by_code, by_title, by_overlap, unmatched_videos}."""
    used: set[str] = set()
    stats = {"by_code": 0, "by_title": 0, "by_overlap": 0}
    by_code: dict[str, list[dict]] = {}
    by_title: dict[str, list[dict]] = {}
    for v in videos:
        c = code_of(v.get("title", "")) or code_of(v.get("description", ""))
        if c:
            by_code.setdefault(c, []).append(v)
        by_title.setdefault(norm(v.get("title", "")), []).append(v)

    def take(t: dict, v: dict, how: str) -> None:
        t["video_id"], t["url"] = v["video_id"], f"https://www.youtube.com/watch?v={v['video_id']}"
        t.setdefault("provenance", "catalog")
        t["provenance"] = "catalog+video"
        used.add(v["video_id"]); stats[how] += 1

    todo = [t for t in talks if not t.get("video_id")]
    for t in todo:                                         # 1 code
        c = code_of(((t.get("attrs") or {}).get("abbreviation") or [""])[0] if isinstance((t.get("attrs") or {}).get("abbreviation"), list) else str((t.get("attrs") or {}).get("abbreviation") or ""))
        cands = [v for v in by_code.get(c or "", []) if v["video_id"] not in used]
        if len(cands) == 1:
            take(t, cands[0], "by_code")
    for t in [x for x in todo if not x.get("video_id")]:   # 2 same title
        cands = [v for v in by_title.get(norm(t["title"]), []) if v["video_id"] not in used]
        if len(cands) == 1:
            take(t, cands[0], "by_title")
    left = [v for v in videos if v["video_id"] not in used]
    toks = {v["video_id"]: set(norm(v["title"]).split()) for v in left}
    sorted_tokens = lambda v: norm(v["title"]).split()
    for t in [x for x in todo if not x.get("video_id")]:   # 3 overlap, only a clear single best match
        tt = set(norm(t["title"]).split())
        ph = " " + " ".join(norm(t["title"]).split()) + " "
        # a title that sits whole inside a longer video title ("CEO Keynote" in "CEO Keynote with Matt Garman") counts as a full match
        scored = sorted(((1.0 if len(tt) >= 2 and ph in " " + " ".join(sorted_tokens(v)) + " " else _jac(tt, toks[v["video_id"]]), v)
                         for v in left if v["video_id"] not in used), key=lambda x: -x[0])
        if scored and scored[0][0] >= 0.85 and (len(scored) == 1 or scored[1][0] < scored[0][0] - 0.05):
            take(t, scored[0][1], "by_overlap")
    return {**stats, "matched": sum(stats.values()), "unmatched_videos": len([v for v in videos if v["video_id"] not in used])}
