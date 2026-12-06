"""Conference picker backend: resolve an address, request a conference, rank talk titles, and scan talks of catalogs. Offline: no Gemini, no real parse."""
import json

import pytest

from backend.services import catalog, conference, gemini_media, resolve, usage, youtube_api
from backend.services.store import store

LIST_ID = "PLabcdefghijklmn"
SHIPPED = "https://www.youtube.com/playlist?list=PLIivdWyY5sqLZY4WH03ns4Pt2B8VzE1fq"
PLAYLIST = f"https://www.youtube.com/playlist?list={LIST_ID}"


@pytest.fixture
def no_key(monkeypatch):
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)


def test_resolve_catalog_video_unknown_and_private(client, web, no_key):
    r = client.post("/api/catalog/resolve", json={"url": SHIPPED}).json()
    assert r == {"kind": "catalog", "id": "cloud-next-2026-sessions"}
    for u in ("https://www.youtube.com/watch?v=abcdefghijk", "https://youtu.be/abcdefghijk?t=4", "https://www.youtube.com/shorts/abcdefghijk"):
        assert client.post("/api/catalog/resolve", json={"url": u}).json() == {"kind": "video", "video_id": "abcdefghijk"}
    assert client.post("/api/catalog/resolve", json={"url": "https://unknown.example/conf"}).json() == {"kind": "unknown"}
    assert web.calls == []                                    # nothing was crawled
    for u in ("http://127.0.0.1/x", "http://localhost/", "not a url", "ftp://example.com/x"):
        assert client.post("/api/catalog/resolve", json={"url": u}).status_code == 422


def test_resolve_playlist_with_key_lists_every_video_and_caches(client, monkeypatch, web):
    calls = []
    monkeypatch.setenv("YOUTUBE_API_KEY", "x")
    monkeypatch.setattr(youtube_api, "playlist_items", lambda l, limit=None: calls.append(l) or [
        {"video_id": "aaaaaaaaaaa", "title": "One", "published": "", "channel": "c"}, {"video_id": "bbbbbbbbbbb", "title": "Two", "published": "", "channel": "c"}])
    monkeypatch.setattr(youtube_api, "playlist_title", lambda l: "My Conf")
    r = client.post("/api/catalog/resolve", json={"url": PLAYLIST}).json()
    c = r["catalog"]
    assert r["kind"] == "playlist" and r["id"] == c["id"] == f"playlist:{LIST_ID}"
    assert c["name"] == "My Conf" and c["complete"] is True and c["organizer"] is None and c["facets"] == [] and c["lane_field"] is None
    assert c["talks"][0] == {"id": "aaaaaaaaaaa", "title": "One", "track": None, "level": None, "speakers": [], "abstract": "",
                             "url": "https://www.youtube.com/watch?v=aaaaaaaaaaa", "video_id": "aaaaaaaaaaa", "provenance": "playlist", "attrs": {}, "parsed": False}
    client.post("/api/catalog/resolve", json={"url": PLAYLIST})
    assert calls == [LIST_ID]                                  # fetched once
    assert web.calls == []


def test_resolve_playlist_without_key_is_first_page_only(client, monkeypatch, no_key):
    monkeypatch.setattr(youtube_api, "playlist_items", lambda *a, **k: pytest.fail("no key"))
    monkeypatch.setattr(resolve.discovery, "fetch_playlist", lambda l: [{"video_id": "aaaaaaaaaaa", "title": "One", "published": ""}])
    c = client.post("/api/catalog/resolve", json={"url": PLAYLIST}).json()["catalog"]
    assert c["complete"] is False and c["name"] == "YouTube playlist" and "first" in c["note"] and len(c["talks"]) == 1


def test_unreadable_playlist_falls_back_to_the_video_or_unknown(client, monkeypatch, no_key):
    monkeypatch.setattr(resolve.discovery, "fetch_playlist", lambda l: [])
    assert client.post("/api/catalog/resolve", json={"url": PLAYLIST}).json() == {"kind": "unknown"}
    assert client.post("/api/catalog/resolve", json={"url": f"https://www.youtube.com/watch?v=abcdefghijk&list={LIST_ID}"}).json()["kind"] == "video"


