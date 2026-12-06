"""YouTube Data API wrapper: paging, skipped private videos, no key means no call, durations."""
from backend.services import youtube_api as yt


def page(ids, nxt=None):
    return {"items": [{"snippet": {"title": t, "resourceId": {"videoId": v}, "publishedAt": "2026-12-01T00:00:00Z", "channelTitle": "C"}} for v, t in ids],
            **({"nextPageToken": nxt} if nxt else {})}


def test_no_key_means_no_request(web, monkeypatch):
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    assert yt.playlist_items("PL1") is None and not yt.enabled() and web.calls == []


def test_all_pages_are_read_and_private_videos_are_skipped(web, monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    web.add(r"playlistItems.*playlistId=PL1(?!.*pageToken)", json=page([("a1", "One"), ("a2", "Private video")], nxt="T2"))
    web.add(r"playlistItems.*pageToken=T2", json=page([("a3", "Three")]))
    got = yt.playlist_items("PL1")
    assert [v["video_id"] for v in got] == ["a1", "a3"] and got[0]["published"] == "2026-12-01"
    assert all("key=k" in u for u in web.urls("playlistItems"))        # the key is sent to Google only, never returned


def test_durations_parse_iso_lengths(web, monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    web.add(r"/videos", json={"items": [{"id": "v1", "contentDetails": {"duration": "PT1H2M3S"}}, {"id": "v2", "contentDetails": {"duration": "PT45M"}}]})
    assert yt.video_durations(["v1", "v2"]) == {"v1": 3723, "v2": 2700}
