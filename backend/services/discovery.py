"""Discovery: probe event pages + YouTube (RSS/oEmbed, never video downloads), match, build Graph."""
import hashlib
import json
import re
from typing import Optional
from xml.etree import ElementTree as ET

import httpx

from .. import config
from . import gemini_media
from .cloudflare_store import store

UA = {"User-Agent": "Mozilla/5.0 (compatible; ClipestryBot/0.1)"}
WINDOW = ("2026-11-30", "2026-12-04")
TOKENS = {"re:invent", "reinvent", "2026", "aws", "keynote"}


def _get(url: str) -> Optional[httpx.Response]:
    try:
        return httpx.get(url, headers=UA, timeout=8, follow_redirects=True)
    except Exception:
        return None


def oembed(video_id: str) -> Optional[dict]:
    r = _get(f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json")
    if r is not None and r.status_code == 200:
        try:
            return r.json()
        except Exception:
            return None
    return None


def resolve_channel_id(channel_url: str) -> Optional[str]:
    m = re.search(r"/channel/(UC[\w-]{20,})", channel_url)
    if m:
        return m.group(1)
    r = _get(channel_url)
    if r is not None and r.status_code == 200:
        for pat in (r'"channelId":"(UC[\w-]+)"', r'channel_id=(UC[\w-]+)', r'"externalId":"(UC[\w-]+)"'):
            m = re.search(pat, r.text)
            if m:
                return m.group(1)
    return None


def fetch_rss(channel_id: str) -> list[dict]:
    r = _get(f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}")
    if r is None or r.status_code != 200:
        return []
    ns = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}
    out = []
    try:
        for e in ET.fromstring(r.text).findall("a:entry", ns):
            out.append({"video_id": e.findtext("yt:videoId", namespaces=ns),
                        "title": e.findtext("a:title", namespaces=ns) or "",
                        "published": (e.findtext("a:published", namespaces=ns) or "")[:10]})
    except Exception:
        return []
    return out


def score_candidate(c: dict, topic: str) -> tuple[float, list[str]]:
    t = c["title"].lower()
    s, why = 0.0, []
    if "re:invent" in t or "reinvent" in t:
        s += 0.35; why.append("title mentions re:Invent")
    if "2026" in t:
        s += 0.2; why.append("title mentions 2026")
    if WINDOW[0] <= c.get("published", "") <= WINDOW[1]:
        s += 0.25; why.append(f"uploaded {c['published']} inside {WINDOW[0]}..{WINDOW[1]} window")
    words = {w for w in re.findall(r"[a-z]{4,}", topic.lower())}
    ov = words & set(re.findall(r"[a-z]{4,}", t))
    if ov:
        s += min(0.2, 0.07 * len(ov)); why.append("title overlaps topic: " + ", ".join(sorted(ov)))
    return round(min(s, 1.0), 2), why


def _tracks(g: dict) -> list[dict]:
    t = [{"track": "concept", "ref_id": c["id"], "label": c["label"], "start_s": c["start_s"], "end_s": c["end_s"]} for c in g["concepts"]]
    t += [{"track": "lineage", "ref_id": l["id"], "label": f"{l['title']} ({l['year']})", "start_s": l["at_s"], "end_s": l["at_s"] + 60} for l in g["lineage"]]
    t += [{"track": "supersedes", "ref_id": s["id"], "label": s["legacy_label"], "start_s": s["at_s"], "end_s": s["at_s"] + 60} for s in g["supersedes"]]
    return t


