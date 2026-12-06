"""Sitemap finder: robots.txt first, year-scoped guesses, app pages that answer 200 for any path, broken pointers, indexes."""
from backend.services import sitemaps

URLSET = '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{}</urlset>'
INDEX = '<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{}</sitemapindex>'
APP = "<!doctype html><html><body><div id=root></div></body></html>"


def urlset(*urls):
    return URLSET.format("".join(f"<url><loc>{u}</loc></url>" for u in urls))


def test_parse_accepts_real_sitemaps_and_rejects_app_pages():
    assert sitemaps.parse_sitemap(urlset("https://a.io/x"))[0] == "urlset"
    assert sitemaps.parse_sitemap(INDEX.format("<sitemap><loc>https://a.io/s1.xml</loc></sitemap>")) == ("index", ["https://a.io/s1.xml"])
    assert sitemaps.parse_sitemap(APP) == (None, [])
    assert sitemaps.parse_sitemap("") == (None, [])
    assert sitemaps.parse_sitemap("<html><broken") == (None, [])


def test_year_scoped_sitemap_is_found_by_the_pasted_path(web):
    web.add(r"conf\.io/robots\.txt", status=404, text="nope")
    web.add(r"conf\.io/.*sitemap", text=APP)                                    # app page answers 200 for any path
    web.add(r"conf\.io/2026/sitemap\.xml$", text=urlset("https://conf.io/2026/explore/technical-session-1", "https://conf.io/2026/explore/technical-session-2",
                                                       "https://conf.io/2026/explore/codelab-1"))
    r = sitemaps.find_sitemap("https://conf.io/2026/explore/?focus_areas=AI")
    assert r["found"] and r["sitemap"] == "https://conf.io/2026/sitemap.xml" and r["via"] == "guessed path"
    assert r["groups"][0] == {"shape": "explore/technical-session-{n}", "count": 2, "example": "https://conf.io/2026/explore/technical-session-1", "session_like": True}
    assert any(t["result"] == "not a sitemap" for t in r["tried"])             # the app pages were seen and not trusted


def test_robots_pointer_is_used_and_a_broken_pointer_is_reported(web):
    web.add(r"good\.com/robots\.txt", text="User-agent: *\nSitemap: https://good.com/maps/all.xml\n")
    web.add(r"good\.com/maps/all\.xml", text=urlset("https://good.com/talks/1"))
    r = sitemaps.find_sitemap("https://good.com/")
    assert r["found"] and r["via"] == "robots.txt" and r["urls"] == ["https://good.com/talks/1"]

    web.add(r"bad\.com/robots\.txt", text="Sitemap: https://bad.com/content/dam/sitemap.xml\n")
    web.add(r"bad\.com/content/dam/sitemap\.xml", status=404, text=APP)
    web.add(r"bad\.com/sitemap\.xml$", status=404, text=APP)
    r = sitemaps.find_sitemap("https://bad.com/")
    assert not r["found"] and r["urls"] == []
    assert any("not a working sitemap" in n for n in r["notes"]) and any("no sitemap found" in n for n in r["notes"])


def test_sitemap_index_is_followed_and_pages_are_deduplicated(web):
    web.add(r"idx\.com/robots\.txt", status=404)
    web.add(r"idx\.com/sitemap\.xml$", text=INDEX.format("<sitemap><loc>https://idx.com/a.xml</loc></sitemap><sitemap><loc>https://idx.com/b.xml</loc></sitemap>"))
    web.add(r"idx\.com/a\.xml$", text=urlset("https://idx.com/s/1", "https://idx.com/s/2"))
    web.add(r"idx\.com/b\.xml$", text=urlset("https://idx.com/s/2", "https://idx.com/s/3"))
    r = sitemaps.find_sitemap("idx.com")
    assert r["kind"] == "index" and r["children"] == ["https://idx.com/a.xml", "https://idx.com/b.xml"]
    assert r["urls"] == ["https://idx.com/s/1", "https://idx.com/s/2", "https://idx.com/s/3"]


def test_private_addresses_are_never_fetched(web):
    r = sitemaps.find_sitemap("http://127.0.0.1/")
    assert not r["found"] and web.urls("127.0.0.1") == []
