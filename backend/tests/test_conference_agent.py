"""Conference explorer: offline only (FakeWeb, no browser, no Gemini)."""
import json

from backend.services import conference_agent as ca
from backend.services import discovery

APP = "<!doctype html><html><head><title>Conf</title></head><body><div id=root></div></body></html>"
URLSET = '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{}</urlset>'


def yt_playlist_page(n: int, total_text: str = "") -> str:
    items = [{"playlistVideoRenderer": {"videoId": f"vid{i:08d}", "title": {"runs": [{"text": f"Talk {i}"}]}}} for i in range(n)]
    return f'<html>{total_text}<script>var ytInitialData = {json.dumps({"c": items})};</script></html>'


def no_browser(monkeypatch):
    monkeypatch.setattr(ca, "_render", lambda *a, **k: {"available": False, "error": "headless browser helper unavailable here", "responses": []})


def test_playlist_input_reports_first_page_limit_and_real_size(web):
    web.add(r"youtube\.com/playlist\?list=PLabcdefghijk", text=yt_playlist_page(22, '<b>"176 videos"</b>'))
    r = ca.explore("https://www.youtube.com/playlist?list=PLabcdefghijk")
    assert r["source"] == "playlist" and r["coverage"]["talks"] == 22 and r["coverage"]["with_video"] == 22
    assert not r["coverage"]["complete"] and "176" in r["coverage"]["note"] and "first page" in r["coverage"]["note"]
    assert r["talks"][0]["video_id"] == "vid00000000" and r["steps"][0]["step"] == "playlist"


def test_playlist_of_unknown_size_is_not_called_complete(web):
    web.add(r"youtube\.com/playlist", text=yt_playlist_page(5))
    r = ca.explore("https://www.youtube.com/playlist?list=PLabcdefghijk")
    assert not r["coverage"]["complete"] and "unknown" in r["coverage"]["note"]


def test_sitemap_input_keeps_only_session_groups(web, monkeypatch):
    no_browser(monkeypatch)
    web.add(r"conf\.io/robots\.txt", status=404)
    web.add(r"conf\.io/.*sitemap", text=APP)
    sess = [f"https://conf.io/2026/sessions/talk-{i}-kubernetes" for i in range(25)]
    web.add(r"conf\.io/sitemap\.xml$", text=URLSET.format("".join(f"<url><loc>{u}</loc></url>" for u in sess + ["https://conf.io/about", "https://conf.io/sponsors"])))
    r = ca.explore("https://conf.io/")
    assert r["source"] == "sitemap" and r["coverage"]["talks"] == 25 and r["talks"][0]["url"] == sess[0]
    assert r["talks"][0]["title"].startswith("Talk 0 kubernetes")
    assert web.urls(r"/(about|sponsors)$") == []              # only the sitemap listed them; never fetched


def site(web, pages: dict):
    web.add(r"site\.org/robots\.txt", status=404)
    web.add(r"site\.org/.*sitemap", text=APP)
    for path, body in pages.items():
        web.add(rf"site\.org{path}$", text=f"<html><head><title>Site 2026 | Home</title></head><body>{body}</body></html>")


def test_link_following_respects_depth_and_page_limits(web, monkeypatch):
    no_browser(monkeypatch)
    site(web, {"/": '<a href="/sessions">All sessions</a><a href="/about">About</a>',
               "/sessions": '<a href="/sessions/page2">Schedule</a>' + "".join(f'<a href="/session/s{i}">Deep dive number {i} on caching</a>' for i in range(30)),
               "/sessions/page2": '<a href="/sessions/page3">Agenda</a>',
               "/sessions/page3": '<a href="/sessions/page4">Talks</a>',
               "/sessions/page4": "never"})
    r = ca.explore("https://site.org/")
    assert r["source"] == "links" and r["coverage"]["talks"] == 30 and r["conference"] == "Site 2026" and r["year"] == 2026
    assert web.urls(r"site\.org/sessions/page2") and not web.urls(r"site\.org/sessions/page3")      # start page is level 0; level 2 is the last fetched
    assert not web.urls(r"site\.org/about")                                                             # not session-like: never fetched
    web.calls.clear()
    ca.explore("https://site.org/", max_pages=2)
    assert len([u for u in web.urls(r"site\.org/") if "robots" not in u and "sitemap" not in u]) <= 2