def generic_fixture(video_id: str, title: str, channel: str, duration: int = 1800) -> dict:
    """Small generic graph derived from the title (fixture mode for arbitrary videos)."""
    words = [w for w in re.findall(r"[A-Za-z][A-Za-z\-]{3,}", title) if w.lower() not in {"with", "from", "live", "this", "that", "keynote", "re:invent"}]
    topic = " ".join(words[:3]) or "the talk"
    names = [("Core idea: " + topic, "CONCEPT", 1), ("Key technique behind " + topic, "TECHNIQUE", 2), ("Service building blocks", "SERVICE", 2), ("Trade-offs and operations", "CONCEPT", 3)]
    n = len(names); seg = duration // n
    concepts = [{"id": f"g{i+1}", "label": lab, "summary": f"Placeholder summary for a segment of '{title}'; not extracted from the video.",
                 "start_s": i * seg, "end_s": (i + 1) * seg, "kind": k, "level": lv,
                 "related": [f"g{j+1}" for j in (i - 1, i + 1) if 0 <= j < n]} for i, (lab, k, lv) in enumerate(names)]
    edges = [{"id": f"e{i}", "source": f"g{i}", "target": f"g{i+1}", "relation": "BUILDS_ON"} for i in range(1, n)]
    g = {"video": {"video_id": video_id, "title": title, "channel": channel, "duration_s": duration, "url": f"https://www.youtube.com/watch?v={video_id}"},
         "session": None, "concepts": concepts,
         "lineage": [{"id": "l1", "concept_id": "g2", "kind": "ENGINEERING_BLOG", "title": "Related background reading (placeholder)", "url": "https://aws.amazon.com/blogs/", "year": 2024, "at_s": seg + 30}],
         "supersedes": [{"id": "s1", "concept_id": "g3", "legacy_label": "Manual, hand-rolled approach", "note": "Placeholder: the older manual approach this segment may replace.", "at_s": 2 * seg + 30}],
         "edges": edges + [{"id": "e_s1", "source": "g3", "target": "s1", "relation": "SUPERSEDES"}],
         "source": "fixture", "match": {"score": 0.0, "reasons": []},
         "notes": ["generic placeholder graph derived from the title; not extracted from the video"]}
    g["timeline_tracks"] = _tracks(g)
    return g


LIVE_PROMPT = """Watch this video (first hour only) and extract a knowledge graph as JSON with keys:
concepts[{id,label,summary,start_s,end_s,kind(CONCEPT|TECHNIQUE|SERVICE),level(1-3),related[ids]}],
lineage[{id,concept_id,kind(RESEARCH_PAPER|OSS_PROJECT|ENGINEERING_BLOG),title,url,year,at_s}],
supersedes[{id,concept_id,legacy_label,note,at_s}], edges[{id,source,target,relation(RELATES|BUILDS_ON|SUPERSEDES)}],
duration_s (number). 8-12 concepts covering the whole video. Use only facts present in the video."""


def build_graph(video_id: str, meta: dict, notes: list[str]) -> dict:
    title, channel = meta.get("title") or f"YouTube video {video_id}", meta.get("channel") or "unknown"
    url = f"https://www.youtube.com/watch?v={video_id}"
    live = gemini_media.generate_json(config.MODELS["discovery"], LIVE_PROMPT, video_url=url) if gemini_media.enabled() else None
    if isinstance(live, dict) and live.get("concepts"):
        g = {"video": {"video_id": video_id, "title": title, "channel": channel, "duration_s": live.get("duration_s") or 0, "url": url},
             "session": None, "concepts": live["concepts"], "lineage": live.get("lineage", []),
             "supersedes": live.get("supersedes", []), "edges": live.get("edges", []),
             "source": "live", "match": {"score": 0, "reasons": []}, "notes": notes}
        if not g["video"]["duration_s"]:
            g["video"]["duration_s"] = int(max(c.get("end_s", 0) for c in g["concepts"]))
        g["timeline_tracks"] = _tracks(g)
        return g
    if gemini_media.enabled():
        notes.append(f"live Gemini discovery failed ({gemini_media.generate_json.last_error}); fell back to fixture")
    fx = config.FIXTURES_DIR / f"{video_id}.json"
    if fx.exists():
        g = json.loads(fx.read_text())
        g["video"]["title"], g["video"]["channel"] = title, channel
        g["notes"] = list(g.get("notes", [])) + notes
    else:
        g = generic_fixture(video_id, title, channel)
        g["notes"] += notes
    return g


