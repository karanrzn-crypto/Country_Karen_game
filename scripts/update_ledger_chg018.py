#!/usr/bin/env python3
"""One-off ledger update for P04 wave 3 (CHG-018) — WBS-002030..002034,
WBS-002039, WBS-002042 -> COMPLETED & VERIFIED, with evidence, review
verdicts (P04-RV-3) and the changelog row. Consistent with the CHG-015/016
practice (status + tick + evidence + review for risk-H)."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-002030": (
        "TC-0040 green in repo suite: snapshot carries an INTEGER version field "
        "(VIEW_SCHEMA_VERSION=1, int32); 50/50 mutation attempts on returned objects throw "
        "(deep freeze, strict mode); delta has EXACTLY 4 op kinds (init/upsert/patch/remove, "
        "ASM-KRN-07); applyDelta(prev, delta) rebuilds curr (round-trip at 30-row and "
        "200k-row scale); delta payload for 200 000 entities with 1% changed measured "
        "92 965 bytes <= 1 MB; canonical JSON byte-identical across two same-content builds.",
        "P04-RV-3 PASS: rows always ascending stable-id; build/apply walk sorted arrays with "
        "point-lookup maps (no unordered-container iteration, verified by the new "
        "LINT-DET-ORDER rules); patch diff is Object.is/NaN-safe; emptied-table semantics "
        "after remove documented (the table shell persists - row content round-trips, key "
        "presence of emptied tables is not part of the 4-op contract).",
        "",
    ),
    "WBS-002031": (
        "TC-0039 green in repo suite: 50/50 cycle fixtures rejected with E-REG-CYCLE (the "
        "ONLY cycle code) and the registry unchanged after each rejection; topological order "
        "identical across 200 random registration orders (stable tie-break by system name); "
        "0/100 undeclared-access fixtures accepted (E-REG-UNDECLARED, single-writer "
        "ownership); registration without readSet/writeSet rejected; unknown store/field "
        "keys E-CORRUPT; cadence assignment via systemsDueOn in topological order.",
        "P04-RV-3 PASS: Kahn with a name-sorted ready list makes the order a pure function "
        "of the declared edge set; the incremental cycle DFS is sound because every "
        "pre-existing registration is acyclic (any new cycle must pass through the "
        "candidate; BOTH prospective edge directions are augmented into the walk); "
        "single-writer is enforced at FIELD level (two owner-code systems may write "
        "different fields of one store; the same field twice is E-REG-WRITER); every walk "
        "runs over sorted arrays, Maps are point-lookup only.",
        "WBS text says 'stable tie-break by system name'; KRN#scheduler says tie-break by "
        "system code - implemented as name-ascending (the name IS the unique code-bearing "
        "identifier); documented in the module header.",
    ),
    "WBS-002032": (
        "TC-0038 green in repo suite: the ring buffer holds at most its cap (10 000 in the "
        "acceptance configuration) and drops the OLDEST in 100% of overflow pushes (10 500 "
        "pushes keep the last 10 000, first survivor = push #500); explanation records "
        "contain AT MOST 5 top factors (6 factors rejected E-CORRUPT) and a frozen 5-key "
        "shape; the log-record schema is the exact frozen 8-key list with 0 wall-clock "
        "fields (game-day integer stamp only); one ring per domain with per-day per-domain "
        "seq and the deterministic first-N-kept per-day per-category sampling cap; "
        "fixed-key-order serialisation byte-identical.",
        "",
        "Acceptance says 'ring buffer holds at most 10000 records (proposed)' while "
        "ASM-KRN-06/tunables default the buffer cap to 20 000 - the cap comes from the "
        "tunables (policy, not code) and the acceptance test runs with diagnosticsBufferCap "
        "= 10 000; both configurations verified.",
    ),
    "WBS-002033": (
        "TC-0037 green in repo suite: EXACTLY 4 error classes with EXACTLY 1 handling path "
        "each (frozen tables + module-load duplicate guards); 100/100 injected internal "
        "faults leave the last published hash unchanged (commit never runs, the envelope "
        "halts); plain exceptions inside a step wrap as E-FAULT; E-REJECT / E-INVARIANT / "
        "E-CORRUPT propagate to their own single path still without commit; publish and "
        "further steps refused while halted until resetWithHash (AUTO-056 reload hook).",
        "",
        "",
    ),
    "WBS-002034": (
        "lint-rule unit green in repo suite: all 5 forbidden constructs fire on their "
        "fixtures (Date.now, Math.random, performance.now, unordered Map/Set iteration, "
        "unordered floating reduction); 20/20 approved fixtures with 0 false positives; "
        "sim-core M02 baseline 20 files 0 errors. The two new farmandeh rules "
        "(no-unordered-collection-iteration, no-unordered-float-reduction) caught 9 REAL "
        "unordered-iteration sites in the codebase (1 in wave-2 conservation.ts + test "
        "code) - all rewritten to sorted-list walks + point lookups.",
        "",
        "Rules use scope-insensitive name tracking (no type info; parameters typed as Map "
        "are not tracked) - documented limitation; the 20 approved fixtures pin the "
        "approved patterns and the product lint run guards every file.",
    ),
    "WBS-002039": (
        "TC-0041 green in repo suite: 200/200 seeded runs x 365 days match the stored "
        "golden file (tests/fixtures/hash-replay.golden.json, 2 400 hashes) at 12 "
        "checkpoints per run (every 30 days, ASM-KRN-01 cadence); 20/20 single-field "
        "mutations change the hash (all distinct); the replay drives the REAL kernel "
        "mechanisms (Philox streams incl. level-2 entity streams, ledger transfers feeding "
        "the hashed store, modifier aggregation with expiry sweeps, the SoA store); the "
        "full 200-run sweep completes in ~0.5 s (fast-stage budget safe).",
        "P04-RV-3 PASS: harness arithmetic uses IEEE-exact operations only (+, *, min, "
        "floor, %) - no transcendentals - so golden stability holds on every engine that "
        "implements IEEE 754 exactly; golden regeneration is a conscious, documented step "
        "(FARMANDEH_GOLDEN_UPDATE=1); cross-platform comparison itself stays out of scope "
        "per the task text.",
        "",
    ),
    "WBS-002042": (
        "TC-0042 green in repo suite: 2 000/2 000 generated modifier sets pass (totals "
        "BIT-IDENTICAL under input shuffling; cap keeps the total inside [vMin, vMax] with "
        "engagement exactly at the band edge; breakdown rows reconstruct the pre-cap total "
        "within 1e-9 via explicit ordered loops); expiry removes 100% of expired records at "
        "the expiry tick (1 000 property cases + a deterministic mixed-expiry case; "
        "nothing new expires between ticks).",
        "P04-RV-3 PASS: order independence is STRUCTURAL (canonical (value, id) summation "
        "order), not float luck - integer addends in the generator are sufficient to prove "
        "it; the cap boundary case (preCap exactly on a band edge) is classified "
        "'inside, uncapped' consistently on both sides of the assertion.",
        "",
    ),
}

CHANGELOG = (
    "CHG-018",
    "2026-12-26",
    "v1.8",
    "Wave completion",
    "P04 wave 3 complete (WBS-002030..002034 + WBS-002039/002042, 7 tasks COMPLETED & "
    "VERIFIED): the kernel's outer contracts land in sim-core - typed error taxonomy with "
    "EXACTLY 4 classes x 1 handling path and the E-FAULT envelope (runStep(work, commit) "
    "never commits a failed step; 100/100 injected faults keep the last published hash; "
    "halt-until-reload), the structured diagnostics log (frozen 8-key records with 0 "
    "wall-clock fields, one bounded ring per domain dropping the oldest on overflow, "
    "per-day per-category sampling cap, at-most-5-factor explanation records), system "
    "registration with field-level read/write sets and the scheduler DAG (writer->reader "
    "edges, E-REG-CYCLE / E-REG-UNDECLARED / E-REG-WRITER named codes, field-level single "
    "writer, topological order identical across registration orders via the name-sorted "
    "Kahn tie-break, cadence assignment), the read-only view snapshot/delta encoder "
    "(integer version field, deep-frozen, EXACTLY 4 delta ops per ASM-KRN-07, patch-only "
    "changed fields, 200k entities @ 1% changed = 92 965 bytes <= 1 MB, applyDelta "
    "round-trip), two custom ESLint determinism rules (LINT-DET-ORDER: unordered Map/Set "
    "iteration + unordered floating reductions; 5 constructs fire, 20 approved fixtures 0 "
    "false positives, 9 real violations in the codebase found and rewritten), the golden "
    "hash replay suite (200 seeds x 365 days x 12 checkpoints vs a stored 2 400-hash "
    "golden file; 20/20 field mutations detected) and the modifier property suite (2 000 "
    "sets: bit-identical order independence, cap engagement, 1e-9 breakdown equality, "
    "expiry at the tick). Independent review P04-RV-3 (4 PASS on the risk-H items). 36 "
    "new tests (6 suites; sim-core total 140), verify 6 stages green in 3 consecutive "
    "runs, sim-core coverage 90.3 lines / 81.8 branches (gate 80/70).",
    "WBS-002030..WBS-002034, WBS-002039, WBS-002042",
    "P04 kernel completion: views, registration, diagnostics and the error model close "
    "the kernel's outer contracts (unblocks the SAV container hooks WBS-002040/002043, "
    "the TIM scheduler wiring of the DAG and the domain systems of P05+); the P02 "
    "remaining 2 tasks still need the reference machine.",
    "Claude (autonomous, changeable)",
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

    cl = wb["12_CHANGELOG"]
    cl.append(list(CHANGELOG))
    wb.save(WB)
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; CHG-018 appended")


if __name__ == "__main__":
    main()
