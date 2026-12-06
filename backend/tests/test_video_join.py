"""Joining site metadata with YouTube videos: code first, then same title, then a clear best overlap; never guess, never reuse a video."""
from backend.services.video_join import join, norm


def T(title, code=None):
    return {"title": title, "attrs": {"abbreviation": [code]} if code else {}}


def V(vid, title, description=""):
    return {"video_id": vid, "title": title, "description": description}


def test_titles_lose_event_prefixes_and_channel_suffixes():
    assert norm("AWS re:Invent 2026 - Data & AI Keynote") == "data ai keynote"
    assert norm("Building agents | Amazon Web Services") == "building agents"


def test_match_by_session_code_then_title_then_overlap():
    talks = [T("Bridging clouds", "NET307-R1"), T("CEO Keynote with Matt Garman"), T("Scaling serverless agents on AWS Lambda in real production")]
    vids = [V("v1", "Whatever the title says (NET307)"), V("v2", "AWS re:Invent 2026 - CEO Keynote with Matt Garman"), V("v3", "Scaling serverless agents on AWS Lambda in real production today")]
    r = join(talks, vids)
    assert [t.get("video_id") for t in talks] == ["v1", "v2", "v3"]
    assert (r["by_code"], r["by_title"], r["by_overlap"], r["unmatched_videos"]) == (1, 1, 1, 0)


def test_no_guessing_and_no_video_reuse():
    talks = [T("Intro to databases"), T("Intro to databases ")]
    r = join(talks, [V("v1", "Intro to databases"), V("v9", "Something unrelated entirely")])
    assert sum(1 for t in talks if t.get("video_id")) == 1 and r["unmatched_videos"] == 1
    assert join([T("Alpha beta")], [V("x", "Gamma delta")])["matched"] == 0


def test_a_title_inside_a_longer_video_title_matches_but_only_when_clear():
    talks = [T("CEO Keynote"), T("Partner Keynote")]
    vids = [V("a", "AWS re:Invent 2026 - CEO Keynote with Matt Garman"), V("b", "AWS re:Invent 2026 - AWS Partner Keynote")]
    assert join(talks, vids)["matched"] == 2 and talks[0]["video_id"] == "a" and talks[1]["video_id"] == "b"