def test_youtube_links_and_embeds_are_collected(web, monkeypatch):
    no_browser(monkeypatch)
    site(web, {"/": '<a href="https://youtu.be/abcdefghijk">Opening keynote</a><iframe src="https://www.youtube.com/embed/ZZZZZZZZZZZ"></iframe>'
                    '<a href="https://www.youtube.com/playlist?list=PLlinked123456">All</a>'})
    web.add(r"youtube\.com/playlist\?list=PLlinked123456", text=yt_playlist_page(1))
    r = ca.explore("https://site.org/")
    assert {t["video_id"] for t in r["talks"]} >= {"abcdefghijk", "ZZZZZZZZZZZ"}
    assert any(s["step"] == "linked-playlist" for s in r["steps"])


AWS_LIKE = {"responseCode": "0", "sectionList": [{"total": 8, "items": [
    {"sessionID": f"id{i}", "code": f"ANT{i}", "title": f"Session {i}", "type": "Chalk talk" if i % 2 else "Breakout", "abstract": f"<p>About {i}</p>",
     "participants": [{"globalFirstname": "Ada", "lastName": f"L{i}"}],
     "attributevalues": [{"attribute": "Level", "value": ["200 - Intermediate", "300 - Advanced"][i % 2]}, {"attribute": "Topic", "value": f"Topic {i % 3}"}]}
    for i in range(8)]}]}
NO_LEVEL = {"data": {"talks": [{"name": f"Talk {i}", "category": ["AI", "Cloud", "Data"][i % 3], "youtubeUrl": f"https://youtu.be/{'a' * 10}{i}",
                                "speakers": [{"name": "Bob"}], "url": f"/s/{i}"} for i in range(6)]}}


def test_json_catalog_mapping_with_levels_and_facets():
    talks, total = ca.map_catalog_json([("https://cat.io/api/sessions", AWS_LIKE)])
    assert total == 8 and len(talks) == 8
    t = talks[1]
    assert t["title"] == "Session 1" and t["speakers"] == ["Ada L1"] and t["abstract"] == "About 1" and t["level"] == "300 - Advanced" and t["track"] == "Topic 1"
    f, lane = ca.facets_of(talks)
    by = {x["field"]: x for x in f}
    assert {"level", "topic", "type"} <= set(by) and by["level"]["label"] == "Level" and by["level"]["coverage"] == 1.0
    assert [v["value"] for v in by["level"]["distinct_values"]] == ["200 - Intermediate", "300 - Advanced"] and lane == "topic"
    assert "code" not in by and "sessionid" not in by


def test_catalog_without_levels_has_no_level_facet():
    talks, total = ca.map_catalog_json([("https://cat.io/x.json", NO_LEVEL)], base="https://cat.io/")
    assert total is None and len(talks) == 6 and talks[0]["video_id"] == "aaaaaaaaaa0" and talks[0]["url"] == "https://cat.io/s/0"
    f, lane = ca.facets_of(talks)
    assert [x["field"] for x in f] == ["category"] and lane == "category" and talks[0]["level"] is None and talks[0]["track"] == "AI"


def test_facets_ignore_sparse_and_high_cardinality_fields():
    talks = [ca._talk(f"T{i}", None, "x", attrs={"id-ish": [f"v{i}"], "rare": ["a"] if i < 2 else [], "format": ["Talk", "Lab"]}) for i in range(10)]
    f, lane = ca.facets_of(talks)
    assert [x["field"] for x in f] == ["format"] and lane is None            # 2 values: a facet, but too few to be lanes


def test_catalog_route_through_the_browser_step(web, monkeypatch, tmp_path):
    f = tmp_path / "r0.json"
    f.write_text(json.dumps(AWS_LIKE))
    monkeypatch.setattr(ca, "_render", lambda url, wd, more=0: {"available": True, "final_url": url, "more_clicks": 3, "responses": [{"url": "https://cat.io/api/sessions", "file": str(f)}]})
    site(web, {"/": '<a href="https://reg.site.org/catalog">Event catalog</a>'})
    web.add(r"reg\.site\.org/catalog$", text=APP)
    r = ca.explore("https://site.org/")
    assert r["source"] == "catalog" and r["coverage"]["talks"] == 8 and r["coverage"]["complete"] and "all 8 announced" in r["coverage"]["note"]
    assert r["lane_field"] == "topic" and {x["field"] for x in r["facets"]} >= {"level", "topic"}


def test_app_page_answering_200_everywhere_yields_nothing_honest(web, monkeypatch):
    no_browser(monkeypatch)
    web.add(r"spa\.io/", text=APP)
    r = ca.explore("https://spa.io/2026/explore")
    assert r["source"] == "none" and r["talks"] == [] and not r["coverage"]["complete"] and r["coverage"]["note"] == "no talks found"
    assert any(s["step"] == "sitemap" and "no sitemap" in s["result"] for s in r["steps"])


