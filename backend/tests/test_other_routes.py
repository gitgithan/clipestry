"""The remaining routes answer offline with their documented fallbacks (guards the router split)."""
from backend import config


def test_analogies_bridge_from_known_concept(client):
    import json
    g = json.loads((config.FIXTURES_DIR / "preparsed" / "usFIb9aEd1U.json").read_text())
    a, b = g["concepts"][0]["id"], g["concepts"][1]["id"]
    r = client.post("/api/analogies", json={"session_id": "usFIb9aEd1U", "concept_ids": [b], "knowledge": {a: "known"}})
    assert r.status_code == 200
    (an,) = r.json()["analogies"]
    assert an["concept_id"] == b and an["anchor_concept_id"] == a and an["source"] == "fixture"


def test_analogies_without_marks(client):
    r = client.post("/api/analogies", json={"session_id": "usFIb9aEd1U"})
    out = r.json()["analogies"]
    assert out and all(o["anchor_concept_id"] is None for o in out)


def test_concept_diff_fixture_and_cached(client):
    body = {"session_id": "usFIb9aEd1U", "a": "c1", "b": "Something else"}
    r = client.post("/api/concept/diff", json=body)
    assert r.status_code == 200
    j = r.json()
    assert j["source"] == "fixture"
    assert j["graph_delta"]["add_nodes"][0]["id"] == "free:Something else"
    assert client.post("/api/concept/diff", json=body).json() == j


def test_translate_fallback(client):
    r = client.post("/api/translate", json={"text": "hello concept", "lang": "es"})
    assert r.json() == {"text": "hola concepto", "lang": "es", "source": "fixture"}
    r = client.post("/api/translate", json={"text": "plain", "lang": "ko"})
    assert r.json()["text"] == "[ko] plain"


def test_narrate_without_gemini_returns_text_only(client):
    r = client.post("/api/narrate", json={"session_id": "usFIb9aEd1U", "text": "hello", "lang": "fr"})
    assert r.json() == {"audio_url": None, "text": "bonjour", "lang": "fr"}


def test_profile_suggest_without_gemini(client):
    r = client.post("/api/profile/suggest", json={"about": "I run Lambda", "topics": [{"key": "k", "label": "Lambda"}]})
    assert r.json() == {"suggestions": [], "source": "none"}


def test_rate_limit_on_costly_route(client):
    codes = [client.post("/api/conference/scan", json={"video_ids": []}).status_code for _ in range(4)]
    assert codes[:3] == [200, 200, 200] and codes[-1] == 429
