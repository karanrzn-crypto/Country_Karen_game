#!/usr/bin/env python3
"""One-off workbook update for P05 wave 5 (CHG-032) — the border/claims
dataset task: WBS-008027 -> COMPLETED & VERIFIED with evidence and the
P05-RV-5 review verdict; the executed-test registrations TC-0424/TC-0425
appended to 10_TEST_CATALOG; the CHG-032 changelog row; and the digest
sync (wbs_all.json + tasks_by_system/GEO.json + workbook_sheets.json)."""
import json

import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
WBS_ALL = "/home/z/my-project/game-v2/docs/plan/wbs_all.json"
GEO_DIGEST = "/home/z/my-project/game-v2/docs/plan/tasks_by_system/GEO.json"
SHEETS_DIGEST = "/home/z/my-project/game-v2/docs/plan/workbook_sheets.json"

EVIDENCE = {
    "WBS-008027": (
        "data/geo/borders.geojson.br (brotli, sha256-pinned in "
        "data/geo/manifest.json): 252 country border features derived from "
        "the committed 4,589-province dataset by dissolve-by-admin "
        "shared-edge cancellation (rule R7 of scripts/build-geo-data.mjs) — "
        "370,791 interior edges cancelled, 68,555 land-border edges kept "
        "one half-edge per country, 404,766 coast edges kept; every vertex "
        "is a byte-untouched source coordinate (the first-seen raw pair "
        "per junction — the P05-RV-5 review verified all 525,389 "
        "country-ring vertices with 0 alien coordinates), rings "
        "re-assembled by angular face stitching (right-face rule, "
        "successor of the twin in CCW order) and normalised to RFC 7946 "
        "(outer CCW, holes CW; 17 hole rings — the enclaves, e.g. Lesotho "
        "inside South Africa, Vatican + San Marino inside Italy). "
        "Antarctica excluded per spec GEO#edge-cases row 6 (DEC-007, "
        "ASM-GEO-01) with a ledger row. 100 percent of features carry the "
        "complete source record (dataset, version, audit LA-2026-001, the "
        "R7 derivation rule; 0 without) plus the documented confidence "
        "tier. data/geo/claims.json (farmandeh/geo-claims@1): 196 rows — "
        "188 iso-tilde markers (Natural Earth's unassigned/claimed-area "
        "encoding) + 9 dispute-note rows (Nagorno-Karabakh x8, Golan x1), "
        "1 both — every row with per-row source evidence (a source or the "
        "value none in every row: 0 without), sov_a3/adm0_a3 carried "
        "verbatim and never interpreted, and the sov!=adm0 comparison "
        "deliberately NOT a marker (675 features disagree through Natural "
        "Earth's internal X1 subordinate-sovereignty coding — GB1/FR1/"
        "US1/CH1 — documented in the table header as not a dispute "
        "statement). The 71-edge gap work-list of the wave-2 topology "
        "validator is discharged with a per-row evidence ledger in "
        "data/geo/reports/borders-validation.json: 68 ocean/estuary-"
        "connected notches (Dundee/Tay, Macerata, Samoa, Nauru, Malta, "
        "Bermuda, Caspian shore of Lankaran among them), 1 enclosed "
        "Caspian shoreline row evidenced by 7 committed hydrography "
        "features (coastlines + rivers), 2 Uruguay-river channel quads "
        "(Brazil/Uruguay) kept as unowned channel slivers under the "
        "documented <=100 km2 rule — every row kept-as-coastline, 0 "
        "REQUIRES-RULE, no land fabricated over water. Shared borders "
        "under GEO.017: all 68,555 province-level inter-country edges "
        "appear identically in the country dataset (0 missing, 0 extra, "
        "0 self-pairs, 0 multi-use); the country topology re-run shows "
        "0 overlaps with 3 residual gap-rule edges, each traced to a "
        "ledger row. TC-0424 + TC-0425 (packages/sim-data/geo/tests/"
        "borders.test.ts + claims.test.ts, 27 tests) lock the "
        "re-derivation feature-for-feature, the acceptance audits, the "
        "ledger discharge and the spot structures hermetically (manifest "
        "sha256-verified blobs).",
        "P05-RV-5 PASS with four independent cross-checks beyond the "
        "suites: (1) AREA CONSERVATION — the authalic sum of the 252 "
        "country polygons equals the sum over their provinces to "
        "1.11e-13 percent relative (134,466,170.088 km2 on both sides; "
        "worst per-country delta Vatican 6.34e-10 percent) — the "
        "dissolve changes no territory; (2) SHARED-EDGE RECONCILIATION — "
        "370,791 interior + 68,555 cross-country = 439,346, exactly the "
        "topology suite's independently locked sharedEdgeCount; "
        "(3) COORDINATE PROVENANCE — 0 of 525,389 country-ring vertices "
        "is alien to the province rings (no invented coordinates); "
        "(4) the Iran/Turkey contact is 202 identical undirected edges "
        "in both features. Two review findings were closed in-wave: the "
        "sov!=adm0 marker candidate was rejected after the census showed "
        "it to be X1-coding noise (675 features), and a claims floor "
        "guard (<100 rows / <150 tilde refuses the build) was added "
        "after a field-rename collapse to 0 rows had passed the per-row "
        "acceptance vacuously — an empty table can never pass again.",
        "",
    ),
}

