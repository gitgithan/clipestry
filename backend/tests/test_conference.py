"""Conference mode: the talk picker, scanning already-parsed talks, the merged idea list, and cached lengths."""
import pytest
from conftest import make_graph, rss_xml, watch_page

from backend.services import conference
from backend.services.store import store

RSS = [
    ("KEYNOTE0001", "AWS re:Invent 2026 - CEO Keynote", "2026-12-02"),
    ("SHORTTALK01", "AWS re:Invent 2026 - Serverless deep dive", "2026-12-03"),
    ("LIVESTREAM1", "AWS re:Invent 2026 - Full day livestream", "2026-12-01"),
    ("MEDIUMTALK1", "AWS re:Invent 2026 - Data talk", "2026-12-03"),
]
LENGTHS = {"KEYNOTE0001": 7200, "SHORTTALK01": 900, "LIVESTREAM1": 14400, "MEDIUMTALK1": 2400, "0wajYQ2eZGA": 6000}


@pytest.fixture
def youtube(web):
    web.add(r"youtube\.com/feeds/videos\.xml", text=rss_xml(RSS))
    for vid, s in LENGTHS.items():
        web.add(rf"youtube\.com/watch\?v={vid}$", text=watch_page(s))
    return web


def candidates(client, **kw):
    r = client.post("/api/conference/candidates", json={"limit": 3, **kw})
    assert r.status_code == 200, r.text
    return {v["video_id"]: v for v in r.json()["videos"]}


def test_candidates_include_rss_and_parsed_talks(client, youtube):
    vs = candidates(client)
    assert {"KEYNOTE0001", "SHORTTALK01", "LIVESTREAM1", "MEDIUMTALK1", "0wajYQ2eZGA", "duKQWmQvZlU", "usFIb9aEd1U"} == set(vs)
    for v in vs.values():
        assert set(v) >= {"video_id", "title", "duration_s", "published", "parsed", "keynote", "recommended", "score", "why", "covered_s", "est_parse_s"}


def test_candidates_durations_and_coverage(client, youtube):
    vs = candidates(client)
    assert vs["KEYNOTE0001"]["duration_s"] == 7200
    assert vs["SHORTTALK01"]["duration_s"] == 900
    # parsed talk: real length from YouTube; its parse covers only part of it
    assert vs["0wajYQ2eZGA"]["duration_s"] == 6000
    assert vs["0wajYQ2eZGA"]["covered_s"] == 4846
    # parsed talk without a known real length: the parse's own length, nothing to say about coverage
    assert vs["usFIb9aEd1U"]["duration_s"] == 417 and vs["usFIb9aEd1U"]["covered_s"] is None
    assert vs["SHORTTALK01"]["covered_s"] is None


def test_candidates_reasons_and_estimates(client, youtube):
    vs = candidates(client)
    assert "very long: skipped by default" in vs["LIVESTREAM1"]["why"]
    assert "long: about 2 min to parse" in vs["MEDIUMTALK1"]["why"]
    assert "short: about 1 min to parse" in vs["SHORTTALK01"]["why"]
    assert vs["0wajYQ2eZGA"]["why"][0] == "already parsed: free and instant"
    assert "keynote" in vs["KEYNOTE0001"]["why"] and vs["KEYNOTE0001"]["keynote"] is True
    assert vs["0wajYQ2eZGA"]["est_parse_s"] == 0
    assert vs["SHORTTALK01"]["est_parse_s"] == 55
    assert vs["MEDIUMTALK1"]["est_parse_s"] == 120


def test_candidates_recommended_flags(client, youtube):
    vs = candidates(client)
    rec = {k for k, v in vs.items() if v["recommended"]}
    assert len(rec) == 3
    # one keynote (the best-scoring one), then short talks
    assert rec == {"duKQWmQvZlU", "usFIb9aEd1U", "SHORTTALK01"}
    assert not vs["LIVESTREAM1"]["recommended"]
    # sorted best first
    r = client.post("/api/conference/candidates", json={"limit": 3}).json()["videos"]
    scores = [v["score"] for v in r]
    assert scores == sorted(scores, reverse=True)


def test_candidates_recommend_new_talks_when_limit_is_larger(client, youtube):
    vs = candidates(client, limit=6)
    rec = {k for k, v in vs.items() if v["recommended"]}
    assert len(rec) == 6
    assert "LIVESTREAM1" not in rec


def test_candidates_about_without_gemini_changes_nothing(client, youtube):
    a = client.post("/api/conference/candidates", json={"limit": 3}).json()
    b = client.post("/api/conference/candidates", json={"limit": 3, "about": "I build data pipelines"}).json()
    assert a == b


def test_real_duration_cached_under_dur_key(youtube):
    assert conference.real_duration("KEYNOTE0001") == 7200
    assert store.kv_get("dur:KEYNOTE0001") == 7200
    n = len(youtube.urls(r"watch\?v=KEYNOTE0001"))
    assert conference.real_duration("KEYNOTE0001") == 7200
    assert len(youtube.urls(r"watch\?v=KEYNOTE0001")) == n


def test_real_duration_unknown_is_not_cached(web):
    assert conference.real_duration("NOLENGTH001") is None
    assert store.kv_get("dur:NOLENGTH001") is None


