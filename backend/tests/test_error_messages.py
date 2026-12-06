"""Every error a visitor can meet is {detail: {code, message}} in plain words: what was refused, and what to do."""
from fastapi.testclient import TestClient

from backend import main
from backend.services import catalog


def test_an_invalid_request_names_the_field_and_says_nothing_was_used(client):
    d = client.post("/api/conference/scan", json={"video_ids": ["abcdefghijk"], "max_new": 99}).json()["detail"]
    assert d["code"] == "invalid_request" and "max_new" in d["message"] and "nothing was used" in d["message"]
    d = client.post("/api/feedback", json={"kind": "other", "text": "hi"}).json()["detail"]
    assert "text" in d["message"]


def test_unknown_things_say_what_to_do_next(client):
    d = client.get("/api/catalog/nope").json()["detail"]
    assert d["code"] == "unknown_conference" and "Choose one" in d["message"]
    d = client.post("/api/catalog/resolve", json={"url": "not a url"}).json()["detail"]
    assert d["code"] == "not_a_web_address" and "https://" in d["message"]


def test_a_crash_is_a_plain_message_that_leaks_nothing(monkeypatch):
    monkeypatch.setattr(catalog, "listing", lambda: (_ for _ in ()).throw(RuntimeError("secret internal detail /home/x")))
    r = TestClient(main.app, raise_server_exceptions=False).get("/api/catalog")
    assert r.status_code == 500 and r.json()["detail"]["code"] == "server_error"
    assert "our side" in r.json()["detail"]["message"] and "secret" not in r.text and "/home" not in r.text
