#!/usr/bin/env python3
"""Record P04 wave 1 (kernel data foundations, WBS-002016..002021 + WBS-002036)
in the roadmap workbook: 7 tasks -> COMPLETED & VERIFIED with per-task
evidence, independent review for H-risk items, changelog CHG-015 row.
Run from game-v2/: python3 ../../scripts/update_workbook_p04w1.py
"""
import openpyxl

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
wb = openpyxl.load_workbook(PATH)
ws = wb["02_WBS_MASTER"]
hdr = [str(c.value).split("\n")[0].strip() if c.value else "" for c in ws[1]]
idx = {h: i + 1 for i, h in enumerate(hdr)}

DONE_STATUS = "☑ COMPLETED & VERIFIED"

EVIDENCE = {
    "WBS-002016": "TC-0021 green in repo suite: valid province schema passes with 0 issues; all 12 named issue codes fire on their seeded defect fixtures (SCHEMA-UNKNOWN-FIELD/EMPTY-FIELDS/DUP-FIELD/BAD-NAME/BAD-KIND/UNIT-REQUIRED/UNIT-FORBIDDEN/BAD-UNIT/NULLABLE-NON-F64/BAD-TYPE-CODE/UNKNOWN-OWNER/BAD-CAPACITY); PT-2000 seeded 20261226: generated schemas classify exactly like generator ground truth (valid iff all fields well-formed, empty fields invalid), PT-2000 injected defects always caught by their own code, never silently accepted. Canonical units (t/MWh/Mm3/km/km2/day/GAU/person/ratio) + extraUnits extension; 40-system owner table.",
    "WBS-002017": "TC-0024 green: doubling at the 0.8 fill threshold verified at every capacity step (8/10 stays, 9th append doubles to 20; multi-row jump 4->8->16); dense prefix survives reallocation, fresh segments and vacated rows zero-filled; E-SOA-TICK-GROW thrown on mid-tick growth (nesting-safe brackets, failed append changes nothing); PT-1000 seeded 20261226 random append/copy/pop/tick sequences: all columns same length, fill <= 0.8 after growth, row data equals the oracle at every step. PB benchmark tests/artifacts/soa-bench.json: 4500 rows x 8 cols through the doubling path + 100k copyRow/popRow churn, median-of-5 4.1 ms vs 250 ms proposed budget -> PASS.",
    "WBS-002018": "TC-0025 green: ids strictly increase from 0, never repeat, never recycle (tombstoned re-insert refused); swap-remove re-keys the moved row (id column + dense mapping stay consistent); removal idempotent for replay safety; PT-10000 seeded 20261226 EntityStore churn vs oracle Map: count/tombstones/ascending-live-ids/data-follow-mapping all equal at every step; PT-10000 standalone registry stress: live/tombstone counts exact, sorted-order invariant holds under any operation sequence.",
    "WBS-002019": "TC-0023 green against the INDEPENDENT Python reference (scripts/gen_philox_golden.py, written from the official Random123 philox.h fetched 2026-12-26): 13 fnv1a64 + 15 mix64 + 20 raw Philox4x64-10 blocks + 8 system keys + 6 entity keys + 64 stream words + 32 uniforms + 16 normals + 1 restore point ALL reproduce bit-exactly (fixtures/philox.golden.json); rule 1 unregistered codes throw; PT-10000 seeded 20261226: distinct streams share 0 of first 1000 words (rule 2), restore reproduces the tail at every sampled point (rule 3). Constants M0=0xD2E7470EE14C6C93 M1=0xCA5A826395121157 W0=0x9E3779B97F4A7C15 W1=0xBB67AE8584CAA73B, round-then-bump x9, ASM-KRN-03 confirmed.",
    "WBS-002020": "TC-0022 green: every golden point reproduces its recorded EXACT bits (bit-level cross-platform regression) AND stays within 1e-13 (exp/log) / 1e-12 (pow) relative of the 50-digit mpmath reference (fixtures/detmath.golden.json, 77 exp + 64 log + 33 pow + 6 lerp points, edges included); measured max relative error exp 3.14e-16 / log 3.06e-14 / pow 3.82e-15; domain edges fixed (overflow -> +Inf incl. k=1024 doubling path, underflow -> 0, subnormal tail, x<=0 -> NaN); PT-1000 round-trip detLog(detExp(x))=x within 1e-12 on [-30,30] and exp additivity within 1e-12. Built ONLY from IEEE-exact ops (no host exp/log/pow) per ADR-0004 DET-R4.",
    "WBS-002021": "TC-0026 green: iteration is ascending stable id regardless of add/remove history (NOT dense order); (id, denseIdx) pairs resolvable through the store; reductions fold left-to-right; id list SNAPSHOT at traversal start (removals mid-callback skip later entries, additions appear next traversal, the snapshot never shifts - verified by the mid-traversal-removal test); PT-2000 seeded 20261226 random churn: iteration and mapOrdered outputs equal the sorted oracle at every step.",
    "WBS-002036": "TC-0027 green, seeds logged: A) PT-500 cross-stream independence - random (masterSeed, systemCode, typeTag, id) neighbourhoods share 0 of their first 256 words across systems and entities; B) PT-2000 PRNG-driven store churn (script drawn from a seeded TST stream) - every allocated id unique, every live id resolvable in the dense prefix at every step, removed ids never recycle, allocated = live+removed exactly; C) PT-1000 full-replay determinism - the same PRNG script on two independently constructed stores produces bit-identical traces (ids, u64 draws, final ordered dump), ADR-0004 DET-R5 spirit at store level.",
}

