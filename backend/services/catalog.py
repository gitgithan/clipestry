"""Shipped conference catalogs (fixtures/conferences/*.json): the full talk list of a conference edition, built by the developer with the
explorer (tools/seed_conference.py). The app only reads them; a pasted address is matched to an edition, never crawled."""
import json
import re
from functools import lru_cache
from typing import Optional

from .. import config
from . import conference

def _dir():
    return config.FIXTURES_DIR / "conferences"


@lru_cache(maxsize=1)
def _all() -> dict[str, dict]:
    out = {}
    for f in sorted(_dir().glob("*.json")):
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
            out[d["id"]] = d
        except Exception:
            continue
    return out


def listing() -> list[dict]:
    return [{"id": d["id"], "name": d["name"], "organizer": d.get("organizer"), "year": d.get("year"), "talks": len(d["talks"]),
             "complete": d.get("complete", False), "note": d.get("note", ""), "explored_at": d.get("explored_at")} for d in _all().values()]


def get(cid: str) -> Optional[dict]:
    """The catalog with each talk's `parsed` flag filled in from the store (parsed talks are free and instant)."""
    d = _all().get(cid)
    if not d:
        return None
    talks = []
    for i, t in enumerate(d["talks"]):
        vid = t.get("video_id")
        talks.append({**t, "id": f"{cid}:{i}", "parsed": bool(vid and conference._stored(vid))})
    return {**{k: v for k, v in d.items() if k != "talks"}, "talks": talks}


def _norm(u: str) -> str:
    u = re.sub(r"^https?://(www\.)?", "", (u or "").strip().lower())
    return u.rstrip("/")


def match(url: str) -> Optional[str]:
    """The catalog a pasted address belongs to (longest matching prefix), or None."""
    n = _norm(url)
    best, best_len = None, 0
    for d in _all().values():
        for m in d.get("match", []) + [d.get("source_url", "")]:
            mn = _norm(m)
            if mn and n.startswith(mn) and len(mn) > best_len:
                best, best_len = d["id"], len(mn)
    return best
