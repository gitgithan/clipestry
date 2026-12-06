"""Health, the talk list and graphs: what the app shows before anything is played."""
import json

from conftest import make_graph

from backend import config
from backend.services.cloudflare_store import store

PRE_IDS = sorted(f.stem for f in (config.FIXTURES_DIR / "preparsed").glob("*.json"))


def test_health_reports_offline_mode(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    j = r.json()
    assert j["ok"] is True
    assert j["gemini"] is False
    assert j["store"] == "sqlite"
    assert j["cloudflare"] is False
    assert j["models"] == config.MODELS
    assert j["models_missing"] == []


def test_store_falls_back_to_local_sqlite():
    assert store.backend == "sqlite"
    assert store.gcp is None and store.cf is None
    assert (config.DATA_DIR / "clipestry.db").exists()


def test_sessions_lists_shipped_talks(client):
    r = client.get("/api/sessions")
    assert r.status_code == 200
    rows = r.json()["sessions"]
    assert sorted(s["video_id"] for s in rows) == PRE_IDS
    for s in rows:
        assert s["preparsed"] is True
        assert s["concepts"] > 0 and s["title"]


def test_sessions_adds_parsed_talks_and_skips_test_and_empty_ones(client):
    store.put_graph("userTalk001", make_graph("userTalk001", "A parsed talk", [{"id": "c1", "label": "Idea", "start_s": 5}]))
    store.put_graph("zz_scratch1", make_graph("zz_scratch1", "Scratch", [{"id": "c1", "label": "Idea", "start_s": 5}]))
    store.put_graph("emptyTalk01", make_graph("emptyTalk01", "No ideas", []))
    rows = client.get("/api/sessions").json()["sessions"]
    ids = [s["video_id"] for s in rows]
    assert "userTalk001" in ids
    assert "zz_scratch1" not in ids
    assert "emptyTalk01" not in ids
    mine = next(s for s in rows if s["video_id"] == "userTalk001")
    assert mine == {"video_id": "userTalk001", "title": "A parsed talk", "source": "fixture", "concepts": 1, "preparsed": False}


def test_list_sessions_newest_first_and_filtered():
    store.local.sql("DELETE FROM sessions")
    store._sessions_cache = (0.0, [])
    for i, vid in enumerate(["oldTalk0001", "midTalk0001", "newTalk0001"]):
        store.put_graph(vid, make_graph(vid, vid, [{"id": "c1", "label": "x", "start_s": 0}]))
        store.local.sql("UPDATE sessions SET created_at=? WHERE session_id=?", [1000 + i, vid])
    store.put_graph("zz_hidden01", make_graph("zz_hidden01", "hidden", [{"id": "c1", "label": "x", "start_s": 0}]))
    store._sessions_cache = (0.0, [])
    rows = store.list_sessions()
    assert [r["id"] for r in rows] == ["newTalk0001", "midTalk0001", "oldTalk0001"]
    assert all(r["concepts"] == 1 for r in rows)


def test_list_sessions_cache_resets_on_put_graph():
    before = {r["id"] for r in store.list_sessions()}
    assert "freshTalk01" not in before
    store.put_graph("freshTalk01", make_graph("freshTalk01", "Fresh", [{"id": "c1", "label": "x", "start_s": 0}]))
    assert "freshTalk01" in {r["id"] for r in store.list_sessions()}


def test_list_sessions_is_cached_between_writes():
    first = store.list_sessions()
    store.local.sql("INSERT OR REPLACE INTO sessions VALUES(?,?,?,?,?)",
                    ["sneakyTalk1", "sneaky", None, json.dumps(make_graph("sneakyTalk1", "s", [{"id": "c", "label": "x", "start_s": 0}])), 1])
    assert [r["id"] for r in store.list_sessions()] == [r["id"] for r in first]


def test_list_sessions_falls_back_to_sqlite_when_gcp_fails(monkeypatch):
    class Broken:
        def list_sessions(self):
            raise RuntimeError("firestore down")

    monkeypatch.setattr(store, "gcp", Broken())
    store._sessions_cache = (0.0, [])
    rows = store.list_sessions()
    assert sorted(r["id"] for r in rows) == PRE_IDS
    assert "list_sessions" in (store.gcp_error or "")


def test_graph_for_saved_talk(client):
    g = make_graph("savedTalk01", "Saved", [{"id": "c1", "label": "Alpha", "start_s": 1}, {"id": "c2", "label": "Beta", "start_s": 9}])
    store.put_graph("savedTalk01", g)
    r = client.get("/api/graph/savedTalk01")
    assert r.status_code == 200
    assert r.json() == g


def test_graph_for_shipped_talk(client):
    vid = PRE_IDS[0]
    want = json.loads((config.FIXTURES_DIR / "preparsed" / f"{vid}.json").read_text())
    assert client.get(f"/api/graph/{vid}").json() == want


def test_graph_unknown_non_video_id_is_404(client):
    assert client.get("/api/graph/no-such-talk-id").status_code == 404


def test_graph_unknown_video_id_builds_placeholder_offline(client, web):
    web.add(r"youtube\.com/oembed", json={"title": "Some Talk About Serverless Databases", "author_name": "Chan"})
    r = client.get("/api/graph/abcdefghijk")
    assert r.status_code == 200
    g = r.json()
    assert g["video"]["video_id"] == "abcdefghijk"
    assert g["video"]["title"] == "Some Talk About Serverless Databases"
    assert g["source"] == "fixture"
    assert g["concepts"]
    # now saved: listed as a parsed talk
    assert "abcdefghijk" in [s["video_id"] for s in client.get("/api/sessions").json()["sessions"]]


def test_discover_default_uses_shipped_fixture_offline(client):
    r = client.post("/api/discover", json={})
    assert r.status_code == 200
    g = r.json()
    assert g["video"]["video_id"] == config.DEFAULT_VIDEO_ID
    assert g["source"] == "fixture"
    assert g["match"]["score"] == 0.9
