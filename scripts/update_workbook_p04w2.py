#!/usr/bin/env python3
"""Record P04 wave 2 (kernel mechanisms, WBS-002022..002029 + WBS-002035 + WBS-002037)
in the roadmap workbook: 10 tasks -> COMPLETED & VERIFIED with per-task
evidence, independent review P04-RV-2 for the determinism-critical items,
changelog CHG-016 row.
Run from game-v2/: python3 ../../scripts/update_workbook_p04w2.py
"""
import openpyxl

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
wb = openpyxl.load_workbook(PATH)
ws = wb["02_WBS_MASTER"]
hdr = [str(c.value).split("\n")[0].strip() if c.value else "" for c in ws[1]]
idx = {h: i + 1 for i, h in enumerate(hdr)}

DONE_STATUS = "☑ COMPLETED & VERIFIED"

EVIDENCE = {
    "WBS-002022": "TC-0028 green: the pipeline runs EXACTLY 5 stages in fixed order (hook trace [2,3,4,5,apply] behind stage-1 schema; full sequence 1..k contiguous) and stops at the FIRST failure (a stage-3 rejection never reaches 4/5); PT-500 seeded 20261226 fixture commands each yield EXACTLY 1 result; every malformed variant (21 fixtures incl. unknown field, bad issuerKind, negative ids, string targets, array payload, NaN amount, scheduledDay<issuedDay) rejects at stage 1 with R-SCHEMA-*; PT-5000 random envelopes: 0 stage skips (stages 1..k contiguous in every run, capacity-zero is a stage-5 R-CAP-ZERO rejection with apply never called); gate delay reschedules to a later day and re-queues (applied on the new day), gate amend applies the amended payload (R-GATE-AMENDED, stage 4); queue is bounded by tunables.commandQueueCap (R-QUEUE-FULL, stage null), duplicate commandIds rejected, due commands apply in (scheduledDay, priority, commandId) order; schedule() returns only queue acceptance - the single result comes from applyDue() (KRN rule 1).",
    "WBS-002023": "TC-0028 green: REJECTION_CODES holds 14 unique codes (>= 12, 0 duplicates - module-load freeze guard throws on any future duplicate); stageOfRejection maps every code to its frozen stage (R-QUEUE-FULL -> null); rejectedResult ENFORCES stage/code coherence (wrong pairing throws); every rejected fixture carries its failing stage index (1..5); serialisation is fixed-key-order JSON - byte-identical across 100 runs, parse round-trips (unknown/missing fields reject with E-CORRUPT).",
    "WBS-002024": "TC-0029 green: EXACTLY 3 families (goods/money/people) with canonical unit rules (goods t|MWh|Mm3 riding the asset tail, money GAU|cur:XXX with unit===assetId, people person + optional cohort label); 100% of account balances live in the single Float64Array column (instance-checked, zero-initialised - minting is a transfer from a boundary account); 20 explicit + PT-50 seeded unknown-unit/bad-family variants ALL throw (L-UNKNOWN-FAMILY/L-UNKNOWN-UNIT/L-BAD-ASSET); duplicate (family,owner,assetId) keys and bad owners throw; iteration is ascending accountId; account ids never reused after swap-remove (recreated keys get NEW higher ids).",
    "WBS-002025": "TC-0030 green: transfer is atomic two-sided (all 5 named validations - L-INVALID-AMOUNT for zero/negative/NaN/Infinity, L-SAME-ACCOUNT, L-UNKNOWN-ACCOUNT, L-MISMATCH-ACCOUNT for family/asset/param mismatch, L-OVERDRAFT - complete BEFORE the single debitCredit call, so a failed transfer changes 0 balances and writes 0 records); each success writes EXACTLY 1 journal record with the day (tick) and a monotonic record id; PT-2000x5 = 10000 random transfers with 2000 forced failures: every failure leaves the balance snapshot and journal length untouched, every success adds exactly 1 record; overdrafts 100% rejected at floor 0 and at custom floors (exact-boundary transfer passes, one ulp more rejects); boundary from-accounts are drawable without limit (they ARE the outside - minting/disclosure path); journal day slices are contiguous, beginDay is monotonic; a fixed 200-transfer seeded sequence reproduces bit-exactly across 20 runs.",
    "WBS-002026": "TC-0031 green: day-end check per (family, asset) - journal debits vs credits inside tolerance and total drift vs yesterday scaled by the day's gross flow; PT-2000x50 = 100000 balanced transfer steps with the check after EVERY step: 0 false alarms; PT-1000 injected >= 1e-6 relative corruptions: 1000/1000 flagged as CONSERVE-TOTAL-DRIFT; the tolerance comes ONLY from the kernel tunables (the same corruption flags at relTol 1e-9 and passes at 1e-3; a raised absFloor likewise) - nothing is hard-coded; boundary disclosure reports the into-economy flow (-(delta boundary stock), -0 normalised), the economy stock and the closed-ledger total (boundary + economy ~ 0); same-day re-checks are idempotent; days advance monotonically.",
    "WBS-002027": "TC-0033 green: aggregation order is FROZEN additive -> multiplicative -> EXACTLY ONE cap clamp (v_out = clamp((v_base + sum addends) * prod multipliers, vMin, vMax) from the cap registry); contributions sum in canonical (value, id) order so the float summation order is a function of the SET, not the registration order - PT-2000: totals bit-identical under input shuffling, breakdown recomputes within 1e-9 relative; provenance {sourceSystem, sourceEntityId, causeRef} is mandatory in 100% of records (MOD-PROVENANCE-REQUIRED); one targetKey admits exactly one capKey (MOD-CAP-CONFLICT); removeExpired sweeps at the start of the day in ascending id order (active iff day < expiryDay, 100% removed at the expiry tick); removeBySource removes a whole source deterministically (relieved commander); all 3 consumer kinds (technology/doctrine/commander) query through the SAME aggregate() function.",
    "WBS-002028": "TC-0034 green: the invariant record is EXACTLY 5 fields (6th field rejected, missing field rejected), cadence set EXACTLY 5 values (daily/weekly/monthly/quarterly/annual, periods 1/7/30/90/365, due iff day>=1 && day%period==0), severity EXACTLY 3 levels; day-end execution order is (cadence fine->coarse, then ascending id) - identical in 100 of 100 runs; PT-50 injected faults: 50/50 produce a violation record with id/severity/day/scope/snapshot; 0 writes to authoritative stores across 1000 checks (write-attempt-detecting Proxy - the checker has no write path); S1 records THEN halts (E-INVARIANT throw after the record is on the list, earlier violations preserved, later checks never run), S2 halts only with haltOnS2 (debug), S3 records only; NO path repairs anything (KRN#invariants).",
    "WBS-002029": "TC-0035 green: 64-bit FNV-1a over the canonical encoding (BigInt arithmetic, byte-granular chain = hash_n = H(hash_(n-1) || payload_n)); identical state -> identical hash in 1000 of 1000 runs (500 re-computes + 500 rebuilt-from-scratch stores); 10000 of 10000 single-bit flips that change the canonical encoding change the hash - and the complementary acceptance holds: -0 vs +0 hash EQUAL and every NaN payload pattern canonicalises to the single quiet-NaN encoding (both directions asserted in the same sweep: encoding-visible flips MUST change, encoding-invisible flips MUST NOT); header (buildId/schemaVersion/seed/day), store order and row count all mix in; FNV-1a 64 golden vectors (offset basis cbf29ce484222325, 'a'->af63dc4c8601ec8c, 'foobar'->85944171f73967e8); rows hash in ascending stable-id order through the dense index; isHashDay reads the cadence from the tunables only (30d default, 7d policy change honoured).",
    "WBS-002035": "TC-0032 green: the tunables shape is frozen - EXACTLY 6 keys (conservationRelTol 1e-9 ratio, conservationAbsFloor 1e-12 ratio, stateHashCadenceDays 30 day, diagnosticsBufferCap 20000 record, diagnosticsDailySampleCap 2000 record, commandQueueCap 10000 command), each a {value, unit} entry; data/kernel/tunables.json (the runtime file) validates AND mirrors DEFAULT_KERNEL_TUNABLES; 20 of 20 malformed variants rejected with named TUN-* codes (missing/unknown key, string/boolean/NaN/Inf/zero/negative values, non-integer cadence, out-of-range ratios, non-object entry, missing/wrong unit, extra entry field, null/array input); assertKernelTunables throws with every issue listed; the kernel never touches node:fs (the caller parses, the kernel validates - sim-core stays runtime-agnostic).",
    "WBS-002037": "TC-0036 green: PT-10000 seeded 20261226 random sequences (3-8 transfers each, mixed valid/overdraft/same-account/unknown/invalid/mismatch steps on a fresh closed ledger): the conservation check passes after 100% of steps; every injected failing transfer leaves the full balance snapshot and journal length unchanged; the fixed golden run (100000 mint + 500 seeded transfers) ends on the frozen FNV-1a final-ledger hash f6c65624169b5869 (canonical ascending-id f64 balance serialisation) - bit-identical on every run.",
}