def test_real_duration_stored_without_expiry_in_firestore(youtube, monkeypatch, fake_firestore):
    from backend.services.store_gcp import GcpBackend
    gcp = GcpBackend.__new__(GcpBackend)
    gcp.db = fake_firestore
    monkeypatch.setattr(store, "gcp", gcp)
    assert conference.real_duration("SHORTTALK01") == 900
    doc = fake_firestore.data["kv"]["dur:SHORTTALK01"]
    assert doc["k"] == "dur:SHORTTALK01" and doc["v"] == "900"
    assert "expires_at" not in doc
    # read back through Firestore first
    assert store.kv_get("dur:SHORTTALK01") == 900


TALK_A = make_graph("TalkAAAAAA1", "AWS re:Invent 2026 - Talk A", [
    {"id": "c1", "label": "Agentic AI", "start_s": 10, "summary": "Short.", "level": 2},
    {"id": "c2", "label": "Graviton chips", "start_s": 40},
])
TALK_B = make_graph("TalkBBBBBB2", "AWS re:Invent 2026 - Talk B", [
    {"id": "x9", "label": "agentic-AI!", "start_s": 5, "summary": "A much longer summary of agentic AI.", "level": 1},
    {"id": "x2", "label": "Aurora DSQL", "start_s": 70},
])


def test_concepts_empty_before_scan(client):
    assert client.get("/api/conference/concepts").json() == {"concepts": [], "videos": []}


def test_scan_of_parsed_talks_then_merged_concepts(client, youtube):
    store.put_graph("TalkAAAAAA1", TALK_A)
    store.put_graph("TalkBBBBBB2", TALK_B)
    youtube.add(r"watch\?v=TalkAAAAAA1$", text=watch_page(1200))
    r = client.post("/api/conference/scan", json={"video_ids": ["TalkAAAAAA1", "TalkBBBBBB2"]})
    assert r.status_code == 200, r.text
    vids = r.json()["videos"]
    assert [v["video_id"] for v in vids] == ["TalkAAAAAA1", "TalkBBBBBB2"]
    assert all(v["status"] == "parsed" for v in vids)

    st = client.get("/api/conference/status").json()
    assert st["done"] == 2 and st["total"] == 2 and st["running"] is False

    j = client.get("/api/conference/concepts").json()
    by = {c["key"]: c for c in j["concepts"]}
    assert set(by) == {"agentic ai", "graviton chips", "aurora dsql"}
    merged = by["agentic ai"]
    assert merged["label"] == "Agentic AI"
    assert merged["level"] == 1
    assert merged["summary"] == "A much longer summary of agentic AI."
    assert merged["videos"] == [{"video_id": "TalkAAAAAA1", "concept_id": "c1", "start_s": 10},
                                {"video_id": "TalkBBBBBB2", "concept_id": "x9", "start_s": 5}]
    assert j["concepts"][0]["key"] == "agentic ai"   # shared by most talks first
    rows = {v["video_id"]: v for v in j["videos"]}
    assert rows["TalkAAAAAA1"] == {"video_id": "TalkAAAAAA1", "title": "AWS re:Invent 2026 - Talk A", "duration_s": 1200,
                                   "concepts": 2, "covered_s": 600}
    assert rows["TalkBBBBBB2"]["duration_s"] == 600 and rows["TalkBBBBBB2"]["covered_s"] is None


def test_scan_rejects_bad_video_ids(client):
    assert client.post("/api/conference/scan", json={"video_ids": ["bad id"]}).status_code == 422


def _uploads_page(ids_titles):
    import json
    items = [{"playlistVideoRenderer": {"videoId": v, "title": {"runs": [{"text": t}]}}} for v, t in ids_titles]
    return "<html><script>var ytInitialData = " + json.dumps({"contents": items}) + ";</script></html>"


def test_candidates_use_the_uploads_page_beyond_the_15_the_feed_returns(client, web):
    many = [(f"VIDEO{n:06d}", f"AWS re:Invent 2026 - Session {n}") for n in range(60)]
    web.add(r"youtube\.com/playlist\?list=UU", text=_uploads_page(many))
    web.add(r"youtube\.com/feeds/videos\.xml", text=rss_xml(RSS))   # would give only 4; must not be used
    for vid, _ in many:
        web.add(rf"youtube\.com/watch\?v={vid}$", text=watch_page(900))
    r = client.post("/api/conference/candidates", json={"limit": 3}).json()
    assert 60 <= r["searched"] <= 63                 # all 60 listed by the uploads page, plus the talks already parsed
    assert 3 <= len(r["videos"]) <= 40 + 3           # lengths looked up for the best 40 only (plus parsed talks)
    assert "KEYNOTE0001" not in {v["video_id"] for v in r["videos"]}


def test_candidates_fall_back_to_the_feed_when_the_uploads_page_is_unusable(client, youtube):
    youtube.add(r"youtube\.com/playlist\?list=UU", text="<html>consent</html>")
    r = client.post("/api/conference/candidates", json={"limit": 3}).json()
    assert r["searched"] >= 4 and "KEYNOTE0001" in {v["video_id"] for v in r["videos"]}