TEST_ROWS = [
    (
        "TC-0424", "WBS-008027", "GEO", "P05", "UT,DA,PT",
        "Country border dissolve + the GEO.017 shared-border consistency "
        "check: synthetic fixtures (same-country edge cancellation, "
        "cross-country border on both sides, enclave hole rings, the "
        "channel/lake/sliver gap-ledger paths, winding refusal, "
        "determinism, excluded-countries ledger) and committed-dataset "
        "locks",
        "unit+dataset: the dissolve over the committed 4,589 provinces "
        "re-derives the committed borders.geojson.br feature-for-feature "
        "(manifest sha256-verified); GEO.017 re-runs against the "
        "province-level inter-country edge set; the topology validator "
        "re-runs over the 252 country features",
        "all locks hold: 252 features 0 without source, 68,555 shared "
        "edges 0 mismatches, the 71-row gap ledger fully discharged "
        "(0 REQUIRES-RULE), 0 overlaps, spot structures (Iran 31 "
        "provinces in the 1.4-1.9M km2 band, the Lesotho hole, Italy's "
        "two enclaves)",
        "Y", "PASS", "2026-12-29",
        "packages/sim-data/geo/tests/borders.test.ts",
    ),
    (
        "TC-0425", "WBS-008027", "GEO", "P05", "UT,DA",
        "The claims/status marker table: synthetic marker derivation "
        "(iso-tilde + dispute-note, per-row evidence fields, note "
        "census, the literal 'none' acceptance path) and committed-"
        "dataset locks (196 rows 0 without source-or-none, the 188/9/1 "
        "marker census, Kosovo/Nagorno-Karabakh/Golan spot rows, the "
        "6 rows outside the province dataset flagged, the full note "
        "census reviewable in the report)",
        "unit+dataset: validateClaimsTable over the committed claims.json "
        "(manifest sha256-verified) + deriveClaimMarkers on synthetic "
        "fixtures",
        "acceptance 2 holds hermetically; the mechanical marker rules "
        "are locked (West Bank/Gaza Strip correctly absent — their "
        "status lives in the sov/adm0 pair, deliberately not a marker)",
        "Y", "PASS", "2026-12-29",
        "packages/sim-data/geo/tests/claims.test.ts",
    ),
]

