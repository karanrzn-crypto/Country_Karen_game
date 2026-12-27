#!/usr/bin/env python3
"""One-off ledger update for P04 wave 7 (CHG-022) — WBS-004019, WBS-004020
and WBS-004021 -> COMPLETED & VERIFIED, with evidence, review verdicts
(P04-RV-7) and the changelog row. Consistent with the CHG-015..021
practice. This wave closes the SAV migration/corruption block of P04."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-004019": (
        "TC-0054 green in repo suite (5 tests, tests/save/corruption.test.ts): "
        "three damage classes at 100 seeded property cases each (300 total, "
        "fast-check over a packed 5-chunk deflate-6 world) with ZERO "
        "undetected corruptions — (1) TRUNCATION at any byte in [1, len-1] "
        "refused with a NAMED error 100/100; (2) BIT FLIPS (1-3 per case) "
        "refused 100/100 with named errors, and when every flip lands inside "
        "ONE chunk's payload span the error names that chunk's id (a "
        "header-area flip honestly reports the header error — attribution "
        "asserted only where the payload is the sole damage); (3) REORDERED "
        "chunk table refused 100/100 in BOTH variants — key-field swaps "
        "(offsets stay contiguous) via ERR_CHUNK_ORDER and whole-row swaps "
        "via ERR_CHUNK_OVERLAP; plus 5 structured cut points (mid-magic, "
        "mid-header, header-only, mid-table, mid-payload) refused 5/5, and "
        "the save museum's three stored golden damaged files each refused "
        "with their manifest-recorded error code (ERR_TRUNCATED / "
        "ERR_CHUNK_CHECKSUM-family / ERR_CHUNK_ORDER). Repair behaviour is "
        "P27's business — this suite proves detection only.",
        "P04-RV-7 PASS after one fix: the review tightened classes 1-2 to "
        "require NAMED refusals — a raw TypeError previously counted as "
        "'detected'; now UNNAMED throws fail the properties. Both reorder "
        "variants are asserted against their exact detector (the review "
        "confirmed whole-row swaps fire the offset rule before the order "
        "rule, so each variant pins the invariant that actually catches it).",
        "",
    ),
    "WBS-004020": (
        "TC-0055 green in repo suite (7 tests, tests/save/migrate.test.ts) "
        "+ src/save/migrate.ts: the chain runner executes the 4 migrators of "
        "a 5-version chain each EXACTLY ONCE and IN ORDER for 50 of 50 "
        "random start versions (verified by the run report, an instrumented "
        "call log AND byte-level payload evidence each step leaves); "
        "removing one migrator refuses 50/50 with ERR_MISSING_MIGRATOR "
        "naming the slot and its version pair — and the plan refuses "
        "BEFORE any step executes (zero partial runs); a hole below the "
        "start version never runs and never blocks; the version gate "
        "refuses back-migration (ERR_MIGRATION_DIRECTION — it officially "
        "does not exist), pre-chain versions (ERR_SAVE_TOO_OLD) and "
        "malformed versions (ERR_MIGRATION_FIELD); registration is "
        "fail-fast (ERR_DUPLICATE_MIGRATOR for a re-registered slot; "
        "ERR_MIGRATION_FIELD for malformed steps including null/primitive "
        "entries — a review fix); the same image through the same chain "
        "twice is byte-identical (purity, AUTO-050); hashMigrationImage is "
        "order-independent over the chunk list's input order, "
        "byte-sensitive, and excludes the stateHash itself (a hash never "
        "contains itself). The container reader wires the chain in "
        "(ReadSaveOptions.migrations): older files are verified at their "
        "own version, upgraded IN MEMORY to the supported version with the "
        "post-migration chunk-stamp re-check (ERR_CHUNK_STAMP on a "
        "migrator that bumps a schemaVersion without re-stamping), and "
        "reported via LoadedSave.migration — the file on disk is never "
        "rewritten; without a chain the previous ERR_SAVE_TOO_OLD policy "
        "is byte-for-byte unchanged.",
        "P04-RV-7 PASS after one fix: a null steps[] entry escaped as a "
        "raw TypeError — now a named ERR_MIGRATION_FIELD rejection, locked "
        "by two new assertions. The plan-then-run order was reviewed and "
        "kept deliberately: a missing slot refuses before ANY step "
        "executes, so no half-migrated image can ever exist.",
        "",
    ),
    "WBS-004021": (
        "TC-0056 green in repo suite (5 tests, tests/save/"
        "migration.golden.test.ts) over the save museum (scripts/"
        "save-museum.mjs — deterministic, seeded, self-verifying: it "
        "refuses to write unless every fixture migrates to the reference "
        "hash and every damaged golden is refused): three STORED fixture "
        "saves at historical format versions v1/v2/v3 of a simulated "
        "4-version chain migrate to v4 through the REAL container+chain "
        "machinery and reproduce the manifest's reference state hash in 3 "
        "of 3 cases; the INDEPENDENT cross-check rebuilds the v4 image "
        "directly from the world seed and reproduces the same reference "
        "(two implementations must agree — the manifest cannot merely "
        "self-agree with the chain); each fixture's FILE still carries its "
        "own version's state hash (the file is never rewritten) while the "
        "migrated header re-stamps the reference; all three fixtures "
        "converge to ONE hash (one logical world); MUTATION SANITY 1/1 — "
        "a deliberately broken final migrator (wrong constant trailer, "
        "payload still stamp-valid so the container's post-migration "
        "check passes) makes the migrated hash diverge from the reference "
        "— exactly the comparison the golden assertions make, so a broken "
        "migrator turns the test red.",
        "P04-RV-7 PASS: the mutation path is checked both ways — if the "
        "container's post-migration stamp check catches the broken "
        "migrator, the named refusal is accepted; otherwise the hash "
        "comparison must diverge. The direct-build cross-check takes the "
        "header fields from a fixture's parsed header so no constants are "
        "duplicated between generator and test (drift between the two "
        "implementations cannot silently agree).",
        "",
    ),
}

CHANGELOG = (
    "CHG-022",
    "2026-12-27",
    "v1.12",
    "Wave completion",
    "P04 wave 7 complete — the SAV migration/corruption block CLOSES at 3/3 "
    "(WBS-004019, WBS-004020, WBS-004021, all COMPLETED & VERIFIED): the "
    "migration chain runner (ordered pure one-step migrators; "
    "ERR_MISSING_MIGRATOR naming the slot, refusing before ANY step "
    "executes; version gate with ERR_SAVE_TOO_OLD / ERR_MIGRATION_DIRECTION "
    "— back-migration officially does not exist; fail-fast registration "
    "with ERR_DUPLICATE_MIGRATOR; the canonical FNV-1a-64 migration-image "
    "hash, order-independent and stateHash-excluding) wired into the "
    "container's in-memory upgrade path — older files verify at their own "
    "version, migrate in memory, re-check the chunk stamp, and are "
    "reported via LoadedSave.migration, while the file on disk is never "
    "rewritten; the three-class corruption suite (truncation / bit flips / "
    "reordered tables, 100 seeded property cases each = 300 total, ZERO "
    "undetected, all refusals NAMED errors, 5/5 structured cut points, "
    "chunk-id attribution where the payload is the sole damage, both "
    "reorder variants pinned to their exact detector); and the SAVE MUSEUM "
    "(golden fixtures at three historical versions of a simulated "
    "4-version chain migrating to the reference state hash 3/3, an "
    "independent direct-build cross-check, and a 1/1 mutation-sanity run "
    "proving a broken migrator turns the test red). 17 new tests in 3 "
    "suites (sim-core total 230 in 36 files), verify 6-stage green in 3 "
    "consecutive runs, sim-core coverage 90.4 lines / 81.2 branches (gate "
    "80/70). Review P04-RV-7 found and closed two real defects (unnamed-"
    "throw tolerance in the corruption properties; a null chain entry "
    "escaping as a raw TypeError). P04 now stands at 40/83; the SAV "
    "commands/atomic-write block (WBS-004023..004025) is next.",
    "WBS-004019, WBS-004020, WBS-004021",
    "P04/SAV: format upgrades now have their only legal path (the chain), "
    "proven end-to-end by golden museum fixtures through the real reader; "
    "the corruption net is property-locked across three damage classes "
    "with named refusals; P27's slot/repair policy and the P06+ domain "
    "saves build against a version-gated, museum-verified container. The "
    "2 remaining P02 tasks still need the reference machine.",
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
    assert updated == 3, f"expected 3 task rows updated, got {updated}"

    cl = wb["12_CHANGELOG"]
    cl.append(list(CHANGELOG))
    wb.save(WB)
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; CHG-022 appended")


if __name__ == "__main__":
    main()