REVIEW = {
    "WBS-002025": "P04-RV-2 PASS: atomicity re-derived - validation is total BEFORE the single debitCredit call (both legs in one write), so 'failed transfer rolls back and leaves balances unchanged' holds structurally (nothing to roll back), verified by snapshot+journal-length compares on 2000 forced failures; the boundary-account floor interpretation (-Infinity for boundary from-accounts, else the configured floor) is the only reading under which a closed three-family ledger can ever be funded (everything starts at zero), and the conservation disclosure carries the sign convention (into-economy flow = -(delta boundary stock)).",
    "WBS-002026": "P04-RV-2 PASS: the two check families (journal debits-vs-credits, total drift vs previous day) are exactly the KRN#ledger day-end rules; the drift tolerance is scaled by the day's gross flow (not by the balance stock) so long low-activity runs cannot accumulate false alarms while real leaks stay far above 1e-9; tolerance values enter ONLY through the constructor's KernelTunables (proven by the 1e-9-flag/1e-3-pass experiment); no repair path exists in the module.",
    "WBS-002027": "P04-RV-2 PASS: the naive ascending-id summation is NOT bit-stable under registration shuffling (ids are assigned at registration) - found by the first PT run, fixed by the canonical (value, id) contribution order, making the aggregation a pure function of the SET; exactly one clamp from the cap registry, MOD-CAP-CONFLICT keeps one targetKey on one capKey; expired records drop at the start of the day (active iff day < expiryDay).",
    "WBS-002029": "P04-RV-2 PASS: the two acceptance criteria 'every single-bit flip changes the hash' and '-0 == +0 / NaN canonicalisation' interact - flips that only change the encoding CLASS (sign of +-0, NaN payload bits) are invisible BY DESIGN; the test asserts both directions over one deterministic 10000-flip sweep (encoding-visible flips MUST change the hash - 10000/10000; encoding-invisible flips MUST keep it); FNV-1a 64 verified against published test vectors; header/store-order/row-count binding prevents cross-layout collisions.",
    "WBS-002028": "P04-RV-2 PASS: the S1 halt happens AFTER the violation is recorded (evidence survives the halt) and stops the walk (later checks never run - proven by the throw-order test); the 0-writes property is enforced by a Proxy that counts every set attempt (0 across 1000 checks); the execution-order comparator bug (inverted id ordering) was caught by the 100-run identical-order test and fixed - lexicographic id order (INV-MIL-002 < INV-POP-000) is the frozen ascending order.",
}

