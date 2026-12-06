"""Shipped conference catalogs: listing, opening one with parsed flags, matching a pasted address, and no crawling."""
from backend.services import catalog


def test_listing_and_opening_the_seeded_cloud_next_playlist(client):
    ls = client.get("/api/catalog").json()["conferences"]
    c = next(x for x in ls if x["id"] == "cloud-next-2026-sessions")
    assert c["talks"] == 47 and c["complete"] is True
    d = client.get("/api/catalog/cloud-next-2026-sessions").json()
    assert len(d["talks"]) == 47 and all(t["video_id"] and t["id"].startswith("cloud-next-2026-sessions:") for t in d["talks"])
    assert all(t["parsed"] is False for t in d["talks"])


def test_pasted_addresses_match_the_longest_prefix_and_unknown_ones_do_not(client, web):
    assert client.get("/api/catalog/match", params={"url": "https://www.youtube.com/playlist?list=PLIivdWyY5sqLZY4WH03ns4Pt2B8VzE1fq"}).json() == {"id": "cloud-next-2026-sessions"}
    assert client.get("/api/catalog/match", params={"url": "https://cloud.withgoogle.com/next/26/"}).json()["id"] == "cloud-next-2026-sessions"
    assert client.get("/api/catalog/match", params={"url": "https://unknown.example/conf"}).json() == {"id": None}
    assert web.calls == []                                   # matching never fetches anything
    assert client.get("/api/catalog/nope").status_code == 404


def test_parsed_flag_follows_the_store(client):
    from conftest import make_graph
    from backend.services.store import store
    vid = catalog.get("cloud-next-2026-sessions")["talks"][0]["video_id"]
    store.put_graph(vid, make_graph(vid, "A talk", [{"id": "c1", "label": "Agents", "start_s": 5}]))
    assert catalog.get("cloud-next-2026-sessions")["talks"][0]["parsed"] is True
