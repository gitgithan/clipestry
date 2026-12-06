"""SSRF guard, the YouTube consent cookie, input validation, and the store adapter's Firestore behaviour."""
import pytest

from backend.services import discovery
from backend.services.store import store


# ---- discovery._get ----
@pytest.mark.parametrize("url", ["http://127.0.0.1/admin", "http://localhost:8080/", "http://169.254.169.254/latest/meta-data/",
                                 "http://10.0.0.1/", "http://[::1]/", "http://metadata.google.internal/", "file:///etc/passwd",
                                 "ftp://example.com/x", "http://user:pw@example.com/"])
def test_get_refuses_non_public_urls(web, url):
    assert discovery._get(url) is None
    assert web.calls == []


def test_get_refuses_redirect_into_private_network(web):
    web.add(r"^https://public\.example\.com/start$", status=302, headers={"location": "http://10.1.2.3/secret"})
    assert discovery._get("https://public.example.com/start") is None
    assert web.urls() == ["https://public.example.com/start"]


def test_get_follows_public_redirects(web):
    web.add(r"^https://public\.example\.com/r$", status=301, headers={"location": "/final"})
    web.add(r"^https://public\.example\.com/final$", text="ok")
    r = discovery._get("https://public.example.com/r")
    assert r is not None and r.status_code == 200 and r.text == "ok"


def test_get_adds_consent_cookie_only_for_youtube(web):
    web.add(r".*", text="ok")
    discovery._get("https://www.youtube.com/watch?v=abcdefghijk")
    discovery._get("https://example.com/page")
    yt, other = web.calls
    assert "SOCS=" in yt["headers"].get("Cookie", "")
    assert "Cookie" not in other["headers"]
    assert other["headers"]["User-Agent"].startswith("Mozilla/5.0")


# ---- request validation ----
@pytest.mark.parametrize("url", ["http://127.0.0.1/", "http://localhost/", "http://169.254.169.254/latest", "http://192.168.1.1/",
                                 "ftp://example.com/", "http://metadata.google.internal/"])
def test_discover_rejects_private_event_url(client, web, url):
    r = client.post("/api/discover", json={"event_url": url})
    assert r.status_code == 422
    assert web.calls == []


@pytest.mark.parametrize("url", ["http://127.0.0.1/", "http://10.0.0.1/x", "http://[::1]/"])
def test_conference_rejects_private_event(client, web, url):
    for path in ("/api/conference/candidates", "/api/conference/scan"):
        r = client.post(path, json={"event": url})
        assert r.status_code == 422, path
    assert web.calls == []


def test_conference_accepts_public_event(client):
    r = client.post("/api/conference/candidates", json={"event": "https://reinvent.awsevents.com/"})
    assert r.status_code == 200


@pytest.mark.parametrize("body", [{"video_id": "tooshort"}, {"youtube_channel_url": "https://evil.example.com/@x"},
                                  {"topic": "x" * 201}])
def test_discover_rejects_bad_fields(client, body):
    assert client.post("/api/discover", json=body).status_code == 422


def test_channel_must_be_youtube(client):
    assert client.post("/api/conference/candidates", json={"channel": "http://127.0.0.1/"}).status_code == 422


# ---- store adapter: Firestore kv expiry ----
def _gcp(fake_firestore):
    from backend.services.store_gcp import GcpBackend
    g = GcpBackend.__new__(GcpBackend)
    g.db = fake_firestore
    return g


def test_gcp_kv_put_keep_stores_no_expiry(fake_firestore):
    g = _gcp(fake_firestore)
    g.kv_put("dur:abc", "123", keep=True)
    g.kv_put("pairs:v2:abc:zh", "{}")
    kept, normal = fake_firestore.data["kv"]["dur:abc"], fake_firestore.data["kv"]["pairs:v2:abc:zh"]
    assert "expires_at" not in kept
    assert "expires_at" in normal
    assert g.kv_get("dur:abc") == "123"


def test_store_passes_keep_to_firestore_and_mirrors_locally(monkeypatch, fake_firestore):
    monkeypatch.setattr(store, "gcp", _gcp(fake_firestore))
    store.kv_put("dur:XYZ", 42, keep=True)
    store.kv_put("other:key", {"a": 1})
    assert "expires_at" not in fake_firestore.data["kv"]["dur:XYZ"]
    assert "expires_at" in fake_firestore.data["kv"]["other:key"]
    assert store.local.kv_get("dur:XYZ") == "42"
    assert store.kv_get("other:key") == {"a": 1}


def test_gcp_kv_expired_entry_reads_as_missing(fake_firestore):
    from datetime import datetime, timedelta, timezone
    g = _gcp(fake_firestore)
    fake_firestore.data["kv"] = {"old": {"k": "old", "v": "1", "expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}}
    assert g.kv_get("old") is None


def test_store_put_graph_writes_firestore_and_resets_cache(monkeypatch, fake_firestore):
    from conftest import make_graph
    store.list_sessions()
    monkeypatch.setattr(store, "gcp", _gcp(fake_firestore))
    g = make_graph("gcpTalk0001", "GCP talk", [{"id": "c1", "label": "x", "start_s": 0}])
    store.put_graph("gcpTalk0001", g)
    doc = fake_firestore.data["sessions"]["gcpTalk0001"]
    assert doc["concepts"] == 1 and doc["title"] == "GCP talk"
    assert store.get_graph("gcpTalk0001") == g
    # the fake has no queries, so listing falls back to SQLite, which also has the new talk (cache was reset)
    assert "gcpTalk0001" in {r["id"] for r in store.list_sessions()}


def test_store_never_raises_when_firestore_breaks(monkeypatch):
    class Broken:
        def __getattr__(self, name):
            def boom(*a, **k):
                raise RuntimeError("down")
            return boom

    monkeypatch.setattr(store, "gcp", Broken())
    store.kv_put("k1", {"v": 1})
    assert store.kv_get("k1") == {"v": 1}
    assert store.get_graph("0wajYQ2eZGA")["video"]["video_id"] == "0wajYQ2eZGA"
    assert store.store_error and store.store_error.startswith("gcp: ")


def test_store_backend_sqlite_keeps_vertex_project_but_skips_gcp():
    import os, subprocess, sys
    code = "from backend import config; print(config.GCP_REQUESTED, bool(config.VERTEX_PROJECT))"
    def run(**env):
        e = {**os.environ, "GOOGLE_CLOUD_PROJECT": "proj", "STORE_BACKEND": "", **env}
        return subprocess.run([sys.executable, "-c", code], env=e, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL).stdout.strip()
    assert run() == "True True"
    assert run(STORE_BACKEND="sqlite") == "False True"
