"""Rank talks for a typed description with plain word matching (BM25). No API call, no stored state, the same input gives the same output.

A talk's words are its title (weighted 3), its topics if it is parsed (2) and the start of its description (1). The reason shown on the
card is the words that matched, so it is always true.
"""
import math
import re
from collections import Counter

# Words that say what the viewer wants to do, not what they work on, plus ordinary filler.
_STOP = set("""a about after all also am an and any are as at be been being but by can could do does for from get got had has have how i if in into is it
its just like me more most my no not of on one or our out so some than that the their them then there these they this to up us use used using very was we
were what when where which who will with would you your want wants wanted learn learning learned know interested interest run running runs work working
works engineer engineers developer developers build builds building built help helps new talk session sessions""".split())
_WORD = re.compile(r"[a-z0-9]+")
MAX_PICKS = 6


def _stem(w: str) -> str:
    """A light, symmetric suffix strip (queries and talks go through the same one), so 'chips' meets 'chip' and 'clusters' meets 'cluster'."""
    for suf in ("ing", "ies", "es", "ed", "s"):
        if len(w) > len(suf) + 2 and w.endswith(suf):
            return w[: -len(suf)] + ("y" if suf == "ies" else "")
    return w


def tokens(text: str) -> list[str]:
    return [_stem(w) for w in _WORD.findall((text or "").lower()) if w not in _STOP and len(w) > 1]


RELATED_WEIGHT = 0.6      # a related term counts less than a word the viewer typed


def matched_words(about: str, text: str) -> list[str]:
    """The words the viewer typed (as typed) that also appear in `text`, in the order typed. Used to give a reason that is always true."""
    have = set(tokens(text))
    out: list[str] = []
    for w in _WORD.findall((about or "").lower()):
        if w not in _STOP and len(w) > 1 and _stem(w) in have and w not in out:
            out.append(w)
    return out


def rank(about: str, talks: list[dict], related: list[dict] | None = None) -> dict[str, str]:
    """talks: [{video_id, title, abstract?, topics?}] -> {video_id: reason} for at most 6 talks, best first.
    related: [{"word": "kafka", "terms": ["event streaming", ...]}], terms that stand for a word the viewer typed. A multi-word term
    counts only when every one of its words is in the talk. Without it only the typed words are used."""
    q = list(dict.fromkeys(tokens(about)))
    if not q or not talks:
        return {}
    shown = {}                                    # stem -> the word as the viewer typed it, for the reason
    for w in _WORD.findall(about.lower()):
        shown.setdefault(_stem(w), w)
    units = [{"label": shown.get(w, w), "toks": [w], "weight": 1.0} for w in q]      # what the viewer typed
    seen = {(w,) for w in q}
    for r in related or []:
        for term in r.get("terms") or []:
            toks = tuple(dict.fromkeys(tokens(term)))
            if toks and toks not in seen:
                seen.add(toks)
                units.append({"label": f"{term} (from {r.get('word', '')})", "toks": list(toks), "weight": RELATED_WEIGHT})
    docs = []
    for t in talks:
        tf: Counter = Counter()
        for field, weight in ((t.get("title"), 3), (" ".join(t.get("topics") or []), 2), (t.get("abstract"), 1)):
            for w in tokens(field or ""):
                tf[w] += weight
        docs.append((t["video_id"], tf, sum(tf.values())))
    n = len(docs)
    avg = (sum(d[2] for d in docs) / n) or 1.0
    df = {w: sum(1 for _, tf, _ in docs if w in tf) for u in units for w in u["toks"]}
    k1, b = 1.5, 0.75
    scored = []
    for vid, tf, length in docs:
        score, parts = 0.0, []
        for u in units:
            if not all(tf.get(w) for w in u["toks"]):
                continue
            if len(u["toks"]) == 1 and n >= 20 and df[u["toks"][0]] > n / 2:    # a word in over half the talks says nothing about which to pick
                continue
            part = u["weight"] * sum(math.log(1 + (n - df[w] + 0.5) / (df[w] + 0.5)) * tf[w] * (k1 + 1) / (tf[w] + k1 * (1 - b + b * length / avg)) for w in u["toks"])
            score += part
            parts.append((part, u["label"]))
        if score > 0:
            scored.append((score, vid, parts))
    scored.sort(key=lambda s: (-s[0], s[1]))
    out = {}
    for _, vid, parts in scored[:MAX_PICKS]:
        out[vid] = ("Matches: " + ", ".join(label for _, label in sorted(parts, reverse=True)[:3]))[:90]
    return out
