"""Proactive alerts: the four trigger classes fire at the right moments, per viewer, from their own marks."""
import pytest
from conftest import make_graph

from backend.services.cloudflare_store import store

SID = "tickTalk001"
KN = {"c1": "known", "c2": "want"}


@pytest.fixture
def talk():
    g = make_graph(SID, "Tick talk", [
        {"id": "c1", "label": "Serverless", "start_s": 10},
        {"id": "c2", "label": "Agents", "start_s": 50},
        {"id": "c3", "label": "Durable functions", "start_s": 100},
    ], lineage=[{"id": "l1", "concept_id": "c2", "kind": "RESEARCH_PAPER", "title": "ReAct", "url": "https://arxiv.org/abs/2210.03629", "year": 2022, "at_s": 70}],
       supersedes=[{"id": "s1", "concept_id": "c3", "legacy_label": "Step Functions glue", "note": "Write workflows as code.", "at_s": 120}],
       edges=[{"id": "e1", "source": "c1", "target": "c2", "relation": "BUILDS_ON"},
              {"id": "e2", "source": "c3", "target": "s1", "relation": "SUPERSEDES"}])
    store.put_graph(SID, g)
    return g


def tick(client, t, viewer="v1", **kw):
    r = client.post("/api/proactive/tick", json={"session_id": SID, "t": t, "knowledge": KN, "viewer": viewer, **kw})
    assert r.status_code == 200, r.text
    return r.json()["event"]


@pytest.mark.parametrize("t,cls,concept", [
    (10, "REINFORCES_KNOWN", "c1"),
    (52, "WANT_TO_LEARN_HIT", "c2"),
    (68, "UPDATES_PRIOR_BELIEF", "c2"),
    (121, "LEGACY_SUPERSEDED", "c3"),
])
def test_each_trigger_class_fires_at_its_moment(client, talk, t, cls, concept):
    ev = tick(client, t)
    assert ev["class"] == cls
    assert ev["concept_id"] == concept
    assert "id" not in ev
    assert ev["headline"] and ev["body"]


def test_trigger_contents(client, talk):
    rk = tick(client, 10)
    assert rk["headline"] == "You already know this: Serverless"
    assert rk["highlight_nodes"] == ["c1", "c2"] and rk["highlight_edges"] == ["e1"]
    ub = tick(client, 70)
    assert ub["headline"] == "Lineage: ReAct (2022)"
    ls = tick(client, 120)
    assert ls["headline"] == "Superseded: Step Functions glue"
    assert "s1" in ls["highlight_nodes"] and "e2" in ls["highlight_edges"]


def test_no_event_between_moments(client, talk):
    assert tick(client, 30) is None
    assert tick(client, 90) is None


def test_no_marks_means_only_lineage_and_supersedes(client, talk):
    r = client.post("/api/proactive/tick", json={"session_id": SID, "t": 10, "viewer": "nomarks"})
    assert r.json()["event"] is None
    r = client.post("/api/proactive/tick", json={"session_id": SID, "t": 70, "viewer": "nomarks"})
    assert r.json()["event"]["class"] == "UPDATES_PRIOR_BELIEF"


def test_fires_once_per_viewer(client, talk):
    assert tick(client, 10, viewer="alice")["class"] == "REINFORCES_KNOWN"
    assert tick(client, 11, viewer="alice") is None
    assert tick(client, 10, viewer="bob")["class"] == "REINFORCES_KNOWN"


@pytest.mark.parametrize("trigger,cls", [("rk:c1", "REINFORCES_KNOWN"), ("wl:c2", "WANT_TO_LEARN_HIT"),
                                         ("ub:l1", "UPDATES_PRIOR_BELIEF"), ("ls:s1", "LEGACY_SUPERSEDED")])
def test_trigger_id_fires_that_exact_alert(client, talk, trigger, cls):
    ev = tick(client, 0, viewer="clicker", trigger=trigger)
    assert ev["class"] == cls
    # clicking marks it fired: arriving there during playback does not repeat it
    assert tick(client, ev["at_s"], viewer="clicker") is None


def test_unknown_trigger_returns_no_event(client, talk):
    assert tick(client, 0, trigger="rk:nope") is None


def test_simulate_returns_next_moment_after_t(client, talk):
    assert tick(client, 0, simulate=True)["at_s"] == 10
    assert tick(client, 10, simulate=True)["at_s"] == 50
    ev = tick(client, 60, simulate=True)
    assert ev["at_s"] == 70 and ev["class"] == "UPDATES_PRIOR_BELIEF"
    assert tick(client, 110, simulate=True)["class"] == "LEGACY_SUPERSEDED"
    # past the last moment: wraps to the first
    assert tick(client, 500, simulate=True)["at_s"] == 10


def test_simulated_jump_does_not_fire_again_on_arrival(client, talk):
    ev = tick(client, 0, viewer="sim", simulate=True)
    assert ev["at_s"] == 10
    assert tick(client, 10, viewer="sim") is None


def test_marks_on_unknown_concepts_and_bad_states_are_ignored(client, talk):
    r = client.post("/api/proactive/tick", json={"session_id": SID, "t": 10, "viewer": "odd",
                                                 "knowledge": {"zzz": "known", "c1": "maybe"}})
    assert r.json()["event"] is None


def test_too_many_marks_rejected(client, talk):
    r = client.post("/api/proactive/tick", json={"session_id": SID, "t": 10, "knowledge": {f"k{i}": "known" for i in range(301)}})
    assert r.status_code == 422


def test_bad_viewer_id_rejected(client, talk):
    r = client.post("/api/proactive/tick", json={"session_id": SID, "t": 10, "viewer": "has space"})
    assert r.status_code == 422


def test_tick_on_shipped_talk(client):
    import json
    from backend import config
    g = json.loads((config.FIXTURES_DIR / "preparsed" / "0wajYQ2eZGA.json").read_text())
    c = g["concepts"][0]
    r = client.post("/api/proactive/tick", json={"session_id": "0wajYQ2eZGA", "t": c["start_s"], "viewer": "ship",
                                                 "trigger": f"rk:{c['id']}", "knowledge": {c["id"]: "known"}})
    assert r.json()["event"]["class"] == "REINFORCES_KNOWN"
