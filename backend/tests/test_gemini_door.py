"""The one door: no Gemini call without a purpose, a daily ceiling for that purpose, and a daily allowance for each visitor."""
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest

from backend import guard
from backend.services import gemini_media, usage


@pytest.fixture
def door(monkeypatch):
    """A clean slate for the request context and the counters; the context is put back afterwards."""
    toks = [(v, v.set(val)) for v, val in ((usage.purpose, ""), (usage.actor, ""), (usage.viewer, "v-test"), (usage.ip_hash, ""))]
    monkeypatch.delenv("CLIPESTRY_TOOL", raising=False)
    monkeypatch.setitem(guard._CALL_LIMITS, "terms", 2)
    monkeypatch.setattr(guard, "CALLS_PER_VISITOR", 100)
    day = "test-" + uuid.uuid4().hex                     # a day no other test used, so the counters start empty
    monkeypatch.setattr(guard, "_day", lambda: day)
    yield monkeypatch
    for v, t in toks:
        v.reset(t)


def test_paths_name_their_purpose():
    assert guard.purpose_for("/api/catalog/rank") == "terms" and guard.purpose_for("/api/conference/candidates") == "terms"
    assert guard.purpose_for("/api/conference/scan") == "parse" and guard.purpose_for("/api/discover") == "parse"
    assert guard.purpose_for("/api/narrate") == "narrate" and guard.purpose_for("/api/translate") == "translate"
    assert guard.purpose_for("/api/pairs/find") == "pairs" and guard.purpose_for("/api/proactive/tick") == "wording"
    assert guard.purpose_for("/api/something/new") == "" and guard.purpose_for("/api/graph/abc") == ""      # no purpose: no Gemini


def test_a_call_with_no_purpose_is_refused(door):
    assert guard.gate() is False


def test_the_purposes_daily_ceiling(door):
    usage.purpose.set("terms")
    assert [guard.gate(), guard.gate(), guard.gate()] == [True, True, False]
    usage.purpose.set("diff")
    assert guard.gate() is True                       # another purpose has its own ceiling


def test_each_visitor_has_a_daily_allowance(door):
    usage.purpose.set("terms")
    door.setitem(guard._CALL_LIMITS, "terms", 50)
    door.setattr(guard, "CALLS_PER_VISITOR", 2)
    assert [guard.gate(), guard.gate(), guard.gate()] == [True, True, False]
    usage.viewer.set("someone-else")
    assert guard.gate() is True                       # the cap is theirs, not shared


def test_developer_and_tools_are_exempt(door):
    usage.actor.set("developer")
    assert guard.gate() is True                       # no purpose and still allowed
    usage.actor.set("")
    door.setenv("CLIPESTRY_TOOL", "1")
    assert guard.gate() is True


def test_every_gemini_helper_uses_the_door(door, monkeypatch):
    """With the door shut, each helper answers like an unavailable Gemini (None) and never reaches the client."""
    monkeypatch.setattr(gemini_media, "enabled", lambda: True)
    monkeypatch.setattr(gemini_media, "client", lambda: (_ for _ in ()).throw(AssertionError("reached the client")))
    monkeypatch.setattr(gemini_media, "client_for", lambda m: (_ for _ in ()).throw(AssertionError("reached the client")))
    assert gemini_media.generate_json("m", "p") is None and gemini_media.generate("m", "p") is None and gemini_media.generate_text("m", "p") is None
    assert gemini_media.embed(["a"]) is None and gemini_media.tts("a") is None


def test_a_pool_thread_keeps_the_request_identity_only_when_carried():
    seen = []
    tok = usage.purpose.set("terms")
    try:
        with ThreadPoolExecutor(1) as ex:
            ex.submit(lambda: seen.append(usage.purpose.get())).result()                       # a plain submit loses it
            ex.submit(usage.carry(lambda: seen.append(usage.purpose.get()))).result()          # a carried one keeps it
    finally:
        usage.purpose.reset(tok)
    assert seen == ["", "terms"]


def test_routes_set_their_purpose(client, monkeypatch):
    from backend.agents import graph_diff_agent
    from backend.services import signing
    seen = {}
    monkeypatch.setattr(graph_diff_agent, "translate", lambda text, lang: seen.update(translate=usage.purpose.get()) or {"text": text, "lang": lang, "source": "fixture"})
    client.post("/api/translate", json={"text": "hi", "sig": signing.sign("hi"), "lang": "es"})
    assert seen == {"translate": "translate"}
