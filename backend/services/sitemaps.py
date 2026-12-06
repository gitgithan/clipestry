"""Find a conference site's sitemap, so we learn which session pages exist before reading any of them.

Deterministic and read-only (public GETs through discovery._get: SSRF guard, redirects checked, short timeout).
Order of attempts, cheapest first:
  1. robots.txt `Sitemap:` lines (the site says where it is);
  2. well-known paths at the site root;
  3. the same names under every path prefix of the pasted address (io.google/2026/explore -> /2026/explore/, /2026/, /),
     which is how year-scoped sitemaps such as /2026/sitemap.xml are found.
A hit must really parse as a sitemap: many conference sites answer 200 with their app page for any path, and robots.txt
sometimes names a file that does not exist; both are recorded in `tried`, never trusted.
"""
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Optional
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

from . import discovery

NAMES = ("sitemap.xml", "sitemap_index.xml", "sitemap-index.xml", "sitemap/sitemap.xml", "sitemaps/index/")
MAX_BYTES = 5_000_000
MAX_CHILDREN = 25       # child sitemaps read from one index
MAX_URLS = 5000
SESSION_WORDS = re.compile(r"session|talk|keynote|workshop|codelab|lab|speaker|agenda|schedule|video|watch|on-demand|ondemand|catalog|breakout|track", re.I)


def parse_sitemap(text: str) -> tuple[Optional[str], list[str]]:
    """('urlset' | 'index', [locations]) for a real sitemap; (None, []) for anything else (an HTML app page, an error page, junk)."""
    if not text or len(text) > MAX_BYTES or "<" not in text[:2000]:
        return None, []
    try:
        root = ET.fromstring(text.strip())
    except ET.ParseError:
        return None, []
    kind = {"urlset": "urlset", "sitemapindex": "index"}.get(root.tag.rsplit("}", 1)[-1])
    if not kind:
        return None, []
    locs = [(e.text or "").strip() for e in root.iter() if e.tag.rsplit("}", 1)[-1] == "loc"]
    return kind, [u for u in locs if u.startswith("http")]


def _fetch(url: str) -> tuple[Optional[int], str]:
    r = discovery._get(url)
    if r is None:
        return None, ""
    return r.status_code, (r.text if r.status_code == 200 else "")


def _fetch_all(urls: list[str], workers: int = 8) -> list[tuple[Optional[int], str]]:
    """Fetch many addresses at once; results keep the order of `urls`."""
    if len(urls) < 2:
        return [_fetch(u) for u in urls]
    with ThreadPoolExecutor(max_workers=min(workers, len(urls))) as ex:
        return list(ex.map(_fetch, urls))


def _candidates(url: str) -> list[str]:
    sp = urlsplit(url if "//" in url else "https://" + url)
    origin = f"{sp.scheme or 'https'}://{sp.netloc}"
    parts = [p for p in sp.path.split("/") if p]
    seen: list[str] = []
    for i in range(len(parts), -1, -1):                  # deepest folder first: /2026/explore/, /2026/, /
        base = origin + "/" + "/".join(parts[:i]) + ("/" if i else "")
        for n in NAMES:
            u = base + n
            if u not in seen:
                seen.append(u)
    return seen


def _robots_sitemaps(origin: str) -> list[str]:
    st, text = _fetch(origin + "/robots.txt")
    if st != 200 or "<html" in text[:500].lower():
        return []
    return [m.strip() for m in re.findall(r"(?im)^\s*sitemap:\s*(\S+)", text)]


def group_urls(urls: list[str]) -> list[dict]:
    """Group page addresses by shape (parent folder + leaf with digits folded to {n}), biggest first: `explore/technical-session-{n}` x43 shows
    what kinds of pages exist. When almost every leaf is unique (slugs), leaves collapse to `*` so the folders show instead."""
    def shapes(fold_leaf: bool) -> dict[str, list[str]]:
        groups: dict[str, list[str]] = {}
        for u in urls:
            segs = urlsplit(u).path.strip("/").split("/")
            leaf = "*" if fold_leaf else re.sub(r"\d+", "{n}", segs[-1])
            parent = re.sub(r"\d+", "{n}", segs[-2]) if len(segs) > 1 else ""
            groups.setdefault(f"{parent}/{leaf}" if parent else leaf, []).append(u)
        return groups
    groups = shapes(False)
    if len(urls) > 20 and len(groups) > len(urls) / 2:
        groups = shapes(True)
    out = [{"shape": k, "count": len(v), "example": v[0], "session_like": bool(SESSION_WORDS.search(k))} for k, v in groups.items()]
    return sorted(out, key=lambda g: -g["count"])


def find_sitemap(url: str) -> dict:
    """{found, sitemap, via, kind, urls[], groups[], tried[{url, result}], notes[]} for the site behind `url`."""
    sp = urlsplit(url if "//" in url else "https://" + url)
    origin = f"{sp.scheme or 'https'}://{sp.netloc}"
    tried: list[dict] = []
    notes: list[str] = []

    def attempt(u: str, via: str, fetched: Optional[tuple] = None) -> Optional[dict]:
        st, text = fetched or _fetch(u)
        kind, locs = parse_sitemap(text) if st == 200 else (None, [])
        tried.append({"url": u, "result": f"sitemap ({len(locs)} entries)" if kind else ("not a sitemap" if st == 200 else f"http {st}" if st else "unreachable")})
        if not kind:
            return None
        pages: list[str] = []
        children: list[str] = []
        if kind == "index":
            first = locs[:MAX_CHILDREN]
            for child, (st2, t2) in zip(first, _fetch_all(first)):      # all child sitemaps at once
                k2, l2 = parse_sitemap(t2) if st2 == 200 else (None, [])
                if k2 == "urlset":
                    children.append(child)
                    pages += l2
                elif k2 == "index":                       # one more level at most
                    second = l2[:MAX_CHILDREN]
                    for c2, (st3, t3) in zip(second, _fetch_all(second)):
                        k3, l3 = parse_sitemap(t3) if st3 == 200 else (None, [])
                        if k3 == "urlset":
                            children.append(c2)
                            pages += l3
                if len(pages) >= MAX_URLS:
                    break
            if len(locs) > MAX_CHILDREN:
                notes.append(f"index lists {len(locs)} sitemaps; read the first {MAX_CHILDREN}")
        else:
            pages = locs
        pages = list(dict.fromkeys(pages))[:MAX_URLS]
        return {"found": True, "sitemap": u, "via": via, "kind": kind, "children": children, "urls": pages, "groups": group_urls(pages)}

    for s in _robots_sitemaps(origin):
        hit = attempt(s, "robots.txt")
        if hit:
            return {**hit, "tried": tried, "notes": notes}
        notes.append(f"robots.txt names {s}, which is not a working sitemap")
    cands = _candidates(url)
    for c, got in zip(cands, _fetch_all(cands)):     # guesses are fetched together, then judged in order, deepest folder first
        hit = attempt(c, "guessed path", got)
        if hit:
            return {**hit, "tried": tried, "notes": notes}
    notes.append("no sitemap found: use the YouTube channel or playlist, or the event's own schedule page")
    return {"found": False, "sitemap": None, "via": None, "kind": None, "children": [], "urls": [], "groups": [], "tried": tried, "notes": notes}
