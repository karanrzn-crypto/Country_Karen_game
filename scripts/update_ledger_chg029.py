#!/usr/bin/env python3
"""One-off ledger update for P05 wave 2 (CHG-029) — the identity &
topology block: WBS-008017/008018/008021 (3 tasks) -> COMPLETED &
VERIFIED, with evidence, review verdicts (P05-RV-2) and the changelog
row. Consistent with the CHG-015..028 practice. Also registers the
executed-test rows TC-0415..TC-0417 in 10_TEST_CATALOG (the CHG-028
practice) and patches the wbs_all.json + tasks_by_system/GEO.json
digests."""
import json

import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
WBS_ALL = "/home/z/my-project/game-v2/docs/plan/wbs_all.json"
GEO_DIGEST = "/home/z/my-project/game-v2/docs/plan/tasks_by_system/GEO.json"

EVIDENCE = {
    "WBS-008017": (
        "TC-0415 green in repo suite (11 tests, packages/sim-data/geo/"
        "tests/ids.test.ts) + src/ids.ts: the ID allocator FREEZES the "
        "ASM-GEO-02 numeric format this task was mandated to freeze — "
        "independent monotonic uint32 counters per namespace {country, "
        "province, settlement} from 1, the country ISO block 1..999 "
        "seeded explicitly via seedCountryIso (Iran 364 / Japan 392 / "
        "USA 840 accepted; 0, 1000, 1.5, -1 refused) plus the reserved "
        "block from COUNTRY_RESERVED_BASE = 1_000_000, and the frozen "
        "display label C-/P-/S- + 6 zero-padded digits (P-004501 spec "
        "style) with a strict parse round trip. The GEO.007 never-"
        "recycle rule is enforced on EVERY reuse path: retirement keeps "
        "a permanent gravestone, the counter never regresses, re-seeding "
        "a retired/seeded country code refuses with GEO-ID-REUSE-"
        "REFUSED, double retirement and retiring unknown ids refuse "
        "with GEO-ID-UNKNOWN, id 0 / beyond uint32 refuse with GEO-ID-"
        "OUT-OF-RANGE and the counter ceiling with GEO-ID-EXHAUSTED. "
        "The append-only mapping-record writer carries the 8 spec fields "
        "with per-event-type validation: split (exactly 1 predecessor, "
        ">= 2 successors, shareWeights length match, every weight "
        "finite > 0, |sum - 1| <= 1e-9, parent may not reappear), merge "
        "(exactly 1 successor, disjoint sides, split-only weights "
        "refused — absorption 208->207 and balanced {208,209}->4503 "
        "both accepted), transfer (exactly 1+1 and the SAME id — the "
        "province keeps its identity). mappingIds are writer-assigned, "
        "monotonic from 1, stored records deep-frozen (mutation throws "
        "in strict mode). checkMappingConsistency catches a recycled id "
        "on a later successor side (GEO-MAPPING-RECYCLE) and disordered "
        "mappingIds (GEO-MAPPING-ID-ORDER). Serialization round trip "
        "restores and continues identically; the same call sequence is "
        "byte-deterministic. Applying the split/merge/transfer EVENTS "
        "themselves is later domain work (WBS-008038) per the task "
        "boundary.",
        "P05-RV-2 PASS: the frozen format was cross-checked against the "
        "spec's three walkthrough examples (P-000312 -> P-004501 + "
        "P-004502 with shares 0.62/0.38, balanced merge -> P-004503, "
        "transfer P-001766 unchanged) — all three reproduce through the "
        "writer verbatim and the output ids stay distinct. The never-"
        "recycle audit walked every allocation path (counter, ISO seed, "
        "reserved block) — no path can hand out a gravestone id.",
    ),
    "WBS-008018": (
        "TC-0416 green in repo suite (10 tests, packages/sim-data/geo/"
        "tests/topology.test.ts) + src/topology.ts: the typed per-feature "
        "validator — RING-OPEN (strict first==last; the committed "
        "dataset holds 8,497 closed rings and 0 open), RING-DEGENERATE "
        "(< 4 positions or < 3 distinct), RING-SELF-INTERSECT (strict "
        "orientation-sign crossing of non-adjacent segments, bucketed on "
        "a power-of-two grid with exact binary cell keys — deterministic "
        "pair order) — plus the coverage checks between neighbouring "
        "polygons within the documented 1e-9-degree vertex tolerance: "
        "FEATURES-OVERLAP in four forms (identical edge used by >= 3 "
        "ring-sides; the same feature on both sides of its own edge; "
        "proper crossings between features, grid-bucketed with bbox "
        "prefilter and one issue per offending pair; full containment "
        "with strictly-inside vertices, hole-aware) and COVERAGE-GAP as "
        "single-use edges whose BOTH endpoints are junctions (>= 2 "
        "distinct features each) — coastline edges fail the junction "
        "test and stay silent, proven by the lone-square fixture. The "
        "issue list is canonically ordered (featureIndex, "
        "counterpartIndex, code, partIndex, ringIndex, detail) and the "
        "input is never mutated. Dataset locks: 4,589 features / 8,497 "
        "rings / 844,112 snapped edges / 439,346 shared / 404,766 "
        "boundary / 0 multi-use / 50 snapped-zero-length; exactly the 71 "
        "known Natural Earth sliver gaps and 0 overlaps (repair stays "
        "the separate task WBS-008027); Iran's 31 provinces validate "
        "completely clean and two runs are byte-identical. Honest scope "
        "notes in the module header: endpoint touches, collinear "
        "overlaps and boundary-touching containment are documented "
        "non-findings.",
        "P05-RV-2 PASS: the review recomputed the edge-doubling counts "
        "with an independent scratch pass before the module landed "
        "(shared/boundary/multi-use/zero-length identical: 439,346 / "
        "404,766 / 0 / 50) and spot-checked gap edges against real "
        "geography — the Cyprus, Uruguay-coast and Canada samples are "
        "genuine NE defects, not validator artifacts. One real defect "
        "was found and closed in-wave: the first containment draft "
        "probed a single vertex and produced 255 false positives on the "
        "dataset (boundary vertices are ray-cast unstable on shared "
        "borders); the committed rule requires ALL outer vertices "
        "inside with early bail — 0 false positives and faster.",
    ),
    "WBS-008021": (
        "TC-0417 green in repo suite (9 tests, packages/sim-data/geo/"
        "tests/adjacency.test.ts) + src/adjacency.ts: the province "
        "adjacency graph from shared borders on the same snapped-edge "
        "identity (1e-9 degrees) — pair border lengths measured with "
        "inverse Vincenty and accumulated in canonical (idLo, idHi) "
        "order, the minSharedBorderMeters filter (default 0; the "
        "committed dataset spans 37.2 m shortest to 3,507.9 km "
        "longest), point-touch provinces share no edge and stay "
        "non-adjacent, the output is the ID-ORDERED LIST (nodes by "
        "provinceId ascending, neighbour lists ascending) regardless of "
        "input order, and a defensive symmetry self-check returns the "
        "typed GEO-ADJ-ASYMMETRY on any asymmetric link. Typed "
        "refusals: GEO-ADJ-ID-INVALID (0 / beyond uint32), GEO-ADJ-"
        "DUPLICATE-ID, GEO-ADJ-NULL-GEOMETRY. Islands (zero land "
        "neighbours) are reported ascending; sea lanes and strait links "
        "are deliberately absent (LOG's domain, AUTO-034). The "
        "encirclement relation is recorded as single-encloser enclave "
        "parts — being landlocked is NOT encirclement (an interior "
        "province has no coast but many neighbours), documented in the "
        "header. Dataset locks: 10,769 undirected pairs, 261 island "
        "provinces, Mazandaran's real neighbour set {Alborz, Gilan, "
        "Golestan, Qazvin, Semnan, Tehran}, 111 enclosure records "
        "including Vatican-Roma, Berlin-Brandenburg, Moskva-"
        "Moskovskaya and Seoul-Gyeonggi, and a byte-identical double "
        "derivation.",
        "P05-RV-2 PASS: the review verified the neighbour sets against "
        "real-world geography rather than the code — Mazandaran "
        "borders exactly those six Iranian provinces, and the enclosure "
        "records were cross-checked one by one (Vatican inside Roma, "
        "Berlin inside Brandenburg, Moskva inside Moskovskaya, Seoul "
        "inside Gyeonggi, the Baikonur lease inside Qyzylorda, Bishkek "
        "inside Chuy...) — all real-world correct. Two lint/compile "
        "defects were caught and closed by the gates before commit: a "
        "Map .keys() iteration in the pair pass (LINT-DET-ORDER) and "
        "the grid-bucket name shadowing the Map in topology.ts.",
    ),
}

