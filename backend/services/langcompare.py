"""P4 Lang Compare: find same-event videos in another language, profile both with Gemini (by URL), compare.
Never raises: every live step degrades to a clearly-marked fixture."""
import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

import httpx

from .discovery import YT_COOKIE

from .. import config, guard
from . import gemini_media, usage
from .store import cached, store

SEEDS = {
    "zh": [{"en": "Q4zmoZfJdEs", "video_id": "EppbuUW2aNY", "channel": "404K", "duration_s": 628}],
    "ja": [{"en": "4AiKCcx825g", "video_id": "duKQWmQvZlU", "channel": "Classmethod", "duration_s": 431},
           {"en": "Q4zmoZfJdEs", "video_id": "9gaNrMCXM7A", "channel": "ねころびAWS", "duration_s": 336}],
}
KEYWORDS = {"zh": ["中文", "主题演讲", "重点"], "ja": ["基調講演", "まとめ", "速報"]}
_UA = {"user-agent": "Mozilla/5.0", "accept-language": "en"}


# ---------- helpers ----------
def script_of(text: str) -> str:
    kana = len(re.findall(r"[぀-ヿ]", text))
    han = len(re.findall(r"[一-鿿]", text))
    if kana:
        return "ja"
    if han:
        return "zh"
    return "other"


def _parse_age_ok(published: Optional[str]) -> bool:
    """publishedTimeText like '3 days ago'. Window starts Nov 30 2026; today ~Dec 5 2026, so <= ~2 weeks is plausible."""
    if not published:
        return True
    m = re.search(r"(\d+)\s*(second|minute|hour|day|week|month|year)", published)
    if not m:
        return True
    n, u = int(m.group(1)), m.group(2)
    return u in ("second", "minute", "hour") or (u == "day" and n <= 14) or (u == "week" and n <= 2)


def _dur(s: Optional[str]) -> Optional[int]:
    if not s:
        return None
    try:
        p = [int(x) for x in s.split(":")]
        return sum(v * 60 ** i for i, v in enumerate(reversed(p)))
    except Exception:
        return None


def yt_search(q: str) -> list[dict]:
    try:
        r = httpx.get("https://www.youtube.com/results", params={"search_query": q, "hl": "en"}, headers={**_UA, **YT_COOKIE}, timeout=15, follow_redirects=True)
        m = re.search(r"var ytInitialData = (\{.*?\});</script>", r.text)
        if not m:
            return []
        out: list[dict] = []

        def walk(o):
            if isinstance(o, dict):
                if "videoRenderer" in o:
                    v = o["videoRenderer"]
                    try:
                        out.append({"video_id": v["videoId"], "title": v["title"]["runs"][0]["text"],
                                    "channel": v.get("ownerText", {}).get("runs", [{}])[0].get("text"),
                                    "published": v.get("publishedTimeText", {}).get("simpleText"),
                                    "duration_s": _dur(v.get("lengthText", {}).get("simpleText"))})
                    except Exception:
                        pass
                for x in o.values():
                    walk(x)
            elif isinstance(o, list):
                for x in o:
                    walk(x)
        walk(json.loads(m.group(1)))
        return out
    except Exception:
        return []


def _length_of(vid: str) -> Optional[int]:
    """Real length from the watch page, through discovery._get (consent cookie, SSRF guard)."""
    from .discovery import video_duration
    return video_duration(vid)