PROBLEMS = {
    "WBS-002022": "the first schedule() draft returned a receipt CommandResult, which would have given one command TWO result records (queue receipt + applyDue) - violating KRN rule 1 (exactly one result per command); schedule() now returns only queue acceptance (or the boundary rejection), and the single result is produced by applyDue() on the scheduled day.",
    "WBS-002026": "the spec's closed ledger + zero initial balances means boundary accounts (births/deaths, monetary policy, extraction, consumption) must be drawable without limit - otherwise nothing can ever be minted; the floor is -Infinity for boundary from-accounts and the disclosure reports the into-economy flow with the sign normalised (-0 -> +0, found by Object.is in the day-2 assertion).",
    "WBS-002027": "float addition is not associative: ascending-id summation is order-stable per registry but NOT under registration shuffling (the counterexample had 3 multipliers); the canonical (value, id) contribution order was introduced so the spec's order-independence claim is bit-exact, not tolerance-based.",
    "WBS-002028": "the sorted-insert comparator had the id comparison inverted (mid.id < id returned +1), so daily checks ran in descending id order; caught by the 100-run identical-order test, fixed, and the expected order documented as lexicographic (INV-MIL-002 sorts before INV-POP-000).",
    "WBS-002035": "pulled forward into this wave (it sits later in the WBS numbering) because WBS-002026 and WBS-002029 acceptance criteria both require reading tolerances/cadence ONLY from the kernel tunables; the loader validates a PARSED payload (no node:fs) keeping sim-core runtime-agnostic per the wave-1 boundary decision.",
    "WBS-002029": "WBS proposes FNV-1a 64 while KRN#hash lists xxHash64 (ASM-KRN-02) as the alternative - implemented FNV-1a per the task text (dependency-free, chain-shaped); the choice is documented in the module header and locked by golden vectors.",
}