CHANGELOG = (
    "CHG-032",
    "2026-12-29",
    "v1.22",
    "Wave completion",
    "P05 wave 5 — the border/claims dataset task (WBS-008027): the "
    "country border dataset borders.geojson.br (252 administering "
    "entities; Antarctica excluded per DEC-007/ASM-GEO-01 with a ledger "
    "row) derived from the committed provinces by dissolve-by-admin "
    "shared-edge cancellation over the topology edge identity (rule R7: "
    "370,791 interior edges cancelled / 68,555 land borders kept one "
    "half-edge per country / 404,766 coast edges kept; vertices "
    "byte-untouched, rings stitched by the angular right-face rule and "
    "normalised to RFC 7946 — 17 enclave hole rings incl. Lesotho and "
    "the Vatican/San Marino pair), the claims table claims.json "
    "(farmandeh/geo-claims@1: 196 rows = 188 iso-tilde + 9 "
    "dispute-note markers with per-row evidence; sov/adm0 codes "
    "verbatim and the X1-coding sov!=adm0 comparison deliberately not "
    "a marker — 675-feature noise documented), and the discharge of "
    "the 71-edge gap work-list from the wave-2 topology validator with "
    "a per-row evidence ledger (68 ocean/estuary notches kept as "
    "coastline, the enclosed Caspian shoreline evidenced by 7 "
    "committed hydrography features, the 2 Uruguay-river channel quads "
    "kept as unowned channel slivers under the documented <=100 km2 "
    "rule; 0 REQUIRES-RULE, nothing fabricated over water). Acceptance: "
    "100 percent of border features carry the complete source record "
    "(audit LA-2026-001), a source or 'none' in every claims row, and "
    "GEO.017 shared borders 0 mismatches — all 68,555 province-level "
    "inter-country edges identical in the country dataset; the country "
    "topology re-run shows 0 overlaps with every residual gap-rule "
    "edge traced to a ledger row. New module groups in "
    "@farmandeh/geo: BORDERS (dissolveProvincesByCountry, "
    "collectIntercountryBorderEdges, validateSharedBorders, "
    "validateBorderDataset, POCKET_SLIVER_MAX_KM2) and CLAIMS "
    "(deriveClaimMarkers, DISPUTE_NOTE_VALUES, validateClaimsTable); "
    "build pipeline section 4c with the claims floor guard (an empty "
    "table can never pass vacuously). 27 new tests in 2 suites "
    "(TC-0424/TC-0425); verify six-stage green; geo coverage 95.5 "
    "lines / 84.6 branches (gate 80/70). Review P05-RV-5: PASS with "
    "four independent cross-checks — area conservation to 1.11e-13 "
    "percent relative (country sum == province sum == 134,466,170.088 "
    "km2), shared-edge reconciliation with the topology suite's locked "
    "439,346, coordinate provenance (0 of 525,389 vertices alien), and "
    "the Iran/Turkey 202-edge identity — plus two findings closed "
    "in-wave (the rejected sov!=adm0 marker candidate; the claims "
    "floor guard). P05 now stands at 17/94; overall 920 -> 921 of "
    "2,705.",
    "WBS-008027",
    "The scenario-start country geometry and the claim/status marker "
    "registry that SCN/TER consume are now in the repo, derived "
    "licence-clean from the pinned audited source with every gap "
    "accounted for; the next GEO data tasks are the per-province "
    "territory layer references (WBS-008026), the disputed-name alias "
    "table (WBS-008028) and the elevation/land-cover rasters "
    "(WBS-008024/008025), then the render tasks (WBS-008057/008058).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
)


def cell_str(v):
    if v is None:
        return ""
    if isinstance(v, (int, float)):
        return v
    return str(v).strip()


