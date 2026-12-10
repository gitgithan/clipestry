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


def rank(about: str, talks: list[dict]) -> dict[str, str]:
    """talks: [{video_id, title, abstract?, topics?}] -> {video_id: reason} for at most 6 talks, best first."""
    q = list(dict.fromkeys(tokens(about)))
    if not q or not talks:
        return {}
    shown = {}                                    # stem -> the word as the viewer typed it, for the reason
    for w in _WORD.findall(about.lower()):
        shown.setdefault(_stem(w), w)
    docs = []
    for t in talks:
        tf: Counter = Counter()
        for field, weight in ((t.get("title"), 3), (" ".join(t.get("topics") or []), 2), (t.get("abstract"), 1)):
            for w in tokens(field or ""):
                tf[w] += weight
        docs.append((t["video_id"], tf, sum(tf.values())))
    n = len(docs)
    avg = (sum(d[2] for d in docs) / n) or 1.0
    df = {w: sum(1 for _, tf, _ in docs if w in tf) for w in q}
    k1, b = 1.5, 0.75
    scored = []
    for vid, tf, length in docs:
        score, parts = 0.0, []
        for w in q:
            if not tf.get(w) or (n >= 20 and df[w] > n / 2):          # a word in over half the talks says nothing about which to pick
                continue
            idf = math.log(1 + (n - df[w] + 0.5) / (df[w] + 0.5))
            part = idf * tf[w] * (k1 + 1) / (tf[w] + k1 * (1 - b + b * length / avg))
            score += part
            parts.append((part, w))
        if score > 0:
            scored.append((score, vid, parts))
    scored.sort(key=lambda s: (-s[0], s[1]))
    out = {}
    for _, vid, parts in scored[:MAX_PICKS]:
        words = [shown.get(w, w) for _, w in sorted(parts, reverse=True)[:3]]
        out[vid] = ("Matches: " + ", ".join(words))[:90]
    return out