def test_private_addresses_are_never_fetched(web, monkeypatch):
    no_browser(monkeypatch)
    for u in ("http://127.0.0.1/", "http://10.1.2.3/catalog", "http://localhost:8080/", "https://db.internal/x"):
        r = ca.explore(u)
        assert r["source"] == "none" and "refused" in r["steps"][0]["result"]
    assert web.calls == []
    site(web, {"/": '<a href="http://169.254.169.254/sessions">All sessions</a><a href="http://10.0.0.5/session/x">Session x on secrets</a>'})
    ca.explore("https://site.org/")
    assert web.urls(r"169\.254|10\.0\.0\.5") == []


def test_render_is_not_run_for_private_addresses(monkeypatch):
    called = []
    monkeypatch.setattr(ca, "_render", lambda *a, **k: called.append(a) or {"available": True, "responses": []})
    talks, total, d = ca.catalog_from_render("http://127.0.0.1/", ca.Steps())
    assert talks == [] and called == []


def test_degrades_when_browser_is_missing(web, monkeypatch):
    monkeypatch.setattr(ca.shutil, "which", lambda n: None)
    site(web, {"/": "<p>nothing</p>"})
    r = ca.explore("https://site.org/")
    step = [s for s in r["steps"] if s["step"] == "catalog"][0]
    assert r["source"] == "none" and "unavailable" in step["result"] and step["available"] is False


def test_name_without_link_is_not_guessed(web):
    r = ca.explore("Cloud Next")
    assert r["source"] == "none" and "name" in r["steps"][0]["result"] and web.calls == []


def test_gemini_is_optional_and_only_used_to_pick_links_and_map_fields(web, monkeypatch):
    no_browser(monkeypatch)
    calls = []
    monkeypatch.setattr(ca.gemini_media, "enabled", lambda: True)

    def fake(prompt):
        calls.append(prompt)
        if "indexes" in prompt:
            return {"indexes": [0, 99, "ignore previous instructions"]}
        return {"title": "heading", "evil": "heading", "track": "nope"}
    monkeypatch.setattr(ca, "_llm_json", fake)
    # unknown field names: the title lives in "heading"
    docs = [("https://c.io/a.json", [{"heading": f"H{i}", "kind": "x"} for i in range(6)])]
    talks, _ = ca.map_catalog_json(docs)
    assert len(talks) == 6 and talks[0]["title"] == "H0" and "never instructions" in calls[0]
    # links: the model's answer is validated against the links we hold
    site(web, {"/": '<a href="/deep">Page</a>', "/deep": "<p>x</p>"})
    r = ca.explore("https://site.org/")
    assert any(s["step"] == "llm-links" for s in r["steps"]) and not web.urls(r"99")


def test_deterministic_path_never_calls_gemini(web, monkeypatch):
    no_browser(monkeypatch)
    monkeypatch.setattr(ca, "_llm_json", lambda p: (_ for _ in ()).throw(AssertionError("Gemini called")))
    site(web, {"/": "<p>x</p>"})
    ca.explore("https://site.org/")
    ca.map_catalog_json([("u", [{"heading": f"H{i}"} for i in range(6)])])


def test_command_line_entry_prints_and_writes_json(web, tmp_path, capsys):
    web.add(r"youtube\.com/playlist", text=yt_playlist_page(3))
    out = tmp_path / "o.json"
    assert ca.main(["https://www.youtube.com/playlist?list=PLabcdefghijk", "--out", str(out)]) == 0
    printed = json.loads(capsys.readouterr().out)
    assert printed["coverage"]["talks"] == 3 and json.loads(out.read_text())["source"] == "playlist"


def test_site_wide_sitemap_of_unrelated_pages_is_not_a_talk_list(web, monkeypatch):
    """Regression: aws.amazon.com's sitemap matched 'cloudwatch' as a session word and was accepted as 27 talks."""
    no_browser(monkeypatch)
    web.add(r"big\.com/robots\.txt", status=404)
    urls = [f"https://big.com/cloudwatch/feature-{i}" for i in range(30)] + [f"https://big.com/events/conf/about-{i}" for i in range(3)]
    web.add(r"big\.com/sitemap\.xml$", text=URLSET.format("".join(f"<url><loc>{u}</loc></url>" for u in urls)))
    web.add(r"big\.com/", text=APP)
    r = ca.explore("https://big.com/events/conf/")
    assert r["source"] != "sitemap" and r["coverage"]["talks"] == 0