def discover(req: dict) -> dict:
    key = "discover:" + hashlib.sha1(json.dumps([req, gemini_media.enabled()], sort_keys=True).encode()).hexdigest()[:16]
    cached = store.kv_get(key)
    if cached and cached.get("video", {}).get("video_id"):
        store.put_graph(cached["video"]["video_id"], cached)
        return cached

    notes: list[str] = []
    reasons: list[str] = []
    channel_url = req.get("youtube_channel_url") or config.DEFAULT_CHANNEL_URL
    event_url = req.get("event_url") or config.DEFAULT_EVENT_URL
    topic = req.get("topic") or "AWS re:Invent 2026"
    forced = req.get("video_id")

    # 1. event pages
    for label, u in (("event_url", event_url), ("event catalog", config.CATALOG_URL)):
        r = _get(u)
        if r is None:
            notes.append(f"{label} fetch failed (network/timeout): {u}")
        elif r.status_code != 200:
            notes.append(f"{label} returned HTTP {r.status_code}")
        else:
            title = re.search(r"<title[^>]*>(.*?)</title>", r.text, re.S | re.I)
            text = re.sub(r"<script.*?</script>|<style.*?</style>|<[^>]+>", " ", r.text, flags=re.S)
            if len(text.split()) < 80:
                notes.append(f"{label} fetched (HTTP 200) but appears client-rendered; no session data parseable")
            else:
                notes.append(f"{label} fetched; page title: {(title.group(1).strip() if title else '')[:80]!r}; no structured session list parsed")

    # 2. YouTube RSS
    candidates: list[dict] = []
    cid = resolve_channel_id(channel_url)
    if cid:
        candidates = fetch_rss(cid)
        notes.append(f"resolved channel {cid}; RSS returned {len(candidates)} entries" if candidates else f"resolved channel {cid} but RSS returned nothing")
    else:
        notes.append(f"could not resolve channelId from {channel_url}")

    # 3. choose video
    best: Optional[dict] = None
    if forced:
        best = next((c for c in candidates if c["video_id"] == forced), {"video_id": forced, "title": "", "published": ""})
        reasons.append("video_id forced by request")
        score = 1.0
    else:
        scored = sorted(((score_candidate(c, topic), c) for c in candidates), key=lambda x: -x[0][0])
        if not req.get("topic"):
            best = {"video_id": config.DEFAULT_VIDEO_ID, "title": "", "published": ""}
            score = 0.9
            reasons.append("default demo: user-provided test video (re:Invent 2026, Technical Innovations Keynote)")
            alts = [f"{c['title']} ({c['published']})" for _, c in scored[:3] if c['video_id'] != best['video_id']]
            notes.append(f"RSS top alternates by score: {alts}" if alts else ("RSS gave no alternates" if candidates else "RSS unavailable; used hardcoded default video match"))
        elif scored and scored[0][0][0] >= 0.5:
            (score, why), best = scored[0]
            reasons += why + ["best-scoring RSS candidate"]
        else:
            best = {"video_id": config.DEFAULT_VIDEO_ID, "title": "", "published": ""}
            score = 0.9
            reasons.append("user-provided test video (Technical Innovations Keynote, re:Invent 2026)")
            notes.append("no RSS candidate matched strongly" if candidates else "RSS unavailable; used hardcoded default video match")
    vid = best["video_id"]

    meta = {"title": best.get("title"), "channel": None}
    oe = oembed(vid)
    if oe:
        meta = {"title": oe.get("title"), "channel": oe.get("author_name")}
        reasons.append("oEmbed confirmed video exists")
        if vid == config.DEFAULT_VIDEO_ID and "keynote" not in (oe.get("title") or "").lower():
            notes.append(f"oEmbed title is {oe.get('title')!r}, which differs from the expected 'Technical Innovations Keynote'")
        sc, why = score_candidate({"title": oe.get("title", ""), "published": best.get("published", "")}, topic)
        reasons += [f"oEmbed title: {w}" for w in why]
    else:
        notes.append("oEmbed fetch failed; title/channel unverified")

    g = build_graph(vid, meta, notes)
    g["match"] = {"score": score, "reasons": reasons}
    g["notes"] = list(dict.fromkeys(g["notes"]))
    store.put_graph(vid, g)
    if not (gemini_media.enabled() and g["source"] == "fixture"):  # don't cache degraded results
        store.kv_put(key, g)
    return g
