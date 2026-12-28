#!/usr/bin/env python3
"""P05 wave 4, task 1/4 (WBS-008047): settlement point source record + licence audit.

Appends audit row LA-2026-005 (settlement-points, Natural Earth v5.1.2
populated places, public domain) to game-v2/data/geo/source-register.json and
creates the dedicated source record file game-v2/data/geo/settlements-source.json
(the deliverable demanded by the WBS-008047 FILES field).

Idempotent: skips writing if the audit row / file already exist with the
same content. Byte counts and sha256 are re-computed from the raw blob on
disk, never hard-coded from the conversation.
"""
import hashlib
import json
import sys
from pathlib import Path

V2 = Path("/home/z/my-project/game-v2")
GEO = V2 / "data" / "geo"
RAW = GEO / "raw" / "ne_10m_populated_places_simple.geojson"
REGISTER = GEO / "source-register.json"
SOURCE_FILE = GEO / "settlements-source.json"

NE_TAG = "v5.1.2"
ORIGIN = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/"
    "v5.1.2/geojson/ne_10m_populated_places_simple.geojson"
)
DATASET = "ne_10m_populated_places_simple"
SHA = hashlib.sha256(RAW.read_bytes()).hexdigest()
BYTES = RAW.stat().st_size

blob = json.loads(RAW.read_text(encoding="utf-8"))
feats = blob["features"]
assert all(f["geometry"] and f["geometry"]["type"] == "Point" for f in feats)
assert all(str(f["properties"].get("name", "")).strip() for f in feats)
assert len({f["properties"]["ne_id"] for f in feats}) == len(feats)
FEATURE_COUNT = len(feats)

NOTES = (
    "Settlement point source for WBS-008047..008050. Rides the same archived "
    "Natural Earth v5.1.2 public-domain dedication as LA-2026-001..003 (same "
    "publisher, same release tag, same licence file); the GeoNames cities "
    "candidate (CC-BY 4.0 attribution obligation) and the OSM candidate "
    "(ODbL share-alike) were NOT taken. Only point identity fields are in "
    "scope for GEO (ne_id, name, admin names, coordinates, feature class); "
    "population/economic columns of the source are owned by the POP domain "
    "and are NOT ingested by this record. 119 rows lack adm1name in the "
    "source — parent assignment is by point-in-province (WBS-008048), not "
    "by name matching."
)

REVIEWER = (
    "P05 wave 4 session (WBS-008047 acquisition); independent review "
    "P05-RV-4 pending with the wave"
)

register = json.loads(REGISTER.read_text(encoding="utf-8"))
existing = [a for a in register["audits"] if a["source"]["sourceClass"] == "settlement-points"]
if existing:
    print(f"settlement-points audit row already present: {existing[0]['auditId']}")
else:
    audit_row = {
        "auditId": "LA-2026-005",
        "source": {
            "name": "Natural Earth",
            "dataset": DATASET,
            "version": "5.1.2",
            "kind": "data",
            "origin": ORIGIN,
            "sha256": SHA,
            "sourceClass": "settlement-points",
        },
        "licence": {
            "name": "Public Domain (direct dedication)",
            "spdx": None,
            "provenance": "data/geo/raw/licences/natural-earth-terms.txt",
        },
        "verdict": "approved L9 (ADR-0010 amendment 2026-12-28)",
        "reviewer": REVIEWER,
        "date": "2026-12-28",
        "notes": NOTES,
    }
    register["audits"].append(audit_row)
    REGISTER.write_text(json.dumps(register, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("appended LA-2026-005 to source-register.json")

source_record = {
    "_comment": (
        "GEO settlement-points source record (WBS-008047) — one audited "
        "public-domain settlement source, recorded BEFORE any load. The "
        "licence record is audit row LA-2026-005 in data/geo/source-register.json; "
        "the raw blob sha256 is verified on every build by "
        "scripts/build-geo-data.mjs (settlements input). The settlement "
        "dataset itself (parent assignment via point-in-province) is built "
        "by WBS-008048. Confidence layer (AUTO-044): documented — every "
        "value is traceable to the pinned source blob."
    ),
    "type": "farmandeh/geo-settlements-source@1",
    "settlementSources": [
        {
            "name": "Natural Earth",
            "dataset": DATASET,
            "version": "5.1.2",
            "kind": "data",
            "origin": ORIGIN,
            "localPath": "data/geo/raw/ne_10m_populated_places_simple.geojson",
            "sha256": SHA,
            "bytes": BYTES,
            "sourceClass": "settlement-points",
            "licence": {
                "name": "Public Domain (direct dedication)",
                "spdx": None,
                "provenance": "data/geo/raw/licences/natural-earth-terms.txt",
            },
            "audit": {
                "auditId": "LA-2026-005",
                "result": "approved",
                "verdict": "approved L9 (ADR-0010 amendment 2026-12-28)",
                "compatible": True,
                "reviewer": REVIEWER,
                "date": "2026-12-28",
            },
            "confidence": "documented",
            "characteristics": {
                "featureCount": FEATURE_COUNT,
                "geometryType": "Point",
                "identityField": "ne_id",
                "notes": NOTES,
            },
        }
    ],
}

if SOURCE_FILE.exists() and json.loads(SOURCE_FILE.read_text(encoding="utf-8")) == source_record:
    print("settlements-source.json already up to date")
else:
    SOURCE_FILE.write_text(json.dumps(source_record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote settlements-source.json ({FEATURE_COUNT} features pinned)")

print(f"blob: {BYTES} bytes, sha256 {SHA[:16]}...")
sys.exit(0)