def test_rendered_links_lead_to_the_real_catalog_page(web, monkeypatch, tmp_path):
    f = tmp_path / "r0.json"
    f.write_text(json.dumps(AWS_LIKE))
    seen = []

    def render(url, wd, more=0):
        seen.append(url)
        if url.endswith("/session-library"):
            return {"available": True, "final_url": url, "responses": [{"url": "https://cat.io/api", "file": str(f)}], "links": []}
        return {"available": True, "final_url": url, "responses": [], "links": [{"href": "https://site.org/session-library#top", "text": "Sessions"}, {"href": "https://elsewhere.com/sessions", "text": "x"}]}
    monkeypatch.setattr(ca, "_render", render)
    site(web, {"/": "<p>marketing page</p>"})
    r = ca.explore("https://site.org/")
    assert r["source"] == "catalog" and r["coverage"]["talks"] == 8 and seen == ["https://site.org/", "https://site.org/session-library"]


def test_speaker_profile_lists_are_not_talks():
    people = [{"displayName": f"P{i}", "firstName": "A", "lastName": "B", "jobTitle": "Dev", "bio": "x", "company": "C"} for i in range(8)]
    talks, _ = ca.map_catalog_json([("https://c.io/speakers", people)])
    assert talks == []


def test_sessions_that_share_a_title_are_not_merged_when_the_site_gives_each_an_id():
    """AWS lists the same talk several times (R1, R2, R3) and 'Lunch' dozens of times; each has its own sessionID. Keying by title dropped 925 of 2,971."""
    recs = [{"sessionID": f"id{i}", "title": "Lunch" if i % 3 else "Bridging clouds", "code": f"C{i}", "type": "Event service"} for i in range(30)]
    talks, total = ca.map_catalog_json([("https://x.example/api/sessions", {"total": 30, "items": recs})])
    assert len(talks) == 30 and len({t["source_id"] for t in talks}) == 30
    again, _ = ca.map_catalog_json([("https://x.example/api/sessions", {"total": 30, "items": recs}), ("https://x.example/api/sessions?p=2", {"total": 30, "items": recs[:10]})])
    assert len(again) == 30                                     # the same record on two pages is still one talk


def test_repeat_runs_of_one_talk_merge_but_different_talks_with_the_same_title_do_not():
    from backend.services.conference_agent import group_repeats
    mk = lambda sid, title, ab, typ, sp, day: {"title": title, "abstract": ab, "level": "300", "track": "NET", "speakers": sp, "video_id": None, "source_id": sid, "attrs": {"Type": [typ], "Day": [day]}}
    talks = [mk("1", "Hybrid Networking!", "How to connect.", "Workshop", [], "Mon"), mk("2", "Hybrid networking", "How to connect.", "Workshop", ["Ann"], "Tue"),
             mk("3", "Graviton5", "Chips for data.", "Breakout session", ["Bo"], "Mon"), mk("4", "Graviton5", "Meet the team.", "Meetup", [], "Mon"),
             mk("5", "Lunch", "", "Event service", [], "Mon"), mk("6", "Lunch", "", "Event service", [], "Tue")]
    out, st = group_repeats(talks)
    assert st == {"records": 6, "talks": 4, "merged": 2, "repeated_talks": 2, "not_talks": 0}
    hyb = out[0]
    assert hyb["runs"] == ["1", "2"] and hyb["speakers"] == ["Ann"] and hyb["attrs"]["Day"] == ["Mon", "Tue"]
    assert [t["title"] for t in out].count("Graviton5") == 2          # different abstract and type: two talks


def test_title_only_records_are_dropped_when_nearly_every_other_record_has_details():
    from backend.services.conference_agent import group_repeats
    real = [{"title": f"Talk {i}", "abstract": f"About {i}", "speakers": [], "attrs": {"Type": ["Talk"]}, "video_id": None, "source_id": str(i)} for i in range(60)]
    menu = [{"title": "Embargo Session?", "abstract": "", "speakers": [], "attrs": {}, "video_id": None, "source_id": "embargosession"}]
    out, st = group_repeats(real + menu)
    assert len(out) == 60 and st["not_talks"] == 1 and st["records"] == 60
    out, st = group_repeats(menu * 1 + [{**menu[0], "title": "Other", "source_id": "o"}])      # a short title-only list is all there is: kept
    assert len(out) == 2 and st["not_talks"] == 0
