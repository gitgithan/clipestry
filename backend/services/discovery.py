"""Discovery: probe event pages + YouTube (RSS/oEmbed, never video downloads), match, build Graph."""
import hashlib
import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Optional
from xml.etree import ElementTree as ET

import httpx

from .. import config, guard
from . import gemini_media, usage
from .store import store

UA = {"User-Agent": "Mozilla/5.0 (compatible; ClipestryBot/0.1)"}
# YouTube answers datacenter IPs with a consent page unless consent is already given; this cookie says it was (reject-all).
YT_COOKIE = {"Cookie": "SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+", "Accept-Language": "en-US,en;q=0.9"}
WINDOW = ("2026-11-30", "2026-12-04")
TOKENS = {"re:invent", "reinvent", "2026", "aws", "keynote"}


def _get(url: str) -> Optional[httpx.Response]:
    """GET with manual redirects: every hop must be a public http(s) address (blocks SSRF via event_url / redirects)."""
    try:
        for _ in range(5):
            if not guard.safe_public_url(url):
                return None
            r = httpx.get(url, headers={**UA, **(YT_COOKIE if "youtube.com" in url else {})}, timeout=8, follow_redirects=False)
            if r.is_redirect and r.headers.get("location"):
                url = str(httpx.URL(url).join(r.headers["location"]))
                continue
            return r
    except Exception:
        return None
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


def fetch_playlist(list_id: str, limit: int = 100) -> list[dict]:
    """A playlist's videos (first page, up to ~100, in list order) from its public page; a channel's uploads (up to ~100, newest first) from its public uploads-playlist page: far more than the 15 the RSS feed
    returns. First page only, no private endpoints. Empty list when YouTube answers anything unexpected (callers fall back to RSS)."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{10,50}", list_id or ""):
        return []
    r = _get(f"https://www.youtube.com/playlist?list={list_id}&hl=en")
    if r is None or r.status_code != 200:
        return []
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", r.text)
    if not m:
        return []
    out: list[dict] = []

    def walk(o):
        if isinstance(o, dict):
            v = o.get("playlistVideoRenderer")          # older page format
            if v and v.get("videoId"):
                try:
                    out.append({"video_id": v["videoId"], "title": v["title"]["runs"][0]["text"], "published": ""})
                except Exception:
                    pass
            lv = o.get("lockupViewModel")               # current page format
            if lv and lv.get("contentType") == "LOCKUP_CONTENT_TYPE_VIDEO" and lv.get("contentId"):
                try:
                    out.append({"video_id": lv["contentId"], "title": lv["metadata"]["lockupMetadataViewModel"]["title"]["content"], "published": ""})
                except Exception:
                    pass
            for x in o.values():
                walk(x)
        elif isinstance(o, list):
            for x in o:
                walk(x)
    try:
        walk(json.loads(m.group(1)))
    except Exception:
        return []
    return out[:limit]


def fetch_uploads(channel_id: str, limit: int = 100) -> list[dict]:
    """A channel's uploads: the playlist `UU…` that mirrors the channel id `UC…`. Far more than the 15 the RSS feed returns."""
    return fetch_playlist("UU" + channel_id[2:], limit) if channel_id.startswith("UC") else []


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


LIVE_PROMPT = """Watch this video segment and extract a knowledge graph as JSON with keys:
concepts[{id,label,summary,start_s,end_s,kind(CONCEPT|TECHNIQUE|SERVICE),level(1-3),related[ids]}],
lineage[{id,concept_id,kind(RESEARCH_PAPER|OSS_PROJECT|ENGINEERING_BLOG),title,url,year,at_s}],
supersedes[{id,concept_id,legacy_label,note,at_s}], edges[{id,source,target,relation(RELATES|BUILDS_ON|SUPERSEDES)}].
Edge direction matters: `source BUILDS_ON target` reads as "source builds on target", so target is the foundation (the idea you must understand first) and source is the idea that depends on it, whatever order the speaker mentions them in.
Use RELATES (direction ignored) for ideas that are connected but where neither is the foundation of the other. SUPERSEDES goes from a concept to a supersedes id.
{scope} Use only facts present in the video."""
WINDOW_S, MAX_WINDOWS, SINGLE_WINDOW_S = 2400, 3, 3600