def _title_of(vid: str) -> Optional[dict]:
    try:
        r = httpx.get(f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={vid}&format=json", headers=_UA, timeout=8)
        return r.json() if r.status_code == 200 else None
    except Exception:
        return None


def _youtube_title(vid: str) -> str:
    """The real YouTube title (Gemini's own summary title can be wrong, e.g. the wrong year)."""
    return ((_title_of(vid) or {}).get("title")) or ""


# ---------- pairs/find ----------
def find_pairs(video_id: str, languages: Optional[list[str]] = None) -> dict:
    """Cached wrapper: the search + Gemini confirmation is slow, and the UI probes this endpoint on every page load."""
    langs = ",".join(sorted(l for l in (languages or ["zh", "ja"])))
    key = f"pairs:v2:{video_id or 'default'}:{langs}"  # v2: plain-language reasons; older entries had internal labels
    return cached(key, lambda: _search_pairs(video_id, languages),
                  valid=lambda hit: bool(hit and hit.get("pairs")),
                  store_if=lambda res: bool(res.get("pairs")) and not _degraded(res))


def _search_pairs(video_id: str, languages: Optional[list[str]]) -> dict:
    """A cache miss: a YouTube search and a Gemini judgement are about to run, so count one against today's shared budget."""
    if gemini_media.enabled():
        guard.spend("pairs")
    return _find_pairs_uncached(video_id, languages)


def _degraded(res: dict) -> bool:
    """A quota-limited or failed lookup: worth returning, not worth caching."""
    return any(("429" in n) or ("failed" in n.lower()) or ("RESOURCE_EXHAUSTED" in n) for n in res.get("notes", []))


LANG_NAME = {"zh": "Chinese", "ja": "Japanese"}


def _duration_gate(pair: dict, en_dur: Optional[int]) -> dict:
    """Same-presentation pairs have similar lengths. Ratio >1.5x or <0.67x vs the English video => a RECAP, not a dub.
    The length says what kind of video it is, not whether it covers the same event, so confidence is left alone."""
    d = pair.get("duration_s")
    if not en_dur or not d:
        return pair
    ratio = d / en_dur
    pair["duration_ratio"] = round(ratio, 3)
    if ratio > 1.5 or ratio < 0.67:
        n = max(ratio, 1 / ratio)
        pair["relation"] = "RECAP"
        pair["reasons"] = [r for r in pair.get("reasons", []) if r] + [f"{n:.0f}× {'shorter' if ratio < 1 else 'longer'} than the English talk"]
    return pair


def _seed_pairs(en_id: str, lang: str, title_en: str) -> list[dict]:
    out = []
    for s in SEEDS.get(lang, []):
        if s["en"] == en_id:
            out.append({"lang": lang, "video_id": s["video_id"], "title": f"{LANG_NAME.get(lang, lang.upper())} recap of the keynote", "channel": s["channel"],
                        "duration_s": s["duration_s"], "relation": "RECAP", "confidence": 0.9, "seed": True,
                        "reasons": ["checked by hand: covers this keynote", f"a recap in {LANG_NAME.get(lang, lang)}, not a translation of the talk"]})
    if not out and SEEDS.get(lang):
        s = SEEDS[lang][0]
        out.append({"lang": lang, "video_id": s["video_id"], "title": f"{LANG_NAME.get(lang, lang.upper())} recap of another talk at the event", "channel": s["channel"],
                    "duration_s": s["duration_s"], "relation": "RECAP", "confidence": 0.3, "seed": True,
                    "reasons": ["not checked against this English talk; it may cover a different session"]})
    return out


def _judge(en_id: str, title_en: str, cands: list[dict], lang: str) -> dict:
    """Gemini confirms language + relation. Returns {video_id: {lang_ok, relation, confidence, reason}}."""
    prompt = (f"English source video: https://www.youtube.com/watch?v={en_id} titled {title_en!r} (AWS re:Invent 2026).\n"
              f"Candidate {lang} videos (YouTube titles may be machine-localised, so judge by the actual video):\n"
              + "\n".join(f"- {c['video_id']} | {c['title']} | {c['channel']} | {c['duration_s']}s" for c in cands)
              + f"\nFor each, decide if its spoken language is '{lang}' and its relation to the English video: DUB, OFFICIAL_LOCAL, RECAP, SAME_EVENT or UNRELATED. "
              'Return ONLY JSON: [{"video_id":str,"lang_ok":bool,"relation":str,"confidence":0-1,"reason":str}]')
    res = gemini_media.generate(config.MODELS["discovery"], prompt, grounding=True)
    if isinstance(res, dict):
        res = res.get("results") or []
    return {r["video_id"]: r for r in res if isinstance(r, dict) and r.get("video_id")} if isinstance(res, list) else {}


def _find_pairs_uncached(video_id: str, languages: Optional[list[str]] = None) -> dict:
    langs = [l for l in (languages or ["zh", "ja"]) if l in KEYWORDS]
    notes: list[str] = []
    meta = _title_of(video_id)
    title_en = (meta or {}).get("title") or ""
    if not title_en:
        notes.append("could not fetch English title; used generic query")
    base = title_en or "AWS re:Invent 2026 keynote"
    pairs: list[dict] = []
    for lang in langs:
        found: dict[str, dict] = {}
        try:
            for kw in KEYWORDS[lang]:
                for c in yt_search(f"{base} {kw}")[:10]:
                    if c["video_id"] == video_id or c["video_id"] in found:
                        continue
                    if script_of(c["title"]) != lang or not _parse_age_ok(c["published"]):
                        continue
                    found[c["video_id"]] = c
        except Exception as e:
            notes.append(f"{lang}: search failed {type(e).__name__}")
        cands = list(found.values())[:6]
        verified: list[dict] = []
        if cands:
            j = _judge(video_id, title_en, cands, lang)
            if not j:
                notes.append(f"{lang}: {len(cands)} title-script candidates but Gemini confirmation failed ({gemini_media.generate.err}); not trusted")
            for c in cands:
                r = j.get(c["video_id"])
                if r and r.get("lang_ok") and r.get("relation") not in (None, "UNRELATED") and float(r.get("confidence") or 0) >= 0.5:
                    verified.append({"lang": lang, "video_id": c["video_id"], "title": c["title"], "channel": c["channel"],
                                     "duration_s": c["duration_s"], "relation": r["relation"], "confidence": round(float(r["confidence"]), 2),
                                     "reasons": [f"title script is {lang}", "uploaded in window (after 2026-11-30)", str(r.get("reason", ""))[:160]]})
        else:
            notes.append(f"{lang}: no live {lang}-script candidates in window")
        pairs += verified
        have = {p["video_id"] for p in pairs}
        pairs += [p for p in _seed_pairs(video_id, lang, title_en) if p["video_id"] not in have]
    en_dur = _length_of(video_id)
    pairs = [_duration_gate(p, en_dur) for p in pairs]
    live_n = sum(1 for p in pairs if not p.get("seed"))  # hand-checked pairs carry seed=True
    return {"pairs": pairs, "source": "live" if live_n else "fixture", "notes": notes + [f"{live_n} live-verified, {len(pairs) - live_n} seed pairs"]}


# ---------- compare ----------
PROFILE_PROMPT = """Watch this video and return ONLY JSON:
{"title":str,"duration_s":number,"summary_en":"3-4 sentence summary, ALWAYS in English",
 "concepts":[{"id":"c1","label":"label in the video's ORIGINAL language","english_label":"English label","summary":"1-2 sentences in English","start_s":number,"end_s":number}],
 "case_studies":[{"name":"customer/company name as stated","industry":str,"claim":"specific claim made about them","at_s":number}],
 "density":{"slides_per_min":number,"words_per_slide":number,"text_heavy_pct":"0-100 share of slides that are text-heavy","visual_style":str,"evidence":"one sentence on what you observed"}}
6-12 concepts. Only include case studies actually shown or stated; use [] if none. Do not invent facts."""


def _profile(vid: str, lang: str, window_s: int) -> Optional[dict]:
    url = f"https://www.youtube.com/watch?v={vid}"
    d = gemini_media.generate(config.MODELS["discovery"], PROFILE_PROMPT, video_url=url, window=(0, window_s))
    if not isinstance(d, dict) or not d.get("concepts"):
        return None
    for i, c in enumerate(d["concepts"]):
        c.setdefault("id", f"c{i+1}")
        c.setdefault("english_label", c.get("label", ""))
    return d


def _toks(c):
    return set(re.findall(r"[a-z0-9]{3,}", (c.get("english_label", "") + " " + c.get("label", "")).lower()))


def align(ca: list[dict], cb: list[dict], thr: float = 0.72) -> tuple[list, list, list, str]:
    texts = lambda cs: [f"{c.get('english_label','')}. {c.get('summary','')}" for c in cs]
    emb = gemini_media.embed(texts(ca) + texts(cb)) if ca and cb else None
    if emb and len(emb) == len(ca) + len(cb):
        ea, eb = emb[:len(ca)], emb[len(ca):]
        sim = lambda i, j: gemini_media.cosine(ea[i], eb[j])
        how = "gemini-embedding-2"
    else:
        sim = lambda i, j: (lambda x, y: len(x & y) / len(x | y) if x | y else 0.0)(_toks(ca[i]), _toks(cb[j]))
        how = "token-overlap"
        thr = min(thr, 0.3)
    pairs = sorted(((sim(i, j), i, j) for i in range(len(ca)) for j in range(len(cb))), reverse=True)
    ua, ub, out = set(), set(), []
    for s, i, j in pairs:
        if s < thr:
            break
        if i in ua or j in ub:
            continue
        ua.add(i); ub.add(j)
        out.append({"a_id": ca[i]["id"], "b_id": cb[j]["id"], "similarity": round(s, 3)})
    return out, [c for i, c in enumerate(ca) if i not in ua], [c for j, c in enumerate(cb) if j not in ub], how


def _case_shared(a: list[dict], b: list[dict]) -> list[dict]:
    norm = lambda s: re.sub(r"[^a-z0-9]", "", (s or "").lower())
    nb = {norm(x.get("name")): x["name"] for x in b if norm(x.get("name"))}
    return [{"name": x["name"]} for x in a if norm(x.get("name")) in nb]


def _diff_llm(pa: dict, pb: dict, only_a: list, only_b: list) -> Optional[dict]:
    brief = lambda p: {"summary": p.get("summary_en"), "concepts": [c.get("english_label") for c in p["concepts"]],
                       "density": p.get("density"), "cases": [c.get("name") for c in p.get("case_studies", [])]}
    prompt = ("Compare two videos of the same event in different languages. Return ONLY JSON "
              '{"framing":[{"aspect":str,"a":str,"b":str}],"takeaways":[str]} with 3-4 framing contrasts and 3 takeaways, in English. '
              f"A={json.dumps(brief(pa), ensure_ascii=False)}\nB={json.dumps(brief(pb), ensure_ascii=False)}\n"
              f"Only in A: {[c.get('english_label') for c in only_a]}\nOnly in B: {[c.get('english_label') for c in only_b]}")
    r = gemini_media.generate(config.MODELS["diff"], prompt)
    return r if isinstance(r, dict) and r.get("framing") else None


def _fixture(a_id: str, b_id: str, a_lang: str, b_lang: str, notes: list[str]) -> dict:
    ph = "PLACEHOLDER: not extracted from the video. "
    mk = lambda vid, lang, labels: {"video_id": vid, "lang": lang, "title": f"Placeholder profile ({lang})", "duration_s": 0,
        "summary_en": ph + "Illustrative profile so the UI can render; enable Vertex AI for real analysis.",
        "concepts": [{"id": f"c{i+1}", "label": f"[{lang}] {l}", "english_label": l, "summary": ph + l, "start_s": i * 60, "end_s": i * 60 + 60} for i, l in enumerate(labels)]}
    pa = mk(a_id, a_lang, ["Agentic AI", "Serverless compute", "Custom silicon", "Data foundation"])
    pb = mk(b_id, b_lang, ["Agentic AI", "Custom silicon", "Customer stories"])
    al, oa, ob, _ = align(pa["concepts"], pb["concepts"], 0.3)
    dens = lambda s, w, t, st: {"slides_per_min": s, "words_per_slide": w, "text_heavy_pct": t, "visual_style": st, "evidence": ph}
    cs = lambda n: [{"name": f"Placeholder customer {n}", "industry": "n/a", "claim": ph + "no claim asserted", "at_s": 0}]
    return {"a": pa, "b": pb, "aligned": al, "only_a": oa, "only_b": ob,
            "density": {"a": dens(3.0, 20, 30, "placeholder"), "b": dens(4.0, 12, 20, "placeholder")},
            "case_studies": {"a": cs("A"), "b": cs("B"), "shared": []},
            "framing": [{"aspect": "Scope (placeholder)", "a": ph + "full-length talk", "b": ph + "short recap"}],
            "takeaways": [ph + "Recaps typically cover fewer topics than the original.", ph + "Compare slide density once live analysis is enabled."],
            "source": "fixture", "notes": notes + ["placeholder result; makes no claims about the real videos"]}


def compare(a_id: str, b_id: str, a_lang: str = "en", b_lang: Optional[str] = None, window_s: int = 900) -> dict:
    b_lang = b_lang or next((l for l, ss in SEEDS.items() if any(s["video_id"] == b_id for s in ss)), None) or "zh"
    key = f"compare:{a_id}:{b_id}"
    c = store.kv_get(key)
    if c and c.get("a"):
        return c
    notes: list[str] = []
    if gemini_media.enabled():
        guard.spend("compare")   # a cache miss: two video reads are about to run, so count one against today's shared budget (429 once it is gone)
        try:
            gemini_media.client()  # init once before threads (lazy-init race closes the shared httpx client)
            with ThreadPoolExecutor(2) as ex:
                fa = ex.submit(usage.carry(_profile), a_id, a_lang, window_s)    # the pool's threads keep who asked and why (see usage.carry)
                fb = ex.submit(usage.carry(_profile), b_id, b_lang, window_s)
                da, db = fa.result(), fb.result()
        except Exception as e:
            da = db = None
            gemini_media.generate.err = f"{type(e).__name__}: {e}"[:200]
        if da and db:
            pa = {"video_id": a_id, "lang": a_lang, "title": _youtube_title(a_id) or da.get("title") or "", "duration_s": int(da.get("duration_s") or 0),
                  "concepts": da["concepts"], "summary_en": da.get("summary_en", "")}
            pb = {"video_id": b_id, "lang": b_lang, "title": _youtube_title(b_id) or db.get("title") or "", "duration_s": int(db.get("duration_s") or 0),
                  "concepts": db["concepts"], "summary_en": db.get("summary_en", "")}
            al, oa, ob, how = align(pa["concepts"], pb["concepts"])
            ca, cb = da.get("case_studies") or [], db.get("case_studies") or []
            d = _diff_llm({**pa, "density": da.get("density"), "case_studies": ca}, {**pb, "density": db.get("density"), "case_studies": cb}, oa, ob)
            if not d:
                notes.append(f"framing/takeaways via {config.MODELS['diff']} failed ({gemini_media.generate.err}); left empty")
            notes.append(f"profiled first {window_s}s per video via YouTube URL; alignment: {how}")
            res = {"a": pa, "b": pb, "aligned": al, "only_a": oa, "only_b": ob,
                   "density": {"a": da.get("density") or {}, "b": db.get("density") or {}},
                   "case_studies": {"a": ca, "b": cb, "shared": _case_shared(ca, cb)},
                   "framing": (d or {}).get("framing", []), "takeaways": (d or {}).get("takeaways", []),
                   "source": "live", "notes": notes}
            if d and how != "token-overlap":  # don't cache degraded (quota-limited) results
                store.kv_put(key, res)
            return res
        notes.append(f"live profile failed ({'A' if not da else 'B'} side; {gemini_media.generate.err}); fell back to fixture")
    else:
        notes.append("Vertex AI not configured; fixture mode")
    return _fixture(a_id, b_id, a_lang, b_lang, notes)


def known_pairs(video_id: str, lang: str) -> list[dict]:
    """Read-only: pairs already found for this English talk (hand-checked seeds, then saved searches), each marked
    `compared` when its comparison is saved. Never calls Gemini or YouTube."""
    out: dict[str, dict] = {}
    for s in SEEDS.get(lang, []):
        if s["en"] == video_id:
            out[s["video_id"]] = _seed_pairs(video_id, lang, "")[0]
    hit = store.kv_get(f"pairs:v2:{video_id or 'default'}:{lang}")
    for p in (hit or {}).get("pairs", []):
        if p.get("video_id") and (p.get("lang") or lang) == lang:
            out.setdefault(p["video_id"], p)
    res = []
    for b, p in out.items():
        c = store.kv_get(f"compare:{video_id}:{b}")
        res.append({**p, "compared": bool(c and c.get("a"))})
    return sorted(res, key=lambda p: (not p["compared"], -p.get("confidence", 0)))
