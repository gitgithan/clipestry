"""Live check of the sitemap finder against real conference editions (public GETs only, one site at a time).
Run:  .venv/bin/python tools/sitemap_probe.py [name-filter]      Addresses change between years, so each edition lists its own."""
import json, sys, time
sys.path.insert(0, ".")
from backend.services import sitemaps

EDITIONS = [  # (conference, year, address)
    ("AWS re:Invent", 2026, "https://reinvent.awsevents.com/"),
    ("AWS re:Invent", 2025, "https://reinvent.awsevents.com/on-demand/"),
    ("AWS re:Invent", 2023, "https://reinvent.awsevents.com/content/dam/reinvent/2023/"),
    ("AWS Summit", 2025, "https://aws.amazon.com/events/summits/"),
    ("Google I/O", 2026, "https://io.google/2026/explore/?focus_areas=AI"),
    ("Google I/O", 2025, "https://io.google/2025/"),
    ("Google I/O", 2024, "https://io.google/2024/"),
    ("Google I/O", 2023, "https://io.google/2023/"),
    ("Google I/O", 2021, "https://events.google.com/io/"),
    ("Google Cloud Next", 2025, "https://cloud.withgoogle.com/next/25"),
    ("Google Cloud Next", 2024, "https://cloud.withgoogle.com/next/24"),
    ("Microsoft Ignite", 2025, "https://ignite.microsoft.com/"),
    ("Microsoft Ignite", 2023, "https://ignite.microsoft.com/en-US/home"),
    ("Microsoft Build", 2025, "https://build.microsoft.com/"),
    ("Microsoft Build", 2024, "https://build.microsoft.com/en-US/sessions"),
    ("AI Engineer", 2025, "https://www.ai.engineer/"),
    ("AI Engineer", 2025, "https://www.ai.engineer/summit/2025"),
    ("AI Engineer", 2024, "https://www.ai.engineer/worldsfair/2024"),
    ("AI Engineer", 2025, "https://www.ai.engineer/worldsfair/2025"),
]

flt = (sys.argv[1] if len(sys.argv) > 1 else "").lower()
from concurrent.futures import ThreadPoolExecutor


def probe(e):
    conf, year, url = e
    t = time.time(); r = sitemaps.find_sitemap(url)
    sess = [g for g in r["groups"] if g["session_like"]]
    return {"conference": conf, "year": year, "address": url, "found": r["found"], "sitemap": r["sitemap"], "via": r["via"], "pages": len(r["urls"]),
            "session_groups": [(g["shape"], g["count"]) for g in sess[:4]], "tried": len(r["tried"]), "notes": r["notes"][:2], "secs": round(time.time() - t, 1)}


todo = [e for e in EDITIONS if not flt or flt in e[0].lower()]
with ThreadPoolExecutor(max_workers=6) as ex:          # editions are independent sites
    rows = list(ex.map(probe, todo))
for x in rows:
    print(f"{x['conference']:18} {x['year']}  {'FOUND ' if x['found'] else 'none  '} pages={x['pages']:<5} via={x['via'] or '-':13} {x['sitemap'] or ''}  {x['session_groups'][:2]}  ({x['secs']}s)", flush=True)
json.dump(rows, open("/tmp/claude-1000/s/108897203639/scratchpad/sitemap_probe.json", "w"), indent=1, ensure_ascii=False)
print(f"\n{sum(r['found'] for r in rows)}/{len(rows)} editions have a findable sitemap")
