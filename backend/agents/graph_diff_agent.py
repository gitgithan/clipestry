"""Analogies (P0), proactive tick + diff (P1)."""
import re

from .. import config
from ..services import gemini_media
from ..services.cloudflare_store import store

STOP = {"the", "and", "for", "with", "that", "that", "from", "into", "are", "its", "this", "can", "over", "than", "without", "alone", "using", "they"}


def toks(s: str) -> set[str]:
    return {w for w in re.findall(r"[a-z]{3,}", (s or "").lower()) if w not in STOP}


def _ctext(c: dict) -> str:
    return f"{c['label']} {c['summary']}"


def _overlap(a: dict, b: dict) -> float:
    ta, tb = toks(_ctext(a)), toks(_ctext(b))
    return len(ta & tb) / (len(ta | tb) or 1)


def _pick_anchor(c: dict, known: list[dict]) -> tuple[dict | None, bool]:
    """Returns (anchor, via_embeddings). Embeddings when a key exists (P3), else token overlap."""
    if not known:
        return None, False
    vecs = gemini_media.embed([_ctext(c)] + [_ctext(k) for k in known]) if gemini_media.enabled() else None
    if vecs and len(vecs) == len(known) + 1:
        import math
        def cos(x, y):
            return sum(p * q for p, q in zip(x, y)) / ((math.sqrt(sum(p * p for p in x)) * math.sqrt(sum(q * q for q in y))) or 1)
        best = max(range(len(known)), key=lambda i: cos(vecs[0], vecs[i + 1]))
        return known[best], True
    scored = sorted(known, key=lambda k: (-_overlap(c, k), -(k["id"] in c.get("related", [])), k["label"]))
    # prefer an explicitly related concept on ties/zero overlap
    rel = [k for k in known if k["id"] in c.get("related", [])]
    if _overlap(c, scored[0]) == 0 and rel:
        return rel[0], False
    return scored[0], False


def analogies(session_id: str, graph: dict, concept_ids: list[str] | None) -> list[dict]:
    kn = {k["concept_id"]: k["state"] for k in store.get_knowledge(session_id)}
    cmap = {c["id"]: c for c in graph["concepts"]}
    known = [cmap[i] for i, s in kn.items() if s == "known" and i in cmap]
    targets = [cmap[i] for i in (concept_ids or [c["id"] for c in graph["concepts"] if kn.get(c["id"]) != "known"]) if i in cmap]
    out = []
    for c in targets:
        anchor, emb = _pick_anchor(c, [k for k in known if k["id"] != c["id"]])
        if anchor:
            text = (f"If you already know {anchor['label']}, think of {c['label']} as the next step: "
                    f"{anchor['label']} covers {anchor['summary'].rstrip('.').lower()}; "
                    f"{c['label']} builds on that idea by {c['summary'].rstrip('.').lower()}.")
            out.append({"concept_id": c["id"], "anchor_concept_id": anchor["id"], "anchor_label": anchor["label"],
                        "text": text, "source": "live" if emb else "fixture"})
        else:
            out.append({"concept_id": c["id"], "anchor_concept_id": None, "anchor_label": "",
                        "text": f"{c['label']}: {c['summary']} Mark something you already know to get a tailored bridge.",
                        "source": "fixture"})
    return out
