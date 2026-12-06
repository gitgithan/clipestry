"""Usage records: token counts are read from the response, tagged with the request's feature, and recording never breaks a request."""
import json
from types import SimpleNamespace as NS

from backend.services import usage


def lines(capsys):
    return [json.loads(l) for l in capsys.readouterr().out.splitlines() if l.startswith("{") and "clipestry.usage" in l]


def test_record_call_reads_tokens_and_modalities(capsys):
    u = NS(prompt_token_count=1000, candidates_token_count=50, thoughts_token_count=7, total_token_count=1057,
           prompt_tokens_details=[NS(modality=NS(name="VIDEO"), token_count=900), NS(modality=NS(name="TEXT"), token_count=100)], candidates_tokens_details=None)
    t = usage.feature.set("/api/discover")
    usage.record_call("generate_media", "gemini-4-hydrogen", NS(usage_metadata=u))
    usage.feature.reset(t)
    (r,) = lines(capsys)
    assert r["event"] == "gemini_call" and r["model"] == "gemini-4-hydrogen" and r["feature"] == "/api/discover"
    assert (r["in_tokens"], r["out_tokens"], r["thought_tokens"]) == (1000, 50, 7)
    assert r["by_modality"] == {"in_video": 900, "in_text": 100}


def test_embeddings_record_items_and_characters_and_missing_usage_is_fine(capsys):
    usage.record_call("embed", "gemini-embedding-2", None, items=3, chars=120)
    usage.record_call("generate_text", "m", object())
    a, b = lines(capsys)
    assert (a["items"], a["chars"]) == (3, 120) and b["in_tokens"] == 0


def test_viewer_is_anon_without_a_salt_and_changes_with_the_salt(monkeypatch):
    monkeypatch.delenv("USAGE_SALT", raising=False)
    assert usage.viewer_hash("1.2.3.4", "ua") == "anon"
    monkeypatch.setenv("USAGE_SALT", "s1"); a = usage.viewer_hash("1.2.3.4", "ua")
    monkeypatch.setenv("USAGE_SALT", "s2"); b = usage.viewer_hash("1.2.3.4", "ua")
    assert a != b and len(a) == 12 and "1.2.3.4" not in a


def test_api_requests_are_logged_without_the_address_or_the_body(client, capsys):
    client.get("/api/sessions")
    client.get("/api/health")
    rec = [l for l in lines(capsys) if l["event"] == "request"]
    assert [r["path"] for r in rec] == ["/api/sessions"] and rec[0]["status"] == 200
    assert set(rec[0]) == {"severity", "log", "ts", "event", "path", "method", "status", "ms", "feature", "viewer", "actor"}


def test_opening_the_app_is_one_page_view_and_assets_are_not(client, capsys):
    client.get("/")
    client.get("/some/deep/link")
    client.get("/assets/missing.js")
    ev = [l for l in lines(capsys) if l["event"] == "page_view"]
    assert len(ev) == 2 and set(ev[0]) == {"severity", "log", "ts", "event", "viewer", "actor"}


def test_the_talk_is_read_from_the_video_address(capsys):
    assert usage.talk_of("https://www.youtube.com/watch?v=Q4zmoZfJdEs") == "Q4zmoZfJdEs"
    assert usage.talk_of("https://youtu.be/abc_DEF-123") == "abc_DEF-123" and usage.talk_of(None) == ""
    usage.record_call("generate_media", "m", None, talk="Q4zmoZfJdEs")
    assert lines(capsys)[0]["talk"] == "Q4zmoZfJdEs"


def test_the_developer_token_tags_requests_and_a_wrong_or_missing_token_never_does(client, capsys):
    from backend.services import usage
    assert usage.actor_of({"x-dev-token": "test-dev-token"}) == "developer"
    for h in ({}, {"x-dev-token": ""}, {"x-dev-token": "wrong"}, {"x-dev-token": "test-dev-toke"}):
        assert usage.actor_of(h) == "visitor"
    client.post("/api/hello", json={}, headers={"x-dev-token": "test-dev-token", "x-client-id": "abcdefgh-1234-5678-abcd"})
    client.post("/api/hello", json={}, headers={"x-dev-token": "nope", "x-client-id": "abcdefgh-1234-5678-abcd"})
    recs = [json.loads(l) for l in capsys.readouterr().out.splitlines() if '"event":"visit"' in l]
    assert [r["actor"] for r in recs] == ["developer", "visitor"]
    assert all(r["viewer"].startswith("c") and len(r["viewer"]) == 13 for r in recs) and recs[0]["viewer"] == recs[1]["viewer"]      # the same browser, the same pseudonym
    assert "test-dev-token" not in json.dumps(recs) and "abcdefgh" not in json.dumps(recs)          # neither the token nor the raw browser id is logged


def test_a_browser_keeps_the_same_pseudonym_across_days_but_it_is_not_its_address_or_raw_id(monkeypatch):
    from backend.services import usage
    a = usage.client_viewer("abcdefgh-1234-5678-abcd")
    assert a and a == usage.client_viewer("abcdefgh-1234-5678-abcd") and a != usage.client_viewer("abcdefgh-1234-5678-abce")
    assert "abcdefgh" not in a and usage.client_viewer("short") is None and usage.client_viewer("bad id with spaces and more!!") is None
    monkeypatch.delenv("USAGE_SALT"); assert usage.client_viewer("abcdefgh-1234-5678-abcd") is None


def test_one_visitor_cannot_use_up_the_shared_parsing_capacity_and_the_developer_is_exempt(client, monkeypatch):
    from backend import guard
    from backend.services import usage
    monkeypatch.setattr(guard, "PARSES_PER_VIEWER", 2)
    usage.viewer.set("cviewer1"); usage.ip_hash.set("iphash1"); usage.actor.set("visitor")
    guard.spend("parse"); guard.spend("parse")
    try:
        guard.spend("parse"); assert False, "third parse should be refused"
    except guard.LimitHit as e:
        assert e.detail["code"] == "your_parse_allowance" and "your own" in e.detail["message"] and e.detail["retry_after_s"] > 0
    usage.viewer.set("cviewer2"); usage.ip_hash.set("iphash1")                         # a new browser id on the same address is still the same allowance
    try:
        guard.check_parse(1); assert False, "same address, fresh browser id"
    except guard.LimitHit as e:
        assert e.detail["code"] == "your_parse_allowance"
    usage.actor.set("developer")
    for _ in range(10): guard.spend("parse")
    guard.check_parse(10)                                                               # no refusal, and nothing was counted against visitors
    assert guard.remaining("parse") == guard._LIMITS["parse"] - 2
    usage.viewer.set(""); usage.ip_hash.set(""); usage.actor.set("")