def test_request_dedupes_and_stores_nothing_about_the_viewer(client, capsys):
    r1 = client.post("/api/catalog/request", json={"url": "https://Conf.example/2027/#top", "note": "please"}, headers={"x-forwarded-for": "9.9.9.9", "user-agent": "UA-secret"})
    r2 = client.post("/api/catalog/request", json={"url": "https://conf.example/2027"})
    assert r1.json() == {"ok": True, "count": 1} and r2.json() == {"ok": True, "count": 2}
    rows = store.local.sql("SELECT * FROM kv WHERE k LIKE 'conference-request:%'")
    assert len(rows) == 1
    dump = json.dumps(rows[0])
    assert "9.9.9.9" not in dump and "UA-secret" not in dump
    v = store.kv_get(rows[0]["k"])
    assert set(v) == {"url", "note", "first_seen", "count"} and v["url"] == "https://conf.example/2027" and v["note"] == "please" and v["count"] == 2
    assert '"event":"conference_request"' in capsys.readouterr().out
    assert client.post("/api/catalog/request", json={"url": "https://conf.example/x", "note": "x" * 301}).status_code == 422
    assert client.post("/api/catalog/request", json={"url": "http://10.0.0.1/"}).status_code == 422
    assert client.get("/api/catalog/request").status_code in (404, 405)


def test_rank_cap_cache_and_gemini_off(client, monkeypatch):
    talks = [{"id": f"c:{i}", "title": f"Talk {i}"} for i in range(300)]
    assert client.post("/api/catalog/rank", json={"about": "me", "talks": talks + [{"id": "z", "title": "z"}]}).status_code == 422
    assert client.post("/api/catalog/rank", json={"about": "me", "talks": talks}).json() == {"picks": {}}   # Gemini off: no picks
    n = []
    monkeypatch.setattr(gemini_media, "enabled", lambda: True)
    monkeypatch.setattr(gemini_media, "generate_json", lambda m, p: n.append(p) or {"picks": [{"id": "c:7", "why": "fits"}, {"id": "bogus", "why": "x"}]})
    body = {"about": "I run agents", "talks": talks[:10]}
    assert client.post("/api/catalog/rank", json=body).json() == {"picks": {"c:7": "fits"}}
    assert client.post("/api/catalog/rank", json=body).json() == {"picks": {"c:7": "fits"}}
    assert len(n) == 1                                          # second call served from the cache


@pytest.fixture
def no_parse(monkeypatch):
    started = []
    monkeypatch.setattr(conference, "_run", lambda vid: started.append(vid))
    monkeypatch.setattr(conference, "_gather", lambda *a: ([], "t", 0))
    monkeypatch.setattr(conference, "real_duration", lambda v: None)
    return started


def test_scan_accepts_catalog_and_playlist_videos_but_ignores_others(client, monkeypatch, no_key, no_parse):
    vid = catalog.get("cloud-next-2026-sessions")["talks"][0]["video_id"]
    monkeypatch.setattr(resolve.discovery, "fetch_playlist", lambda l: [{"video_id": "pppppppppp1", "title": "PL talk", "published": ""}])
    client.post("/api/catalog/resolve", json={"url": PLAYLIST})
    r = client.post("/api/conference/scan", json={"video_ids": [vid, "pppppppppp1", "randomvid01"]}).json()["videos"]
    assert [v["video_id"] for v in r] == [vid, "pppppppppp1"]
    assert r[1]["title"] == "PL talk" and all(v["status"] == "queued" for v in r)
    assert sorted(no_parse) == sorted([vid, "pppppppppp1"])


def test_catalog_open_does_few_store_reads(client, monkeypatch):
    reads = []
    real = conference._stored
    monkeypatch.setattr(conference, "_stored", lambda v: reads.append(v) or real(v))
    d = client.get("/api/catalog/cloud-next-2026-sessions").json()
    assert len(d["talks"]) == 47 and reads == []               # nothing stored: no per-talk lookups
