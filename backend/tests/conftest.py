"""Test harness: no Gemini, no Google credentials, no network.

Environment is scrubbed before the backend is imported, the store falls back to local SQLite in a temp dir,
every module-level httpx call goes to a FakeWeb, and DNS resolves through a fake resolver
(so the SSRF guard can be exercised without touching the network)."""
import ipaddress
import os
import re
import socket
import tempfile
import threading
from pathlib import Path

import httpx
import pytest

# ---- scrub the environment before anything from backend/ is imported ----
for _k in ("GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT", "GCP_PROJECT", "STORE_BACKEND",
           "GCS_BUCKET", "YOUTUBE_API_KEY",
           "GOOGLE_APPLICATION_CREDENTIALS"):
    os.environ[_k] = ""   # present-but-empty: python-dotenv will not override it from a local .env

# Test-only limits (the real ones live in .env and the service settings). Set before import, overriding any local .env.
os.environ.update(LIMIT_PARSES_PER_DAY="100", LIMIT_YOUTUBE_UNITS_PER_DAY="100", LIMIT_EXPANSIONS_PER_DAY="50", LIMIT_COMPARES_PER_DAY="50", LIMIT_PAIR_SEARCHES_PER_DAY="50", LIMIT_SUGGESTIONS_PER_DAY="50", LIMIT_ANALOGIES_PER_DAY="50", LIMIT_GEMINI_CALLS="parse=50,compare=50,pairs=50,suggest=50,analogy=50,terms=50,wording=50,diff=50,translate=50,narrate=50", LIMIT_GEMINI_CALLS_PER_VISITOR_PER_DAY="500", LIMIT_NEW_PLAYLISTS_PER_DAY="3", LIMIT_PARSES_PER_VIEWER_PER_DAY="50", DEV_TOKEN="test-dev-token", USAGE_SALT="test-salt", LIMIT_STRIKES="3", LIMIT_PLAYLIST_TALKS="500",
                  LIMIT_RATES=",".join(f"{k}={3 if k == 'scan' else 1000}" for k in ("discover", "graph", "narrate", "translate", "compare", "pairs", "scan", "candidates", "diff", "analogies",
                                                             "suggest", "resolve", "request", "rank", "feedback", "all")))

_TMP = Path(tempfile.mkdtemp(prefix="clipestry-tests-"))

from backend import config  # noqa: E402

config.DATA_DIR = _TMP / "data"
config.ASSETS_DIR = _TMP / "assets"
config.DATA_DIR.mkdir(parents=True, exist_ok=True)
config.ASSETS_DIR.mkdir(parents=True, exist_ok=True)


# ---- fake network ----
_real_getaddrinfo = socket.getaddrinfo
PUBLIC_IP = "93.184.216.34"


def fake_getaddrinfo(host, port, *a, **k):
    h = (host.decode() if isinstance(host, bytes) else str(host or "")).strip("[]")
    try:
        ip = str(ipaddress.ip_address(h))
    except ValueError:
        ip = "127.0.0.1" if h in ("localhost",) or h.endswith(".localhost") else \
            "10.0.0.5" if h.endswith(".internal") else PUBLIC_IP
    fam = socket.AF_INET6 if ":" in ip else socket.AF_INET
    return [(fam, socket.SOCK_STREAM, 6, "", (ip, port or 0))]


class FakeWeb:
    """Stands in for httpx.get/post/put. Routes are regexes on the full URL; the last added route wins."""

    def __init__(self):
        self.routes: list[tuple[re.Pattern, dict]] = []
        self.calls: list[dict] = []
        self._lock = threading.Lock()

    def add(self, pattern: str, status: int = 200, text: str = "", headers: dict | None = None, json=None):
        self.routes.append((re.compile(pattern), {"status": status, "text": text, "headers": headers or {}, "json": json}))

    def urls(self, pattern: str = "") -> list[str]:
        return [c["url"] for c in self.calls if re.search(pattern, c["url"])]

    def get(self, url, params=None, headers=None, **_kw):
        full = str(httpx.URL(str(url), params=params)) if params else str(url)
        with self._lock:
            self.calls.append({"method": "GET", "url": full, "headers": dict(headers or {})})
        req = httpx.Request("GET", full)
        for pat, r in reversed(self.routes):
            if pat.search(full):
                if r["json"] is not None:
                    return httpx.Response(r["status"], json=r["json"], headers=r["headers"], request=req)
                return httpx.Response(r["status"], text=r["text"], headers=r["headers"], request=req)
        return httpx.Response(404, text="not found", request=req)

    def blocked(self, *a, **k):
        raise RuntimeError("network writes are blocked in tests")