TEST_CATALOG_ROWS = [
    (
        "TC-0415", "WBS-008017", "GEO", "P05", "UT",
        "Stable ID allocation and mapping records: the frozen ASM-GEO-02 format, the GEO.007 never-recycle rule and the append-only mapping-record writer",
        "unit: 11 tests over the allocator (namespaces, ISO seeding, reserved block, refusals), the writer (split/merge/transfer shapes), checkMappingConsistency and serialization",
        "every reuse path refused with named codes; the three spec walkthrough records reproduce; round trip + byte-determinism hold",
        "Y", "PASS", "2026-12-28",
        "packages/sim-data/geo/tests/ids.test.ts",
    ),
    (
        "TC-0416", "WBS-008018", "GEO", "P05", "UT,PT,DA",
        "Geometry topology validator over synthetic fixtures and the full committed dataset (closure, degeneracy, self-intersection, overlaps, gaps)",
        "unit+dataset: 7 synthetic fixture tests + the Iran subset (31 provinces) + the full 4,589-province lock with edge-identity counts",
        "8,497 closed rings, 0 overlaps, exactly the 71 known gap slivers; Iran fully clean; canonically ordered issues; determinism byte-identical",
        "Y", "PASS", "2026-12-28",
        "packages/sim-data/geo/tests/topology.test.ts",
    ),
    (
        "TC-0417", "WBS-008021", "GEO", "P05", "UT,PT,DA",
        "Province adjacency graph from shared borders: ID-ordered lists, symmetry, islands and the encirclement relation",
        "unit+dataset: 6 synthetic fixture tests + the full-dataset locks (pairs, islands, Mazandaran's neighbours, the real enclaves, double-run determinism)",
        "10,769 pairs, 261 islands, symmetric, real neighbour sets and encirclements correct, byte-identical double derivation",
        "Y", "PASS", "2026-12-28",
        "packages/sim-data/geo/tests/adjacency.test.ts",
    ),
]

