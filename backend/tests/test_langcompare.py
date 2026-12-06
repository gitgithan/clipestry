"""Lang Compare: pair finding (cache key, seeds, live verification count) and the recap-vs-dub length check."""
import json

from conftest import watch_page

from backend.services import langcompare
from backend.services.store import store

EN = "Q4zmoZfJdEs"   # has hand-checked zh and ja seeds


def test_find_pairs_offline_returns_seed_pairs_and_caches_under_v2_key(web):
    web.add(r"youtube\.com/oembed", json={"title": "AWS re:Invent 2026 - Keynote"})
    web.add(rf"watch\?v={EN}$", text=watch_page(5000))
    res = langcompare.find_pairs(EN, ["zh"])
    assert res["source"] == "fixture"
    assert [p["video_id"] for p in res["pairs"]] == ["EppbuUW2aNY"]
    p = res["pairs"][0]
    assert p["seed"] is True and p["lang"] == "zh"
    assert p["confidence"] == 0.9
    assert p["relation"] == "RECAP"
    assert res["notes"][-1] == "0 live-verified, 1 seed pairs"
    assert store.kv_get(f"pairs:v2:{EN}:zh") == res
    assert store.kv_get(f"pairs:{EN}:zh") is None


def test_find_pairs_cache_key_sorts_languages_and_hits(web):
    cached = {"pairs": [{"video_id": "CACHEDvid01", "lang": "ja"}], "source": "live", "notes": []}
    store.kv_put(f"pairs:v2:{EN}:ja,zh", cached)
    assert langcompare.find_pairs(EN, ["zh", "ja"]) == cached
    assert web.calls == []   # served from cache, no lookups


def test_find_pairs_ignores_unversioned_cache(web):
    store.kv_put(f"pairs:{EN}:zh", {"pairs": [{"video_id": "OLDENTRY001"}], "source": "live", "notes": []})
    res = langcompare.find_pairs(EN, ["zh"])
    assert [p["video_id"] for p in res["pairs"]] == ["EppbuUW2aNY"]


def test_find_pairs_http(client, web):
    r = client.post("/api/pairs/find", json={"video_id": EN, "languages": ["ja"]})
    assert r.status_code == 200
    j = r.json()
    assert {p["video_id"] for p in j["pairs"]} == {"9gaNrMCXM7A"}
    assert all(p["seed"] for p in j["pairs"])
    assert client.post("/api/pairs/find", json={"video_id": "short"}).status_code == 422


def test_unmatched_talk_gets_low_confidence_seed(web):
    res = langcompare.find_pairs("otherTalk01", ["ja"])
    assert len(res["pairs"]) == 1
    p = res["pairs"][0]
    assert p["seed"] is True and p["confidence"] == 0.3


def _yt_results(videos):
    items = [{"videoRenderer": {"videoId": v, "title": {"runs": [{"text": t}]}, "ownerText": {"runs": [{"text": "Chan"}]},
                                "publishedTimeText": {"simpleText": "3 days ago"}, "lengthText": {"simpleText": dur}}}
             for v, t, dur in videos]
    return f"<script>var ytInitialData = {json.dumps({'contents': items})};</script>"


def test_live_verified_pairs_are_counted_separately_from_seeds(web, monkeypatch):
    web.add(r"youtube\.com/oembed", json={"title": "AWS re:Invent 2026 - Keynote"})
    web.add(r"youtube\.com/results", text=_yt_results([("LIVEzhVID01", "亚马逊主题演讲中文", "1:23:20")]))
    web.add(rf"watch\?v={EN}$", text=watch_page(5000))
    monkeypatch.setattr(langcompare, "_judge", lambda en, title, cands, lang: {
        "LIVEzhVID01": {"video_id": "LIVEzhVID01", "lang_ok": True, "relation": "DUB", "confidence": 0.8, "reason": "same talk"}})
    res = langcompare.find_pairs(EN, ["zh"])
    ids = [p["video_id"] for p in res["pairs"]]
    assert ids == ["LIVEzhVID01", "EppbuUW2aNY"]
    assert res["source"] == "live"
    assert res["notes"][-1] == "1 live-verified, 1 seed pairs"
    live = res["pairs"][0]
    assert "seed" not in live
    assert live["duration_s"] == 5000 and live["relation"] == "DUB" and live["duration_ratio"] == 1.0


def test_duration_gate_labels_recap_without_capping_confidence():
    p = langcompare._duration_gate({"duration_s": 600, "relation": "DUB", "confidence": 0.95, "reasons": ["a"]}, 1800)
    assert p["relation"] == "RECAP"
    assert p["confidence"] == 0.95
    assert p["duration_ratio"] == 0.333
    assert p["reasons"] == ["a", "3× shorter than the English talk"]


def test_duration_gate_longer_is_recap_too():
    p = langcompare._duration_gate({"duration_s": 4000, "relation": "OFFICIAL_LOCAL", "confidence": 0.7, "reasons": []}, 1000)
    assert p["relation"] == "RECAP" and p["confidence"] == 0.7
    assert p["reasons"] == ["4× longer than the English talk"]


def test_duration_gate_similar_length_is_left_as_is():
    p = langcompare._duration_gate({"duration_s": 1700, "relation": "DUB", "confidence": 0.8, "reasons": ["x"]}, 1800)
    assert p["relation"] == "DUB" and p["confidence"] == 0.8 and p["reasons"] == ["x"]
    assert p["duration_ratio"] == 0.944


def test_duration_gate_unknown_lengths_change_nothing():
    src = {"duration_s": None, "relation": "DUB", "confidence": 0.8}
    assert langcompare._duration_gate(dict(src), 1800) == src
    src2 = {"duration_s": 600, "relation": "DUB", "confidence": 0.8}
    assert langcompare._duration_gate(dict(src2), None) == src2


def test_compare_offline_is_a_placeholder(client):
    r = client.post("/api/compare", json={"a_video_id": EN, "b_video_id": "EppbuUW2aNY"})
    assert r.status_code == 200
    j = r.json()
    assert j["source"] == "fixture"
    assert j["b"]["lang"] == "zh"   # inferred from the seed list
    assert j["aligned"]


def test_known_pairs_lists_saved_work_and_marks_compared_without_network(web):
    # no web routes are registered: any network call would fail the test
    first = langcompare.known_pairs(EN, "zh")
    assert [(p["video_id"], p["compared"]) for p in first] == [("EppbuUW2aNY", False)]
    store.kv_put(f"compare:{EN}:EppbuUW2aNY", {"a": {"video_id": EN}, "b": {}})
    assert langcompare.known_pairs(EN, "zh")[0]["compared"] is True
    assert langcompare.known_pairs("not_a_talk", "zh") == []