targets = ["WBS-002022", "WBS-002023", "WBS-002024", "WBS-002025", "WBS-002026",
           "WBS-002027", "WBS-002028", "WBS-002029", "WBS-002035", "WBS-002037"]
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
assert updated == 10, f"expected 10 rows updated, got {updated}"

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
    "v1.7",
    "Wave completion",
    "P04 wave 2 complete (WBS-002022..002029 + WBS-002035 + WBS-002037, 10 tasks COMPLETED & VERIFIED): kernel mechanisms land in sim-core - Command Bus (10-field envelope, EXACTLY 5 ordered stages, first-failure stop, gate delay/amend/block, capacity scaling with R-CAP-ZERO, bounded scheduled queue with R-QUEUE-FULL and (day, priority, id) apply order), command result records (14-code closed rejection table, stage index on every rejection, byte-identical serialisation), three-family ledger (goods/money/people accounts in typed arrays, atomic two-sided transfer as the ONLY balance mutation, journal with day+id records, 1e-9/1e-12 conservation check with boundary-flow disclosure, tolerance from tunables only), effect-modifier aggregation (canonical (value,id) order = bit-exact order independence, provenance 100%, exactly one cap rule, expiry sweep, source removal), invariant registry (5-field records, 5 cadences, 3 severities, (cadence,id) execution order, S1-halt/S2-flag/S3-record, 0 writes, no repair), FNV-1a-64 state hash (canonical f64 encoding, -0 and NaN normalisation, 10000/10000 visible bit flips detected) and the kernel tunables file (6 frozen keys). Independent review P04-RV-2 (5 PASS on the determinism-critical items). 56 new tests (9 suites), verify 6 stages green, sim-core coverage 91.4 lines / 83.5 branches (gate 80/70).",
    "WBS-002022..WBS-002029, WBS-002035, WBS-002037",
    "P04 kernel mechanisms: command path, ledger, modifiers, invariants, state hash and tunables (unblocks the snapshot/delta views, system registration DAG, diagnostics and error-taxonomy waves, and the SAV container hooks); the P02 remaining 2 tasks still need the reference machine.",
    "Claude (autonomous, changeable)",
    "Applied",
])

wb.save(PATH)
print(f"workbook updated: {updated} tasks -> {DONE_STATUS}; changelog {new_id} appended")
