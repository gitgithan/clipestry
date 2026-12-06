"""Visitor feedback: structured, stored without anything identifying, conference wishes counted with requests, no public list."""
from backend.services import feedback, resolve
from backend.services.store import store


def _entries():
    return [store.kv_get(r["k"]) for r in store.local.sql("SELECT k FROM kv WHERE k LIKE 'feedback:%' ORDER BY k")]


def test_feedback_is_stored_with_only_what_was_typed(client):
    r = client.post("/api/feedback", json={"kind": "improvement", "text": "Let me sort lanes by speaker\x00", "area": "conference-picker", "rating": 4})
    assert r.status_code == 200 and r.json() == {"ok": True}
    e = _entries()[-1]
    assert set(e) == {"id", "at", "kind", "area", "rating", "text", "url"}
    assert e["text"] == "Let me sort lanes by speaker" and e["kind"] == "improvement" and e["rating"] == 4


def test_bad_input_is_refused(client):
    from backend import guard
    for body in ({"kind": "spam", "text": "hello there"}, {"kind": "other", "text": "hi"}, {"kind": "other", "text": "x" * 601},
                 {"kind": "other", "text": "fine text", "rating": 9}, {"kind": "conference", "text": "add this one", "url": "http://127.0.0.1/x"}):
        guard._hits.clear()                                   # the 3-a-minute limit would answer 429 before the shape is checked
        assert client.post("/api/feedback", json=body).status_code == 422


def test_a_conference_wish_with_a_link_also_counts_as_a_request(client):
    url = "https://example.org/conf2027"
    client.post("/api/feedback", json={"kind": "conference", "text": "Please add this event", "url": url})
    assert store.kv_get("conference-request:" + __import__("hashlib").sha1(resolve.normalise(url).encode()).hexdigest())["count"] >= 1


def test_there_is_no_route_that_lists_feedback(client):
    r = client.get("/api/feedback")                            # the page's catch-all may answer; it must never be JSON feedback
    assert "feedback:" not in r.text and r.headers.get("content-type", "").split(";")[0] != "application/json"
