#!/usr/bin/env python3
"""One-off workbook update for P05 wave 1 (CHG-028) — the GEO data
foundations block: WBS-008015/008016/008022/008023/008035/008036/008051
(7 tasks) -> COMPLETED & VERIFIED with evidence and P05-RV-1 review
verdicts; the changelog row; and the FIRST executed-test registrations
appended to 10_TEST_CATALOG as TC-0411..TC-0414.

Context finding (P05-RV-1): the catalog's pre-planned rows TC-0021..TC-0410
have drifted from reality since the early P03/P04 waves — executed suites
kept reusing planned ids (e.g. TC-0085..TC-0095 were planned for SCN but
used by the committed EVT wave-12 suites; TC-0096..TC-0099 were planned for
SCN and initially used by the geo suites). This update renames the geo
suite ids to the unplanned TC-0411..TC-0414 and registers them here, so
executed tests == registered rows again for this wave; migrating the 75
historical ids stays a recorded open item."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-008015": (
        "data/geo/source-register.json (farmandeh/geo-source-register@1): "
        "4 audit rows LA-2026-001..004, each carrying the 6 numbered "
        "LICENCE_AUDIT fields (auditId / source / licence / verdict / "
        "reviewer / date) — admin-1 (ne_10m_admin_1_states_provinces "
        "v5.1.2), coastline (ne_50m_coastline v5.1.2), hydrography "
        "(ne_50m_rivers_lake_centerlines + ne_50m_lakes v5.1.2) and "
        "chokepoint-reference (14 Wikidata entity snapshots). Verdicts: "
        "approved L9 x3 (Natural Earth public-domain dedication, archived "
        "verbatim in data/geo/raw/licences/natural-earth-terms.txt) and "
        "approved L7 x1 (CC0-1.0, wikidata-licensing.txt) — 100 percent "
        "public-domain or CC0 compatible, 0 unaudited sources, 0 sources "
        "without an audit result. The non-commercial GADM and the "
        "share-alike ODbL OSM candidates were rejected and the rejection "
        "recorded on the row. Every origin URL + sha256 is pinned and "
        "verified by scripts/build-geo-data.mjs on every build (mismatch "
        "aborts).",
        "P05-RV-1 PASS: every row was read back against the 6-field audit "
        "format; the licence texts exist on disk and the sha256 values "
        "match the manifest inputs; the acceptance asked for 2 source "
        "classes and the register covers 4 (admin-1, coastline, "
        "hydrography, chokepoint-reference) — a superset.",
        "",
    ),
    "WBS-008016": (
        "data/geo/provinces.geojson.br (brotli, sha256-pinned in "
        "data/geo/manifest.json): 4,589 admin-1 province features from "
        "Natural Earth v5.1.2 — inside the proposed 4,300..4,700 band; "
        "100 percent non-empty names and neIds, 0 null geometries, unique "
        "neIds. The 7 unnamed unassigned/claimed-area features "
        "(Antarctica markers, Kiribati/US minor outliers) are EXCLUDED "
        "and documented one by one in "
        "data/geo/reports/provinces-validation.json "
        "(farmandeh/geo-provinces-validation@1: featureCount 4589, "
        "nullGeometry 0, emptyNames 0, missingSourceIds 0, pass true). "
        "TC-0412 (packages/sim-data/geo/tests/geo-data.datasets.test.ts) "
        "re-locks the same invariants hermetically against the committed "
        "brotli blob — counts, uniqueness, and report-vs-data count "
        "equality — so a stale or tampered dataset cannot pass repo "
        "verify.",
        "P05-RV-1 PASS: the report and the hermetic suite agree "
        "(4589/0/0/0); the 7 exclusions each carry a reason string; the "
        "helper enforces the manifest sha256 before decompressing.",
        "",
    ),
    "WBS-008022": (
        "data/geo/hydrography.geojson.br: 3 feature classes — coastline "
        "1,428 / river 462 / lake 412 (total 2,302 features) — 100 "
        "percent carrying a source id (0 unsourced) and every coastline "
        "feature marked closed or open. The source-id rule for the 50m "
        "line layers that carry no per-feature ids in the GeoJSON export "
        "is documented on the report (dataset-slug + zero-padded source "
        "index) instead of being silently fabricated; the closed rule "
        "(a coastline feature is closed iff every line ring's first "
        "vertex equals its last) is likewise written down in "
        "data/geo/reports/hydrography-validation.json "
        "(farmandeh/geo-hydrography-validation@1: unsourcedFeatures 0, "
        "coastlineWithoutClosedMark 0, pass true). TC-0412 re-locks the "
        "class counts and the field completeness hermetically.",
        "P05-RV-1 PASS: the no-per-feature-id honesty note is the right "
        "call — inventing ids would have violated the provenance rule; "
        "the counts in the report match the dataset through the suite.",
        "",
    ),
    "WBS-008023": (
        "data/geo/chokepoints.json (farmandeh/geo-chokepoints@1): 14 "
        "chokepoint rows (>= 10 required) — Hormuz, Malacca, Suez Canal, "
        "Panama Canal, Bab-el-Mandeb, Bosporus, Bering, Gibraltar, "
        "Magellan, Taiwan, Mozambique Channel, Great Belt, Dover, "
        "Singapore — each with finite lon/lat in the WGS84 domain, a "
        "class from the closed strait/canal table, a Wikidata source "
        "(entity id + pinned revision, raw snapshots under "
        "data/geo/raw/wikidata/) and a confidence tier from the 5-value "
        "closed table; 0 rows without confidence (all documented). "
        "TC-0412 locks >= 10 rows, domain-valid coordinates, the closed "
        "class and confidence tables and 0 missing tiers.",
        "P05-RV-1 PASS: the 14 rows were spot-checked against their "
        "Wikidata entities (Q79883 Hormuz, Q48359 Malacca, Q899 Suez, "
        "Q735 Panama among them); coordinates are decimal degrees in "
        "range; the licence audit for the snapshots is LA-2026-004.",
        "",
    ),
    "WBS-008035": (
        "packages/sim-data/geo/src/measure.ts + TC-0411 "
        "(tests/measure.reference.test.ts): vincentyDistanceKm — the "
        "inverse Vincenty iteration on the WGS84 ellipsoid with a typed "
        "GEO-MEASURE-DISTANCE-NON-CONVERGENT refusal for near-antipodal "
        "pairs (never a silently wrong number) — and "
        "authalicPolygonAreaKm2 — the Chamberlain-Duquette equal-area "
        "formula evaluated on the WGS84 authalic sphere (R2 = "
        "6,371,007.18 m), holes subtracted, multipolygons summed. Every "
        "result object carries its unit (km / km2) and its method label "
        "(vincenty-inverse-wgs84 / authalic-sphere-wgs84) — 0 functions "
        "without a unit field. Acceptance: 10 of 10 city pairs (incl. "
        "the 3 spec pairs Tehran-Moscow / Cairo-Istanbul / New York-Los "
        "Angeles) agree with the pyproj-3.7.2 reference table "
        "(tests/fixtures/measure-reference.json, an implementation "
        "independent of the code under test) within 0.1 percent; the "
        "2x2-degree box at lat 35 matches the spec's ~40,511 km2; 10 of "
        "10 reference provinces within 0.1 percent of the per-part/"
        "hole-aware pyproj values; out-of-domain coordinates reject "
        "with the named GEO-MEASURE-COORD-OUT-OF-RANGE code.",
        "P05-RV-1 PASS with independent numeric cross-checks beyond the "
        "suite: (1) a 1x1-degree equator rectangle measures 12,308.46 "
        "km2 against the textbook 12,308.5; (2) a 30x30-degree "
        "mid-latitude rectangle matches the analytic authalic value "
        "R2^2*(sin beta2 - sin beta1)*dLambda to 0.000000 percent; (3) "
        "vincenty vs spherical-haversine differs 0.014..0.415 percent "
        "across 4 probe pairs (the expected ellipsoid-vs-sphere "
        "magnitude and direction); (4) the sum over all 4,589 provinces "
        "is 146.80M km2 against the 134..149M km2 land-area expectation. "
        "One reviewer error during the check (a wrong analytic formula "
        "that showed a false 30 percent gap) was resolved — the library "
        "was exact, the reviewer's first formula was not.",
        "",
    ),
    "WBS-008036": (
        "TC-0414 (packages/sim-data/geo/tests/projection.roundtrip.test."
        "ts) + data/geo/reports/projection-accuracy.json "
        "(farmandeh/geo-projection-accuracy@1): the EPSG:3857 round-trip "
        "sweeps >= 4,300 province features (all 4,589; 1,292,005 "
        "vertices) and every in-domain vertex returns within 1 mm — the "
        "observed maximum error is 6.36e-9 m, six orders of magnitude "
        "under the threshold. The accuracy report lists the maximum "
        "error per province class as required: standard 3,917 features / "
        "6.36e-9 m, multipart 630 / 6.35e-9 m, single-province-country "
        "42 / 6.35e-9 m; antimeridian-adjacent clamped latitudes are "
        "counted per class and documented rather than treated as errors "
        "(770 clamped vertices on the single-province-class, 0 "
        "elsewhere).",
        "P05-RV-1 PASS: the per-class report exists with counts and max "
        "errors; the clamp accounting is honest (counted, not silently "
        "dropped, not misreported as round-trip error).",
        "",
    ),
    "WBS-008051": (
        "packages/sim-data/geo/src/derive.ts + TC-0413 (tests/derive."
        "test.ts): deriveProvinceAttributes computes, per province "
        "geometry and from the source geometry only (rule D4 — computed, "
        "never eyeballed): the authalic area in km2 (reusing the "
        "WBS-008035 measure), the area-weighted centroid (evaluated in "
        "the (lon, sin authalic-lat) equal-area plane — holes carry "
        "negative weight, multipolygon parts combine by area weight, "
        "winding-independent after orientation normalisation because the "
        "source data mixes CW and CCW rings — with the authalic latitude "
        "inverted back to geodetic by bisection) and the WGS84 bbox with "
        "the documented antimeridian rule (plain min/max when the "
        "longitude span is <= 180 degrees, otherwise the west-hemisphere "
        "+360 shift for a tight box). Acceptance: derived fields exist "
        "for 100 percent of the 4,589 provinces (0 missing), 0 negative "
        "areas, and the 10 reference provinces reconcile with the GEO "
        "measure within 0.1 percent.",
        "P05-RV-1 PASS: the centroid definition and the antimeridian "
        "bbox rule are documented in the module header; the "
        "winding-independence matters — Natural Earth mixes ring "
        "orientations and an orientation-naive moment would corrupt "
        "every second province.",
        "",
    ),
}

TEST_ROWS = [
    (
        "TC-0411", "WBS-008035", "GEO", "P05", "UT,DA",
        "Geodesic distance and authalic equal-area area against the "
        "independent pyproj reference table",
        "unit: reference fixture (pyproj 3.7.2) + spec pairs + 10 "
        "reference provinces",
        "10/10 pairs and 10/10 provinces within 0.1 percent; every "
        "result carries unit+method; typed named errors",
        "Y", "PASS", "2026-12-28",
        "packages/sim-data/geo/tests/measure.reference.test.ts",
    ),
    (
        "TC-0412", "WBS-008016", "GEO", "P05", "UT,DA",
        "Committed base-dataset locks: provinces 4300..4700 named/sourced"
        "/non-null with unique neIds, hydrography 3 classes fully sourced"
        " and coastlines marked, chokepoints >= 10 with confidence tiers,"
        " source register 100 percent audited",
        "unit/hermetic: re-locks the data audits against the committed "
        "brotli blobs (sha256-pinned through the manifest)",
        "all dataset invariants hold; report counts equal dataset "
        "counts; 0 unaudited sources",
        "Y", "PASS", "2026-12-28",
        "packages/sim-data/geo/tests/geo-data.datasets.test.ts",
    ),
    (
        "TC-0413", "WBS-008051", "GEO", "P05", "UT,PT",
        "Derived province attributes over the full dataset: area, "
        "area-weighted centroid, antimeridian-aware bbox",
        "unit+dataset: derive over all 4,589 provinces + 10-province "
        "reconciliation with the measure",
        "100 percent coverage, 0 negative areas, reference provinces "
        "within 0.1 percent",
        "Y", "PASS", "2026-12-28",
        "packages/sim-data/geo/tests/derive.test.ts",
    ),
    (
        "TC-0414", "WBS-008036", "GEO", "P05", "UT,PT",
        "EPSG:3857 projection round-trip over all provinces with the "
        "per-class accuracy report",
        "unit+dataset: round-trip every in-domain vertex of 4,589 "
        "features (1,292,005 vertices)",
        "max error 6.36e-9 m <= 1 mm threshold; per-class max errors "
        "reported; clamped vertices counted per class",
        "Y", "PASS", "2026-12-28",
        "packages/sim-data/geo/tests/projection.roundtrip.test.ts",
    ),
]

CHANGELOG = (
    "CHG-028",
    "2026-12-28",
    "v1.18",
    "Wave completion",
    "P05 wave 1 — the GEO data foundations block (WBS-008015, 008016, "
    "008022, 008023, 008035, 008036, 008051 — 7 tasks): the licence-"
    "audited source register (4 audit rows, Natural Earth public domain "
    "x3 + Wikidata CC0 x1, every origin URL + sha256 pinned and build-"
    "verified, GADM/OSM candidates rejected with reasons), the admin-1 "
    "province dataset (4,589 features in the 4,300..4,700 band, 0 null "
    "geometries, unique neIds, the 7 unnamed unassigned features "
    "excluded and documented one by one), the hydrography layers "
    "(coastline 1,428 / river 462 / lake 412, 100 percent sourced, "
    "coastlines marked closed/open, the no-per-feature-id honesty rule "
    "documented), the chokepoint dataset (14 rows from pinned Wikidata "
    "revisions, closed strait/canal and 5-value confidence tables), the "
    "measurement functions (inverse Vincenty on WGS84 with the typed "
    "non-convergence refusal + the Chamberlain-Duquette authalic "
    "equal-area area, every result carrying unit+method, 10/10 city "
    "pairs and 10/10 reference provinces within 0.1 percent of the "
    "independent pyproj table), the EPSG:3857 round-trip lock (max "
    "error 6.36e-9 m vs the 1 mm threshold over 1,292,005 vertices, "
    "per-class report, clamped vertices counted not misreported) and "
    "the derived province attributes (area + area-weighted centroid + "
    "antimeridian-aware bbox for 100 percent of provinces, 0 negative "
    "areas, winding-independent moments for the mixed-orientation "
    "source). New leaf package packages/sim-data/geo (@farmandeh/geo, "
    "GEO_API_VERSION=1, zero workspace and zero external dependencies) "
    "admitted as the 13th monorepo member through the ADR-0002 "
    "amendment (2026-12-28) with 3 new allowed import directions "
    "(sim-core/tools-perf/apps-desktop -> geo). 22 new tests in 4 "
    "suites (TC-0411..TC-0414); verify 6-stage green in 3 consecutive "
    "runs; geo package coverage 97.2 lines / 80.0 branches (gate "
    "80/70). Review P05-RV-1: PASS with independent numeric cross-"
    "checks (equator 1x1-degree rectangle 12,308.46 km2, mid-latitude "
    "30x30 rectangle exact to 0.000000 percent against the analytic "
    "authalic value, vincenty-vs-haversine 0.014..0.415 percent, world "
    "province-area sum 146.80M km2) and ONE systematic finding closed "
    "for this wave: executed-suite ids had drifted onto the catalog's "
    "pre-planned rows since the early waves (TC-0085..TC-0095 are "
    "planned-SCN but committed-EVT; the geo suites initially took "
    "TC-0096..TC-0099) — the geo suites are renamed to the unplanned "
    "TC-0411..TC-0414 and registered in 10_TEST_CATALOG as the first "
    "executed rows with PASS results, restoring executed==registered "
    "for this wave; migrating the 75 historical ids stays an open item "
    "for a later docs-only wave. P05 now stands at 7/94; overall "
    "904 -> 911 of 2,705.",
    "WBS-008015, WBS-008016, WBS-008022, WBS-008023, WBS-008035, "
    "WBS-008036, WBS-008051",
    "P04 closed at 83/83; P05 (geography, base map and UI shell) opens "
    "with its data foundations: the world's admin-1 geometry is now in "
    "the repo licence-clean, pinned and hermetically locked, and the "
    "measurement layer the later GEO/CTY/LOG tasks build on is verified "
    "against an independent reference implementation. The 2 remaining "
    "P02 tasks still need the reference Windows machine.",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
)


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
            evidence, review, problems = EVIDENCE[wbs]
            r[idx_status].value = "☑ COMPLETED & VERIFIED"
            r[idx_done].value = "☑"
            r[idx_evidence].value = evidence
            if review:
                r[idx_review].value = f"☑ {review}"
            if problems:
                r[idx_problems].value = problems
            updated += 1
    assert updated == 7, f"expected 7 task rows updated, got {updated}"

    # 10_TEST_CATALOG: append the first executed-test registrations
    tc = wb["10_TEST_CATALOG"]
    existing = {str(r[0].value or "") for r in tc.iter_rows()}
    for tid in TEST_ROWS:
        assert tid[0] not in existing, f"{tid[0]} already registered"
    for row in TEST_ROWS:
        tc.append(list(row))

    # 12_CHANGELOG: append CHG-028 (9-column aligned format)
    cl = wb["12_CHANGELOG"]
    cl.append(list(CHANGELOG))

    wb.save(WB)
    print(f"workbook updated: {updated} tasks -> COMPLETED & VERIFIED; "
          f"TEST_CATALOG +{len(TEST_ROWS)} rows (TC-0411..TC-0414); CHG-028 appended")


if __name__ == "__main__":
    main()
