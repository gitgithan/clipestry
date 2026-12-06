"""Live check of the conference explorer (public GETs + a headless browser loading public pages; one site at a time; nothing is parsed).
Run:  .venv/bin/python tools/explorer_probe.py [name-filter]      Addresses change between years, so each edition lists its own."""
import json, subprocess, sys, time
sys.path.insert(0, ".")
from backend.services import conference_agent

EDITIONS = [  # (conference, year, address)
    ("AWS re:Invent", 2026, "https://aws.amazon.com/events/reinvent/"),
    ("Google Cloud Next", 2025, "https://cloud.withgoogle.com/next/25"),
    ("Google Cloud Next", 2024, "https://cloud.withgoogle.com/next/24"),
    ("Google Cloud Next", 2026, "https://cloud.withgoogle.com/next/26"),
    ("Cloud Next (YouTube)", 2026, "https://www.youtube.com/playlist?list=PLIivdWyY5sqLZY4WH03ns4Pt2B8VzE1fq"),   # "Sessions Google Cloud Next 2026" on the Google Cloud Tech channel; 2024 and 2025 playlists were not found
    ("Microsoft Ignite", 2025, "https://ignite.microsoft.com/"),
    ("Microsoft Build", 2025, "https://build.microsoft.com/"),
    ("AI Engineer", 2025, "https://www.ai.engineer/"),
    ("Google I/O (playlist)", 2023, "https://www.youtube.com/playlist?list=PL590L5WQmH8dAqv03RCMbZrbzxqCn6W3O"),
]
OUT = "/tmp/claude-1000/s/108897203639/scratchpad/explorer_probe.json"

flt = (sys.argv[1] if len(sys.argv) > 1 else "").lower()
rows = []
for conf, year, url in EDITIONS:
    if flt and flt not in conf.lower():
        continue
    t = time.time()
    r = conference_agent.explore(url)
    c = r["coverage"]
    fac = ", ".join(f"{f['field']}({len(f['distinct_values'])})" for f in r["facets"]) or "-"
    rows.append({"conference": conf, "year": year, "address": url, "source": r["source"], "talks": c["talks"], "with_video": c["with_video"], "with_track": c["with_track"],
                 "complete": c["complete"], "facets": fac, "lane": r["lane_field"], "note": c["note"], "secs": round(time.time() - t), "steps": r["steps"], "sample": r["talks"][:3]})
    x = rows[-1]
    print(f"{conf:22} {year} {x['source']:9} talks={x['talks']:<5} video={x['with_video']:<5} track={x['with_track']:<5} complete={str(x['complete']):5} facets: {fac}  lane={x['lane']}  ({x['secs']}s)", flush=True)
    print(f"    {x['note'][:200]}", flush=True)
    json.dump(rows, open(OUT, "w"), indent=1, ensure_ascii=False)