def main():
    wb = openpyxl.load_workbook(WB)
    wm = wb["02_WBS_MASTER"]
    rows = list(wm.iter_rows())
    hdr = [str(c.value or "").split("\n")[0] for c in rows[0]]
    idx_wbs = hdr.index("WBS ID")
    idx_status = hdr.index("Status")
    idx_done = hdr.index("Done")
    idx_evidence = hdr.index("Evidence (yours)")
    idx_review = hdr.index("Independent review")
    idx_problems = hdr.index("Problems (yours)")

    updated = 0
    for r in rows[1:]:
        wbs = str(r[idx_wbs].value or "")
        if wbs in EVIDENCE:
            already = str(r[idx_status].value or "") == "☑ COMPLETED & VERIFIED" and bool(str(r[idx_evidence].value or "").strip())
            if already:
                continue
            evidence, review, problems = EVIDENCE[wbs]
            r[idx_status].value = "☑ COMPLETED & VERIFIED"
            r[idx_done].value = "☑"
            r[idx_evidence].value = evidence
            if review:
                r[idx_review].value = f"☑ {review}"
            if problems:
                r[idx_problems].value = problems
            updated += 1

    tc = wb["10_TEST_CATALOG"]
    existing = {str(r[0].value or "") for r in tc.iter_rows()}
    new_rows = [row for row in TEST_ROWS if row[0] not in existing]
    for row in new_rows:
        tc.append(list(row))

    cl = wb["12_CHANGELOG"]
    cl_ids = {str(r[0].value or "") for r in cl.iter_rows()}
    if "CHG-032" not in cl_ids:
        cl.append(list(CHANGELOG))
    if updated or new_rows or "CHG-032" not in cl_ids:
        wb.save(WB)
    print(
        f"workbook: {updated} task flipped, +{len(new_rows)} TC rows, "
        f"CHG-032 {'appended' if 'CHG-032' not in cl_ids else 'already present'}"
    )

    # ---- digest sync (wbs_all.json + tasks_by_system/GEO.json) ----------
    for path in (WBS_ALL, GEO_DIGEST):
        with open(path, encoding="utf-8") as f:
            tasks = json.load(f)
        patched = 0
        for t in tasks:
            wbs = t.get("WBS")
            if wbs in EVIDENCE:
                evidence, review, _problems = EVIDENCE[wbs]
                t["Status"] = "☑ COMPLETED & VERIFIED"
                t["Done"] = "☑"
                t["Evidence"] = evidence
                t["Independent"] = f"☑ {review}"
                patched += 1
        with open(path, "w", encoding="utf-8") as f:
            json.dump(tasks, f, ensure_ascii=False, indent=1)
        assert patched == 1, f"{path}: expected 1 task patched, got {patched}"
        done = sum(1 for t in tasks if t["Status"] == "☑ COMPLETED & VERIFIED")
        print(f"digest {path.split('/')[-1]}: 1 patched; completed now {done}/{len(tasks)}")

    # ---- workbook_sheets.json digest regeneration (all sheets but WBS) --
    wb2 = openpyxl.load_workbook(WB, read_only=True)
    registers = {}
    for name in wb2.sheetnames:
        if name in ("02_WBS_MASTER",):
            continue
        registers[name] = [
            [cell_str(c) for c in row] for row in wb2[name].iter_rows(values_only=True)
        ]
    with open(SHEETS_DIGEST, "w", encoding="utf-8") as f:
        json.dump(registers, f, ensure_ascii=False, indent=1)
    print(f"workbook_sheets.json regenerated: {len(registers)} sheets")

    # ---- progress numbers ------------------------------------------------
    with open(WBS_ALL, encoding="utf-8") as f:
        tasks = json.load(f)
    done = sum(1 for t in tasks if t["Status"] == "☑ COMPLETED & VERIFIED")
    p05 = sum(1 for t in tasks if t.get("Phase") == "P05" and t["Status"] == "☑ COMPLETED & VERIFIED")
    geo = sum(1 for t in tasks if t.get("System") == "GEO" and t["Status"] == "☑ COMPLETED & VERIFIED")
    print(f"totals: {done}/{len(tasks)} ({done/len(tasks)*100:.1f}%) | P05: {p05}/94 | GEO: {geo}/77")


if __name__ == "__main__":
    main()