# ---- app import (after env scrub and path redirect) ----
from backend import guard, main  # noqa: E402
from backend.agents import graph_diff_agent  # noqa: E402
from backend.services import conference  # noqa: E402
from backend.services.store import store  # noqa: E402

_TABLES = ("sessions", "concepts", "user_knowledge", "concept_diffs", "generated_assets", "kv")


@pytest.fixture(autouse=True)
def web(monkeypatch):
    """Every test: fresh fake web, fake DNS, empty store (re-seeded with the shipped pre-parsed talks), fresh limits."""
    fw = FakeWeb()
    monkeypatch.setattr(httpx, "get", fw.get)
    monkeypatch.setattr(httpx, "post", fw.blocked)
    monkeypatch.setattr(httpx, "put", fw.blocked)
    monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo)
    guard._public_host.cache_clear()
    guard._hits.clear()
    store._mem.clear()
    for t in _TABLES:
        store.local.sql(f"DELETE FROM {t}")
    monkeypatch.setattr(store, "gcp", None)
    monkeypatch.setattr(store, "gcp_error", None)
    store._sessions_cache = (0.0, [])
    main.seed_preparsed()
    graph_diff_agent._fired.clear()
    with conference._lock:
        conference._jobs.clear()
        conference._order.clear()
    yield fw
    guard._public_host.cache_clear()


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    with TestClient(main.app) as c:
        yield c


def make_graph(vid: str, title: str, concepts: list[dict], lineage=(), supersedes=(), edges=(), duration_s: int = 600) -> dict:
    """A small, valid graph. concepts: dicts with at least id, label, start_s."""
    cs = []
    for c in concepts:
        cs.append({"summary": f"About {c['label']}.", "end_s": c["start_s"] + 30, "kind": "CONCEPT", "level": 2, "related": [], **c})
    return {"video": {"video_id": vid, "title": title, "channel": "test", "duration_s": duration_s,
                      "url": f"https://www.youtube.com/watch?v={vid}"},
            "session": None, "concepts": cs, "lineage": list(lineage), "supersedes": list(supersedes),
            "edges": list(edges), "source": "fixture", "match": {"score": 0, "reasons": []}, "notes": []}


def rss_xml(entries: list[tuple[str, str, str]]) -> str:
    """entries: (video_id, title, published YYYY-MM-DD)"""
    body = "".join(f"<entry><yt:videoId>{v}</yt:videoId><title>{t}</title><published>{p}T10:00:00+00:00</published></entry>"
                   for v, t, p in entries)
    return ('<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" '
            'xmlns:yt="http://www.youtube.com/xml/schemas/2015">' + body + "</feed>")


def watch_page(seconds: int) -> str:
    return f'<html><script>var x = {{"videoDetails":{{"lengthSeconds":"{seconds}"}}}};</script></html>'


@pytest.fixture
def fake_firestore():
    return FakeFirestore()


class _Doc:
    def __init__(self, data):
        self._d = data
        self.exists = data is not None

    def to_dict(self):
        return dict(self._d) if self._d is not None else None

    def get(self, k):
        return (self._d or {}).get(k)


class _DocRef:
    def __init__(self, db, col, did):
        self.db, self.col, self.id = db, col, did

    def get(self, **_kw):
        return _Doc(self.db.data.get(self.col, {}).get(self.id))

    def set(self, data, **_kw):
        self.db.data.setdefault(self.col, {})[self.id] = dict(data)


class _Col:
    def __init__(self, db, name):
        self.db, self.name = db, name

    def document(self, did):
        return _DocRef(self.db, self.name, did)


class _Batch:
    def __init__(self):
        self.ops = []

    def set(self, ref, data):
        self.ops.append((ref, data))

    def commit(self, **_kw):
        for ref, data in self.ops:
            ref.set(data)


class FakeFirestore:
    """Just enough of google.cloud.firestore.Client for the kv cache and graph writes (no queries)."""
    project = "test-project"

    def __init__(self):
        self.data: dict[str, dict[str, dict]] = {}

    def collection(self, name):
        return _Col(self, name)

    def batch(self):
        return _Batch()
