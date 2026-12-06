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
    assert set(rec[0]) == {"severity", "log", "ts", "event", "path", "method", "status", "ms", "feature", "viewer"}


def test_opening_the_app_is_one_page_view_and_assets_are_not(client, capsys):
    client.get("/")
    client.get("/some/deep/link")
    client.get("/assets/missing.js")
    ev = [l for l in lines(capsys) if l["event"] == "page_view"]
    assert len(ev) == 2 and set(ev[0]) == {"severity", "log", "ts", "event", "viewer"}


def test_the_talk_is_read_from_the_video_address(capsys):
    assert usage.talk_of("https://www.youtube.com/watch?v=Q4zmoZfJdEs") == "Q4zmoZfJdEs"
    assert usage.talk_of("https://youtu.be/abc_DEF-123") == "abc_DEF-123" and usage.talk_of(None) == ""
    usage.record_call("generate_media", "m", None, talk="Q4zmoZfJdEs")
    assert lines(capsys)[0]["talk"] == "Q4zmoZfJdEs"