def video_duration(video_id: str) -> Optional[int]:
    """Length in seconds from the watch page, or None."""
    r = _get(f"https://www.youtube.com/watch?v={video_id}")
    if r is not None and r.status_code == 200:
        m = re.search(r'"lengthSeconds":"(\d+)"', r.text)
        if m and int(m.group(1)) > 0:
            return int(m.group(1))
    return None


def plan_windows(duration: Optional[int]) -> list[tuple[int, int]]:
    """Split a video into at most MAX_WINDOWS equal parse windows (one 0-3600 s window when the length is unknown)."""
    if not duration:
        return [(0, SINGLE_WINDOW_S)]
    n = min(MAX_WINDOWS, max(1, -(-duration // WINDOW_S)))
    size = -(-duration // n)
    return [(i * size, min(duration, (i + 1) * size)) for i in range(n)]


def _norm_label(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def _num(v: object, default: int = 0) -> int:
    try:
        return int(float(v))
    except Exception:
        return default


def merge_windows(results: list[tuple[int, int, Optional[dict]]]) -> dict:
    """Merge per-window extractions (absolute seconds): dedupe concepts by label (earliest wins), re-id, remap edges."""
    cands = []  # (start, window_idx, concept)
    for wi, (_, _, d) in enumerate(results):
        for c in (d or {}).get("concepts", []) or []:
            if isinstance(c, dict) and c.get("label"):
                cands.append((_num(c.get("start_s")), wi, c))
    cands.sort(key=lambda x: (x[0], x[1]))
    by_label: dict[str, str] = {}
    idmap: dict[tuple[int, str], str] = {}
    concepts: list[dict] = []
    for st, wi, c in cands:
        nl = _norm_label(c["label"])
        gid = by_label.get(nl)
        if gid is None:
            gid = f"c{len(concepts) + 1}"
            by_label[nl] = gid
            concepts.append({**c, "id": gid, "start_s": st, "end_s": max(st, _num(c.get("end_s"), st)), "_w": wi, "_rel": c.get("related") or []})
        if c.get("id") is not None:
            idmap[(wi, str(c["id"]))] = gid
    for c in concepts:
        wi = c.pop("_w")
        c["related"] = list(dict.fromkeys(idmap[(wi, str(r))] for r in c.pop("_rel") if (wi, str(r)) in idmap and idmap[(wi, str(r))] != c["id"]))
    lineage, supersedes = [], []
    for wi, (_, _, d) in enumerate(results):
        for kind, prefix, out in (("lineage", "l", lineage), ("supersedes", "s", supersedes)):
            for x in (d or {}).get(kind, []) or []:
                cid = idmap.get((wi, str(x.get("concept_id"))))
                if not isinstance(x, dict) or not cid:
                    continue
                nid = f"{prefix}{len(out) + 1}"
                if x.get("id") is not None:
                    idmap[(wi, str(x["id"]))] = nid
                out.append({**x, "id": nid, "concept_id": cid, "at_s": _num(x.get("at_s"))})
    edges, seen = [], set()
    for wi, (_, _, d) in enumerate(results):
        for e in (d or {}).get("edges", []) or []:
            if not isinstance(e, dict):
                continue
            s_, t_ = idmap.get((wi, str(e.get("source")))), idmap.get((wi, str(e.get("target"))))
            if not s_ or not t_ or s_ == t_ or (s_, t_, e.get("relation")) in seen:
                continue
            seen.add((s_, t_, e.get("relation")))
            edges.append({**e, "id": f"e{len(edges) + 1}", "source": s_, "target": t_})
    return {"concepts": concepts, "lineage": lineage, "supersedes": supersedes, "edges": edges}


def _live_windowed(video_id: str, url: str, duration: Optional[int], notes: list[str]) -> Optional[tuple[dict, bool]]:
    """Returns (merged, complete) or None if every window failed."""
    wins = plan_windows(duration)
    gemini_media.client()  # init the genai client before threads
    def run(w):
        a, b = w
        scope = (f"This segment covers seconds {a}-{b} of the full video (the video clip you see starts at 0:00 but corresponds to absolute time {a}s). "
                 f"All start_s, end_s and at_s values MUST be absolute seconds in the full video (clip time + {a}). "
                 f"Return 5-8 concepts covering this segment.") if len(wins) > 1 or duration else "Return 8-12 concepts covering the first hour."
        prompt = LIVE_PROMPT.replace("{scope}", scope)
        d = gemini_media.generate(config.MODELS["discovery"], prompt, video_url=url, window=(a, b))
        return d if isinstance(d, dict) and d.get("concepts") else None, gemini_media.generate.err
    with ThreadPoolExecutor(max_workers=len(wins)) as ex:
        jobs = [usage.carry(run) for _ in wins]          # each window's thread keeps who asked and why (see usage.carry)
        outs = list(ex.map(lambda j_w: j_w[0](j_w[1]), zip(jobs, wins)))
    results = [(a, b, d) for (a, b), (d, _) in zip(wins, outs)]
    for (a, b), (d, err) in zip(wins, outs):
        if d is None:
            notes.append(f"coverage gap: {a}-{b}s: {err or 'empty/invalid response'}")
    ok = [r for r in results if r[2]]
    if not ok:
        return None
    merged = merge_windows(results)
    end = duration or wins[-1][1]
    notes.append(f"coverage: 0-{end}s in {len(wins)} window{'s' if len(wins) != 1 else ''}" if len(ok) == len(wins)
                 else f"coverage: partial, {len(ok)}/{len(wins)} windows of 0-{end}s")
    return merged, len(ok) == len(wins)


def build_graph(video_id: str, meta: dict, notes: list[str]) -> dict:
    title, channel = meta.get("title") or f"YouTube video {video_id}", meta.get("channel") or "unknown"
    url = f"https://www.youtube.com/watch?v={video_id}"
    live, duration = None, None
    if gemini_media.enabled():
        duration = video_duration(video_id)
        if duration is None:
            notes.append("watch-page duration unavailable; single 0-3600s window")
        live = _live_windowed(video_id, url, duration, notes)
    if live:
        merged, complete = live
        g = {"video": {"video_id": video_id, "title": title, "channel": channel, "duration_s": duration or 0, "url": url},
             "session": None, **merged, "source": "live", "match": {"score": 0, "reasons": []}, "notes": notes}
        if not g["video"]["duration_s"]:
            g["video"]["duration_s"] = int(max(c.get("end_s", 0) for c in g["concepts"]))
        g["timeline_tracks"] = _tracks(g)
        if not complete:
            g["_partial"] = True
        return g
    if gemini_media.enabled():
        notes.append(f"live Gemini discovery failed ({gemini_media.generate.err}); fell back to fixture")
    fx = config.FIXTURES_DIR / f"{video_id}.json"
    if fx.exists():
        g = json.loads(fx.read_text())
        g["video"]["title"], g["video"]["channel"] = title, channel
        g["notes"] = list(g.get("notes", [])) + notes
    else:
        g = generic_fixture(video_id, title, channel)
        g["notes"] += notes
    return g


def enrich_lineage(g: dict) -> dict:
    """Second pass: Google-Search-grounded lineage (earlier papers / OSS / blogs) so the Research/Blog track and
    UPDATES_PRIOR_BELIEF alerts have real, linkable sources. Runs once per cached graph; never raises."""
    if any(str(n).startswith("lineage:") for n in g.get("notes", [])):
        return g
    cmap = {c["id"]: c for c in g["concepts"]}
    listing = "\n".join(f'- id={c["id"]}: {c["label"]} - {c["summary"][:160]}' for c in g["concepts"][:14])
    prompt = ("These concepts were presented in a 2026 AWS re:Invent talk. For each one where you can FIND, via search, a real earlier "
              "RESEARCH_PAPER, OSS_PROJECT or ENGINEERING_BLOG that preceded it (published before December 2026), give it. "
              "Only include entries you verified through search results with a working URL; skip any concept you are unsure about. "
              'Return ONLY JSON: {"lineage":[{"concept_id":str,"kind":"RESEARCH_PAPER|OSS_PROJECT|ENGINEERING_BLOG","title":str,"url":str,"year":int}]}\n' + listing)
    out = gemini_media.generate(config.MODELS["discovery"], prompt, grounding=True)
    items = (out or {}).get("lineage") if isinstance(out, dict) else None
    good = []
    for it in items or []:
        try:
            if it["concept_id"] in cmap and it["kind"] in ("RESEARCH_PAPER", "OSS_PROJECT", "ENGINEERING_BLOG") \
                    and str(it["url"]).startswith("http") and it["title"]:
                good.append({"id": f"l{len(good) + 1}", "concept_id": it["concept_id"], "kind": it["kind"], "title": str(it["title"])[:140],
                             "url": it["url"], "year": int(it["year"]), "at_s": cmap[it["concept_id"]]["start_s"]})
        except Exception:
            continue
    g["lineage"] = good[:6]
    g["timeline_tracks"] = _tracks(g)
    g.setdefault("notes", []).append(f"lineage: {len(g['lineage'])} grounded sources" if good else f"lineage: none verified ({gemini_media.generate.err or 'no results'})"[:160])
    return g


def discover(req: dict) -> dict:
    """Pick a talk (forced video_id, configured default, or best RSS match), build its graph and save it.
    Cached by the normalised request; degraded or partial results are saved but not cached."""
    norm = {"channel": (req.get("youtube_channel_url") or config.DEFAULT_CHANNEL_URL).rstrip("/"),
            "event": (req.get("event_url") or config.DEFAULT_EVENT_URL).rstrip("/"),
            "video": req.get("video_id") or "", "default": config.DEFAULT_VIDEO_ID, "model": config.MODELS["discovery"], "topic": (req.get("topic") or "").strip().lower()}
    key = "discover:" + hashlib.sha1(json.dumps([norm, gemini_media.enabled()], sort_keys=True).encode()).hexdigest()[:16]
    cached = store.kv_get(key)
    if cached and cached.get("video", {}).get("video_id"):
        if gemini_media.enabled() and cached.get("source") == "live" and not any(str(n).startswith("lineage:") for n in cached.get("notes", [])):
            cached = enrich_lineage(cached)
            store.kv_put(key, cached)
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
            reasons.append("default demo video (configured default; see oEmbed title reasons)")
            alts = [f"{c['title']} ({c['published']})" for _, c in scored[:3] if c['video_id'] != best['video_id']]
            notes.append(f"RSS top alternates by score: {alts}" if alts else ("RSS gave no alternates" if candidates else "RSS unavailable; used hardcoded default video match"))
        elif scored and scored[0][0][0] >= 0.5:
            (score, why), best = scored[0]
            reasons += why + ["best-scoring RSS candidate"]
        else:
            best = {"video_id": config.DEFAULT_VIDEO_ID, "title": "", "published": ""}
            score = 0.9
            reasons.append("configured default demo video used (no RSS candidate matched strongly)")
            notes.append("no RSS candidate matched strongly" if candidates else "RSS unavailable; used hardcoded default video match")
    vid = best["video_id"]

    meta = {"title": best.get("title"), "channel": None}
    oe = oembed(vid)
    if oe:
        meta = {"title": oe.get("title"), "channel": oe.get("author_name")}
        reasons.append("oEmbed confirmed video exists")
        sc, why = score_candidate({"title": oe.get("title", ""), "published": best.get("published", "")}, topic)
        reasons += [f"oEmbed title: {w}" for w in why]
    else:
        notes.append("oEmbed fetch failed; title/channel unverified")

    if gemini_media.enabled():
        guard.spend("parse")  # cache miss: a real Gemini parse is about to run; count it against today's budget
    g = build_graph(vid, meta, notes)
    g["match"] = {"score": score, "reasons": reasons}
    g["notes"] = list(dict.fromkeys(g["notes"]))
    partial = g.pop("_partial", False)
    if gemini_media.enabled() and g.get("source") == "live":
        g = enrich_lineage(g)
    store.put_graph(vid, g)
    if not partial and not (gemini_media.enabled() and g["source"] == "fixture"):  # don't cache degraded results
        store.kv_put(key, g)
    return g