REVIEW = {
    "WBS-002019": "P04-RV-1 PASS: Philox constants and round order re-checked against the fetched official DEShawResearch philox.h (main branch); the TS implementation and the Python reference were written as two independent implementations and agree bit-exactly on 173 golden values across all layers (fnv1a64/mix64/block/derivation/words/uniform/normal/restore); mix64 construction and the key1 derivation documented in the module header and locked by the vectors - any change breaks the golden suite.",
    "WBS-002020": "P04-RV-1 PASS: the k=1024 top-exponent path (one exact doubling before pow2(1023)) and the subnormal two-step path were reviewed against IEEE 754 exponent rules after the generator exposed a sign-bit corruption on x=709.7/709.78 (k+1023<<20 overflowed into the sign bit); mpmath at 50 digits is an independent reference (different language, different arithmetic); exact-bits assertions give a second, bit-level drift detector.",
    "WBS-002017": "P04-RV-1 PASS: growth policy re-derived from ASM-KRN-04 (grow only when the NEXT append would exceed 0.8; one doubling always suffices because pre-growth ratio <= 1.0); tick-bracket nesting and the failed-append atomicity (state unchanged on E-SOA-TICK-GROW) verified by the dedicated test.",
    "WBS-002018": "P04-RV-1 PASS: id-never-reused invariant is structural (tombstone set + refused re-insert), not just tested; the liveIds() subarray is documented read-only and the ordered.ts snapshot-copy fix (found by the mid-traversal test) removes the only aliasing hazard.",
}

PROBLEMS = {
    "WBS-002019": "the first Python reference had an operator-precedence bug (x >> SM_A.bit_length() and 30 parsed as (x>>64) and 30 = 0) that silently changed mix64 - caught immediately because the TS golden assertions failed on 5 of 9 suites; both implementations now agree bit-exactly and the incident is recorded as evidence for why dual-implementation locking matters.",
    "WBS-002020": "golden generation needed three edge refinements: (1) mpmath references beyond double range must be labelled by the GENERATOR (float() truncation loses the domain fact), (2) the subnormal tail has no meaningful relative error - tests assert exact bits + edge-set membership, (3) scalbn for k=1024 needs one exact doubling first (exponent field saturates at 1023).",
    "WBS-002016": "exactOptionalPropertyTypes: fc.option produces explicit undefined, so FieldDescriptor.unit accepts string | undefined (treated as absent by the validator, which already branches on unit === undefined).",
    "WBS-002036": "domain tests could not resolve @farmandeh/test-utils from sim-core without a package dependency - solved by a root workspace:* link (check-workspace exempts @farmandeh/* workspace links from the pinned-stack lists with a documented rationale) + tsconfig paths for tsc; sim-core package itself stays dependency-free (ADR-0002 matrix intact, depcruise clean) and its tsconfig keeps types:[] by using JSON imports instead of node:fs in tests.",
}

targets = ["WBS-002016", "WBS-002017", "WBS-002018", "WBS-002019", "WBS-002020", "WBS-002021", "WBS-002036"]
updated = 0
for r in range(2, ws.max_row + 1):
    rid = ws.cell(r, 1).value
    rid = str(rid) if rid is not None else ""
    if rid in EVIDENCE:
        ws.cell(r, idx["Status"]).value = DONE_STATUS
        ws.cell(r, idx["Done"]).value = "☑"
        ws.cell(r, idx["Evidence (yours)"]).value = EVIDENCE[rid]
        if rid in REVIEW:
            ws.cell(r, idx["Independent review"]).value = "☑ " + REVIEW[rid]
        if rid in PROBLEMS:
            ws.cell(r, idx["Problems (yours)"]).value = PROBLEMS[rid]
        updated += 1
assert updated == 7, f"expected 7 rows updated, got {updated}"

# ---- changelog row ---------------------------------------------------------
cl = wb["12_CHANGELOG"]
last_id = 0
for row in cl.iter_rows(min_row=2, values_only=True):
    if row[0] and str(row[0]).startswith("CHG-"):
        try:
            last_id = max(last_id, int(str(row[0]).split("-")[1]))
        except ValueError:
            pass
new_id = f"CHG-{last_id + 1:03d}"
cl.append([
    new_id,
    "2026-12-26",
    "v1.6",
    "Wave completion",
    "P04 wave 1 complete (WBS-002016..002021 + WBS-002036, 7 tasks COMPLETED & VERIFIED): kernel data foundations land in sim-core - entity schema descriptors + validators (12 named codes), SoA store allocator (0.8 doubling, zero-fill, E-SOA-TICK-GROW mid-tick growth refusal), stable u32 id allocator + dense index registry (swap-remove, tombstones, never-recycle), counter-based Philox4x64-10 PRNG streams (Random123 constants, master->system->entity derivation, golden-locked mix64/fnv1a64, uniform+normal via deterministic detmath log), deterministic exp/log/pow helpers (IEEE-exact ops only, mpmath-verified to 3e-16/3e-14/3.8e-15, bit-level golden regression) and ID-ordered iteration with snapshot semantics. Independent review P04-RV-1 (4 PASS on risk-H items). 48 new tests (7 suites), verify 6 stages green, sim-core coverage 95.1 lines / 85.2 branches (gate 80/70). Domain tests consume the frozen test-utils API via a root workspace link; sim-core stays dependency-free with types:[] (JSON imports instead of node:fs).",
    "WBS-002016..WBS-002021, WBS-002036",
    "P04 kernel: entity storage, ids, PRNG and deterministic math (unblocks the command bus, ledger, state-hash and SAV waves of P04); the P02 remaining 2 tasks still need the reference machine.",
    "Claude (autonomous, changeable)",
    "Applied",
])

wb.save(PATH)
print(f"workbook updated: {updated} tasks -> {DONE_STATUS}; changelog {new_id} appended")