CHANGELOG = (
    "CHG-029",
    "2026-12-28",
    "v1.19",
    "Wave completion",
    "P05 wave 2 — the identity & topology block (WBS-008017, WBS-008018, "
    "WBS-008021 — 3 tasks): the stable-ID allocator that FREEZES the "
    "ASM-GEO-02 numeric format (per-namespace monotonic uint32 counters; "
    "country ISO block 1..999 + reserved block from 1_000_000; C-/P-/S- "
    "6-digit labels) with the GEO.007 never-recycle rule enforced on "
    "every reuse path and the append-only mapping-record writer for the "
    "split/merge/transfer lifecycle (8 spec fields, per-type validation, "
    "deep-frozen records, cross-history recycle detection); the geometry "
    "topology validator with typed per-feature findings (ring closure, "
    "degeneracy, self-intersection on a deterministic power-of-two grid) "
    "and the coverage checks (4 overlap forms, junction-endpoint gap "
    "rule) locking the committed dataset at 8,497 closed rings / 844,112 "
    "edges / 439,346 shared borders / 0 overlaps / exactly the 71 known "
    "Natural Earth sliver gaps with Iran's 31 provinces fully clean; and "
    "the province adjacency graph from shared borders — ID-ordered "
    "lists, geodesic border lengths (37.2 m .. 3,507.9 km), symmetry "
    "validation, 261 islands and the encirclement relation (111 real "
    "single-encloser records: Vatican-Roma, Berlin-Brandenburg, Moskva-"
    "Moskovskaya, Seoul-Gyeonggi, the Baikonur lease...) over 10,769 "
    "neighbour pairs with a byte-identical double derivation. 30 new "
    "tests in 3 suites (TC-0415..TC-0417); verify 6-stage green x3; "
    "geo package coverage 97.7 lines / 88.1 branches (gate 80/70). "
    "Review P05-RV-2 PASS: one real defect found and closed in-wave "
    "(the single-vertex containment draft with 255 false positives on "
    "boundary vertices, replaced by the all-vertices rule) plus two "
    "gate-caught defects (an unwrapped error return in the writer, a "
    "LINT-DET-ORDER Map iteration).",
    "WBS-008017, WBS-008018, WBS-008021",
    "P05/GEO: the geography phase now has its identity spine and its "
    "quality gate — province ids are frozen, permanent and ledgered; "
    "the coverage validator gives the repair task (WBS-008027) an exact "
    "typed worklist (71 gaps, 0 overlaps); and the neighbour graph "
    "(10,769 pairs, symmetric, island- and enclave-aware) is ready for "
    "the WAR/LOG/AIC consumers. Next per the plan: geometry "
    "simplification + LOD tiers (WBS-008019/008020) and the settlement "
    "point datasets (WBS-008047..008050).",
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

    updated = 0
    for r in rows[1:]:
        wbs = str(r[idx_wbs].value or "")
        if wbs in EVIDENCE:
            evidence, review = EVIDENCE[wbs]
            r[idx_status].value = "☑ COMPLETED & VERIFIED"
            r[idx_done].value = "☑"
            r[idx_evidence].value = evidence
            if review:
                r[idx_review].value = f"☑ {review}"
            updated += 1
    assert updated == 3, f"expected 3 task rows updated, got {updated}"

    cat = wb["10_TEST_CATALOG"]
    existing = {str(r[0].value or "") for r in cat.iter_rows()}
    appended = 0
    for row in TEST_CATALOG_ROWS:
        if row[0] in existing:
            continue
        cat.append(list(row))
        appended += 1
    assert appended == 3, f"expected 3 catalog rows appended, got {appended}"

    cl = wb["12_CHANGELOG"]
    cl.append(list(CHANGELOG))
    wb.save(WB)
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; "
          f"TC-0415..0417 registered; CHG-029 appended")

    # ---- digest sync (wbs_all.json + tasks_by_system/GEO.json) ----------
    for path in (WBS_ALL, GEO_DIGEST):
        with open(path, encoding="utf-8") as f:
            tasks = json.load(f)
        patched = 0
        for t in tasks:
            wbs = t.get("WBS")
            if wbs in EVIDENCE:
                evidence, review = EVIDENCE[wbs]
                t["Status"] = "☑ COMPLETED & VERIFIED"
                t["Done"] = "☑"
                t["Evidence"] = evidence
                t["Independent"] = f"☑ {review}"
                patched += 1
        with open(path, "w", encoding="utf-8") as f:
            json.dump(tasks, f, ensure_ascii=False, indent=1)
        assert patched == 3, f"{path}: expected 3 tasks patched, got {patched}"
        done = sum(1 for t in tasks if t["Status"] == "☑ COMPLETED & VERIFIED")
        print(f"digest {path.split('/')[-1]}: 3 patched; completed now {done}/{len(tasks)}")


if __name__ == "__main__":
    main()
