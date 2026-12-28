#!/usr/bin/env python3
"""Fetch Wikidata entity snapshots (labels/descriptions/coordinates/info)
for the 14 major chokepoints; save raw responses as reproducibility
fixtures under data/geo/raw/wikidata/."""
import json, os, time, urllib.request, urllib.parse

RAW = "/home/z/my-project/game-v2/data/geo/raw/wikidata"
os.makedirs(RAW, exist_ok=True)

# curated, manually verified entity list (label -> QID from wbsearchentities)
CHOKEPOINTS = [
    ("strait-of-hormuz", "Q79883"),
    ("strait-of-malacca", "Q48359"),
    ("suez-canal", "Q899"),
    ("panama-canal", "Q7350"),
    ("bab-el-mandeb", "Q83318"),
    ("bosporus", "Q35958"),
    ("bering-strait", "Q11769"),
    ("strait-of-gibraltar", "Q36124"),
    ("strait-of-magellan", "Q48365"),
    ("taiwan-strait", "Q127031"),
    ("mozambique-channel", "Q165100"),
    ("great-belt", "Q204715"),
    ("strait-of-dover", "Q159898"),
    ("singapore-strait", "Q205655"),
]

results = []
for slug, qid in CHOKEPOINTS:
    params = urllib.parse.urlencode({
        "action": "wbgetentities",
        "ids": qid,
        "props": "labels|descriptions|claims|info",
        "languages": "en",
        "format": "json",
    })
    url = f"https://www.wikidata.org/w/api.php?{params}"
    req = urllib.request.Request(url, headers={"User-Agent": "farmandeh-geo-build/1.0 (data pipeline; contact: dev)"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                data = json.loads(r.read().decode())
            break
        except Exception as e:
            if attempt == 2:
                raise SystemExit(f"FAILED {qid}: {e}")
            time.sleep(2)
    ent = data["entities"][qid]
    # save raw snapshot
    with open(os.path.join(RAW, f"{slug}-{qid}.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, sort_keys=True, indent=1)
    # extract P625 (globe coordinates)
    p625 = ent.get("claims", {}).get("P625", [])
    coord = None
    if p625:
        dv = p625[0]["mainsnak"].get("datavalue", {}).get("value", {})
        coord = (dv.get("latitude"), dv.get("longitude"), dv.get("precision"))
    label = ent.get("labels", {}).get("en", {}).get("value", "")
    desc = ent.get("descriptions", {}).get("en", {}).get("value", "")
    rev = ent.get("lastrevid")
    results.append((slug, qid, label, desc, coord, rev))
    print(f"{qid} {label!r:32} rev={rev} coord={coord} | {desc[:60]}")
    time.sleep(0.7)

print(f"\n{len(results)} snapshots saved to {RAW}")
with_coord = [r for r in results if r[4]]
print(f"with coordinates: {len(with_coord)}/{len(results)}")
