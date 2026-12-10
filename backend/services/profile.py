"""Turn a viewer's own words ("what I work on, what I want from this conference") into suggestions.

- suggest(): which extracted topics they probably already know (known) or want to learn (want)
- rank_talks(): which talks are worth scanning for them, from titles only (no parsing)

Both use the fast Gemini 4 model and are cached by content, so the same description costs one call.
The viewer always confirms the suggestions; nothing here is stored per person.
"""
import hashlib
import json
import logging
from typing import Optional

from .. import config
from . import gemini_media
from .store import store

log = logging.getLogger("clipestry.profile")


def _key(kind: str, *parts) -> str:
    return f"{kind}:" + hashlib.sha1(json.dumps(parts, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:24]


def _cached(key: str) -> Optional[dict]:
    try:
        v = store.kv_get(key)
        return json.loads(v) if isinstance(v, str) else v
    except Exception:  # noqa: BLE001
        return None


def _save(key: str, val: dict) -> None:
    try:
        store.kv_put(key, json.dumps(val, ensure_ascii=False))
    except Exception:  # noqa: BLE001
        log.warning("cache write failed for %s", key)


def suggest(about: str, topics: list[dict]) -> dict:
    """topics: [{key, label, summary}] -> {"suggestions": [{key, state, why}], "source"}"""
    about = about.strip()
    topics = topics[:150]
    if not about or not topics:
        return {"suggestions": [], "source": "none"}
    ck = _key("suggest", about.lower(), sorted(t["key"] for t in topics))
    hit = _cached(ck)
    if hit:
        return {**hit, "source": "cache"}
    valid = {t["key"] for t in topics}
    lines = "\n".join(f'- key="{t["key"]}" | {t["label"]}: {(t.get("summary") or "")[:140]}' for t in topics)
    out = gemini_media.generate_json(config.MODEL_FAST, (
        "A conference viewer described themselves. Decide which topics they most likely ALREADY KNOW well "
        "(state \"known\": their daily work or clearly stated experience) and which they WANT TO LEARN "
        "(state \"want\": matches their stated goals or interests, and they do not already know it). "
        "Be conservative: leave a topic out when unsure; new product names from this conference are rarely known. "
        "Give each pick a reason of at most 10 words that quotes their own words where possible.\n"
        "Return ONLY JSON: {\"suggestions\":[{\"key\":str,\"state\":\"known\"|\"want\",\"why\":str}]}\n\n"
        f"Viewer: {about[:600]}\n\nTopics:\n{lines}")) if gemini_media.enabled() else None
    sug = []
    for s in (out or {}).get("suggestions", []) if isinstance(out, dict) else []:
        if s.get("key") in valid and s.get("state") in ("known", "want"):
            sug.append({"key": s["key"], "state": s["state"], "why": str(s.get("why", ""))[:90]})
    res = {"suggestions": sug[:40]}
    if out is not None:
        _save(ck, res)
    return {**res, "source": "live" if out is not None else "none"}


def rank_talks(about: str, talks: list[dict], limit: int = 60) -> dict:
    """talks: [{video_id, title, abstract?, topics?}] -> {"picks": {video_id: why}} for the talks worth scanning for this viewer."""
    about = about.strip()
    if not about or not talks:
        return {"picks": {}}
    ck = _key("rank3", about.lower(), sorted(t["video_id"] for t in talks), sorted(t["video_id"] for t in talks if t.get("topics")), *([limit] if limit != 60 else []))   # rank3: plus the topics of parsed talks; a new parse adds an id, so old picks are not reused
    hit = _cached(ck)
    if hit:
        return hit
    def _line(t: dict) -> str:
        ab = " ".join(str(t.get("abstract") or "").split())[:160]
        tp = ", ".join(str(x) for x in (t.get("topics") or [])[:10])
        return f'- id="{t["video_id"]}" | {t["title"]}' + (f" | {ab}" if ab else "") + (f" | Topics: {tp}" if tp else "")
    lines = "\n".join(_line(t) for t in talks[:limit])
    out = gemini_media.generate_json(config.MODEL_FAST, (
        "Pick the conference talks most worth this viewer's time, from each title, the start of its description and, where given, its topics. Choose at most 6, best first. "
        "For each give a reason of at most 10 words tied to what they said.\n"
        "Return ONLY JSON: {\"picks\":[{\"id\":str,\"why\":str}]}\n\n"
        f"Viewer: {about[:600]}\n\nTalks:\n{lines}")) if gemini_media.enabled() else None
    valid = {t["video_id"] for t in talks}
    picks = {}
    for p in (out or {}).get("picks", []) if isinstance(out, dict) else []:
        if p.get("id") in valid and p["id"] not in picks:
            picks[p["id"]] = str(p.get("why", ""))[:90]
    res = {"picks": dict(list(picks.items())[:6])}
    if out is not None:
        _save(ck, res)
    return res
