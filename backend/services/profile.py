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
from . import gemini_media, lexrank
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


def expand_interests(about: str) -> list[dict]:
    """The related terms for what the viewer typed, e.g. [{"word": "kafka", "terms": ["event streaming", "message queue"]}].
    One small Gemini call per distinct text, kept so a repeat gives the same terms. Empty when Gemini is off or fails (the ranking then
    uses the typed words only), and a failure is not kept, so the next request tries again."""
    about = about.strip()
    if not about or not gemini_media.enabled():
        return []
    ck = _key("expand1", about.lower())
    hit = _cached(ck)
    if hit is not None:
        return hit.get("related", [])
    out = gemini_media.generate_json(config.MODEL_FAST, (
        "A viewer describes what they work on and what they want to learn. For each tool, product, technology or topic they name (at most 8), "
        "list up to 6 related terms that conference talks on the same area would use: the broader concept, alternatives and neighbouring tools. "
        "Short lowercase phrases, no sentences, nothing generic such as 'cloud' or 'ai'.\n"
        "Return ONLY JSON: {\"related\":[{\"word\":str,\"terms\":[str]}]}\n\n"
        f"Viewer: {about[:600]}"))
    if not isinstance(out, dict):
        return []
    related = []
    for r in (out.get("related") or [])[:8]:
        if isinstance(r, dict) and isinstance(r.get("word"), str):
            terms = [t.strip()[:40] for t in (r.get("terms") or [])[:6] if isinstance(t, str) and t.strip()]
            if terms:
                related.append({"word": r["word"].strip()[:40], "terms": terms})
    _save(ck, {"related": related})
    return related


def rank_talks(about: str, talks: list[dict]) -> dict[str, str]:
    """Plain word matching on what the viewer typed plus its related terms. See `lexrank.rank`."""
    return lexrank.rank(about, talks, expand_interests(about))

