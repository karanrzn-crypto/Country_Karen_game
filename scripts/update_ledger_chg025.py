#!/usr/bin/env python3
"""One-off ledger update for P04 wave 10 (CHG-025) — the AIC SCHEMA block:
WBS-034027..WBS-034035 (9 tasks) -> COMPLETED & VERIFIED, with evidence,
review verdicts (P04-RV-10) and the changelog row. Consistent with the
CHG-015..024 practice."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-034027": (
        "TC-0071 green in repo suite (6 tests, tests/ai/schema.actor.test.ts) "
        "+ src/ai/schema/actor.ts: the typed actor record of the P04 persistent "
        "half of the frozen 20-field model (countryRef, controlCode, statusCode, "
        "activeGoalId, pressure x4, cooldown + next strategic/tactical days, "
        "pathologyFlags x8, personality x7, learningAccumulator x7, lastTraceRef) "
        "over a 27-column SoA table; domain-owned fields EXCLUDED per the "
        "model's ownership table (difficultyCoefficients->BAL, commitments->DIP "
        "references, rngStreamId->KRN serde, staggerBucket->derived actorId mod "
        "30, goalHistory/plans -> their own tables); reference validation "
        "through the caller-supplied resolver context (dangling goal/trace "
        "reject with named codes; the player keeps NO active AI goal - "
        "DEC-002); the pressure-source trail table (actor model field 12) "
        "rides along. Acceptance locked: 40/40 malformed fixtures rejected "
        "(every one of the 12 fields has a dedicated rejection), 20/20 valid "
        "fixtures accepted (boundary personalities, player/suspended modes, "
        "saturated pressure).",
        "P04-RV-10 PASS after one fix: the first-insert goal id of 0 read back "
        "as 'no reference' (the allocator collided with the 0-as-null "
        "convention) — the shared table engine now starts ids at 1 with a "
        "named rejection for a restored id 0, and the round-trip suites lock "
        "it.",
        "",
    ),
    "WBS-034028": (
        "TC-0070 green in repo suite (7 tests, tests/ai/schema.personality."
        "ts) + src/ai/schema/personality.ts: EXACTLY 7 continuous dimensions "
        "(riskTolerance, tradeOpenness, territorialAmbition, "
        "institutionalConservatism, alliancePreference, militaryPosture, "
        "domesticPriority) with 0 fixed archetype labels; values in [0,1] "
        "with the boundary values 0 and 1 LEGAL (edge case 11 - pathology "
        "detectors police behaviour, never the parameter space); the "
        "proposed default 0.5 on every dimension; 7 float64 actor-table "
        "columns generated from the frozen table so the column count cannot "
        "drift. Acceptance locked: 14/14 boundary fixtures rejected (below "
        "0 / above 1 per dimension, named codes, every offender reported - "
        "not just the first); defaults equal the spec table.",
        "P04-RV-10 PASS: the validator reports EVERY offending dimension "
        "with its index, and assertPersonalityVector names the first issue "
        "plus the count.",
        "",
    ),
    "WBS-034029": (
        "TC-0072 green in repo suite (7 tests, tests/ai/schema.goal.test.ts) "
        "+ src/ai/schema/goal.ts: the goal EPISODE record over the closed "
        "12-entry type table (7 task-derived + 5 proposed GAM-coverage "
        "types), EXACTLY 4 statuses (active, switched, completed, abandoned) "
        "with the frozen transition table (active -> 3 terminals; terminals "
        "have NO outgoing edges - a revived goal is a NEW episode, the "
        "hysteresis 'return' clause); the structured end-reason table "
        "(none/hysteresis/forced-survival/completed/abandoned) aligned with "
        "the status; the plan record with the planner's frozen lifecycle "
        "proposed -> active -> {achieved|failed|superseded|cancelled}, the "
        "closed 5-entry rejection-reason set, and the fallback flag; "
        "validatePlanSet enforces 2-4 slots, exactly one fallback, exactly "
        "one active plan under an open goal, no open plans under a closed "
        "goal. Acceptance locked: 30/30 negative transition fixtures "
        "rejected (all 13 illegal status pairs incl. self-loops via the "
        "table API + 17 record-level misalignments); the rejection reason "
        "must match the facts (confidence-below-floor only under a "
        "confidence < 0.3).",
        "P04-RV-10 PASS: the reason/status alignment table caught two "
        "test-side misreads during bring-up (self-loops are illegal "
        "transitions too; the closed-episode fixtures must carry their "
        "aligned toDay/reason or addGoal itself rejects).",
        "",
    ),
    "WBS-034030": (
        "TC-0073 green in repo suite (9 tests, tests/ai/schema.memory.test."
        "ts) + src/ai/schema/memory.ts: the mortal memory ledger over the "
        "closed 8-entry type table with the spec's half-lives (treaty 1825, "
        "betrayal 3650, war 1825, aid 730, trade 365, grievance 1095, "
        "promise 365, major-event 3650); the pure decay law w = severity x "
        "relevance x 2^(-age/halfLife) hits the spec's worked example "
        "(betrayal 0.9x0.8: 0.720 -> 0.360 -> 0.090) and the decay table "
        "(1/0.707/0.5/0.25/0.125 -> prune); the per-pair cap of 64 enforced "
        "at write time with the lowest-weight eviction (ties: the lower id "
        "- the older entry - leaves first, deterministic); the 3-half-life "
        "pruning predicate + the monthly per-pair sweep; self-pairs, future "
        "days, int32 ceilings and unknown types reject with named codes. "
        "Acceptance locked: 100-entry fixture on one pair -> exactly 64 "
        "survivors, 0 overflow, the survivors are analytically the 64 "
        "highest weights (ids 37..100).",
        "P04-RV-10 PASS: the eviction is a deterministic function of (pair "
        "contents, today); a light newcomer can evict ITSELF (it is the "
        "lowest weight) - locked by a dedicated fixture.",
        "",
    ),
    "WBS-034031": (
        "TC-0074 green in repo suite (5 tests, tests/ai/schema.trace.test."
        "ts) + src/ai/schema/trace.ts: the decision-trace record with "
        "EXACTLY 3 top-factor slots + remainder (the utility extraction's "
        "frozen output: contributions DESCENDING, ties by the SMALLER key, "
        "the sum + remainder closing at U in [0,1] with the 1e-9 relative "
        "tolerance - the P04-RV-9 lesson); 2 to 4 examined alternatives "
        "(>= 2 per AUTO-042, <= 4 per the WBS cap) each with the rejection "
        "marker + a reason from the closed 7-entry table (the planner's 5 + "
        "lower-utility); the citable in-game factor catalogue is the CLOSED "
        "10-entry table (8 task-derived + 2 proposed) - a trace factor key "
        "cannot cite hidden intel (the schema-level half of the no-leak "
        "rule); 21 fixed-width SoA columns (the 4 alternative slots pad "
        "with key 0). Acceptance locked: 50/50 fixtures classified (8 valid "
        "+ 42 malformed incl. wrong factor order, broken tie-breaks, sum "
        "violations, 1/5 alternatives, reasons without rejections); the "
        "spec's utility example 1 round-trips as the golden trace "
        "(0.189/0.116/0.111 + 0.138 = 0.554); every stored trace carries a "
        "live decision id (0 traces without one).",
        "P04-RV-10 PASS: the rejected-alternative reason and the chosen "
        "option's 'none' are cross-checked (a rejection without a reason "
        "and a chosen option WITH a reason both reject).",
        "",
    ),
    "WBS-034032": (
        "TC-0076 green in repo suite (6 tests, tests/ai/save.aic-chunks."
        "test.ts) + src/ai/save/serialize.ts + src/save/domains/aic.ts: all "
        "5 AI state families (actor incl. personality, goal incl. plan, "
        "memory, trace, pressure sources) encode and decode through REAL "
        "SAV chunks - six registrations (AIC/goals, AIC/plans, AIC/memory, "
        "AIC/traces, AIC/pressure-sources, AIC/actors) with all 6 mandatory "
        "contract fields + the execution appendix (soaLayout 7/6/7/21/5/27 "
        "columns, checksumScope uncompressed-payload, v1 identity-migrator "
        "refusal); the payload = u32 domain layout version prefix + the "
        "generic SoA body (independent of the SoA FORMAT version); "
        "reconstruct is the two-phase sink contract (full revalidation at "
        "the save's day into a fresh table, THEN the in-place swap - a "
        "corrupted row leaves the live state untouched); the ai package "
        "imports ONLY from the kernel (the frozen P04 import direction, AIC "
        "Dependencies) so the byte framing + registry wiring live in the "
        "SAV composition layer - the KNW template; decode order: goals and "
        "traces land before actors so the actor rows' reference resolvers "
        "see the rebuilt tables. Acceptance locked: the real container "
        "round-trip with row-by-row equality; two saves byte-identical; "
        "duplicate registration ERR_DUPLICATE_CHUNK_ID; stamp/truncation/"
        "semantic corruptions reject with 0 partial application; the "
        "1000-actor decode measured 31.5 ms < the 500 ms proposed budget "
        "(hook.loadTime); the empty-state edge keeps id continuity.",
        "P04-RV-10 PASS: the semantic-corruption fixture taught the load "
        "order - the actors' reference resolvers must read the "
        "already-reconstructed goal/trace tables, which the registration "
        "order guarantees.",
        "",
    ),
    "WBS-034033": (
        "TC-0077 green in repo suite (2 tests, tests/ai/roundtrip.property."
        "test.ts): 1000 seeded random VALID states (2-4 actors each, young "
        "goals in the reflex grace window, old goals with full plan sets, "
        "closed episodes with terminal plans, capped memory pairs, traces "
        "with sorted contributions, pressure sources) encode through the "
        "REAL pipeline (6 chunks + the container), read back, reconstruct, "
        "and re-encode: 1000/1000 states equal row-by-row AND 1000/1000 "
        "re-encoded files BYTE-EQUAL (Buffer.compare); the property seed "
        "20261228 is logged before the run; one injected field drop (8 "
        "bytes = one float64 value removed from a column) makes every "
        "chunk family's decode FAIL with 0 partially-applied rows.",
        "P04-RV-10 PASS after one fix: the generated trace contributions "
        "are sorted DESCENDING with the smaller-key tie-break before "
        "insertion (the first draft generated unsorted contributions that "
        "the schema rightly rejected).",
        "",
    ),
    "WBS-034034": (
        "TC-0075 green in repo suite (4 tests, tests/ai/schema.invariants."
        "test.ts) + src/ai/schema/invariants.ts: THREE checkers with named "
        "violation codes, every walk over ascending stable ids - (1) "
        "checkReferenceIntegrity: every cross-table reference resolves AND "
        "is semantically sound (the actor's active goal exists, is owned by "
        "that actor and is still open; one open goal per actor, "
        "bidirectional with the orphan rule; goals/plans/traces/sources "
        "point at live actors; plans point at live goals; every goal's plan "
        "set is well-formed; memory counterparties + the actors' owner "
        "countries resolve); (2) checkCommitmentPairs: the actor<->"
        "commitment reference pairs are duplicate-free (two entries of the "
        "same commitment on one actor contradict at the schema level) and "
        "resolve - the SEMANTIC contradiction classes are DIP's "
        "commitment-conflict checker (WBS-034063, P24) and are excluded; "
        "(3) checkMemoryLedgerIntegrity: the pure core over ids+entries "
        "(global + per-pair uniqueness, no self-pairs, the 64 cap, the "
        "ranges, no future days) also runs over restored/tampered images. "
        "Acceptance locked: 11/10/10 seeded corruption fixtures detected "
        "100% (checker 1's corruptions seeded through the public write "
        "paths' cross-table blind spots - exactly what a buggy writer could "
        "produce) and 0 false positives on 20 seeded valid states.",
        "P04-RV-10 found and closed TWO real defects: (1) the reference "
        "checker skipped the actor->owner-country reference although the "
        "resolver was already in the context - now checked + an 11th "
        "corruption fixture (a restricted context where CTY dissolved the "
        "country without archiving the actor); (2) the no-plans rule "
        "needed the review's grace window: an open goal older than 30 days "
        "without a plan set is a MISSED monthly review (AIC edge case 10 - "
        "at most 30 game days between reviews), younger ones legitimately "
        "sit in the forced-regime-survival reflex window.",
        "",
    ),
    "WBS-034035": (
        "TC-0078 green in repo suite (4 tests, tests/ai/schema.anchor.test."
        "ts) + src/ai/schema/index.ts: the AIC.SCHEMA anchor closes over "
        "its 8 linked tasks (034027..034034) with the mechanical "
        "completeness flag; the serializer contract version is recorded as "
        "1 (AIC_STATE_SCHEMA_VERSION) and the public surface is stamped "
        "AIC_API_VERSION=1; the surface carries the full contract set "
        "(>60 exports - the closed tables, the validators, the six tables, "
        "the checkers, the serializer surface, the anchor) with ZERO "
        "forbidden accessors (no groundTruth/rawState/worldState handles - "
        "the AIC side of the fairness contract); representative acceptance "
        "fixtures of every family re-run green inside the anchor test; the "
        "ai source tree scans clean of Date/Math.random/performance (9 "
        "files, on top of the repo ESLint determinism rules).",
        "P04-RV-10 PASS: the schema suite is 100% green with 0 skipped "
        "tests (50/50 across the 9 AIC suites).",
        "",
    ),
}

CHANGELOG = (
    "CHG-025",
    "P04 wave 10 — the AIC schema block (WBS-034027..034035, 9 tasks): "
    "actor/personality/goal+plan/memory/trace record schemas with "
    "validators over the closed spec tables, the shared 1-based stable-id "
    "SoA table engine (0 is the reserved null reference), the 6-chunk SAV "
    "serialization with dependency-ordered two-phase reconstruct, the "
    "1000-state byte-equal round-trip property, the three schema-level "
    "invariant checkers and the AIC.SCHEMA anchor (contract version 1). "
    "50 new tests in 9 suites (TC-0070..TC-0078); verify 6-stage green in "
    "3 consecutive runs; sim-core coverage 90.9 lines / 82.5 branches "
    "(gate 80/70); sim-core total 358 tests in 58 files; 1000-actor decode "
    "31.5 ms < 500 ms proposed budget. Review P04-RV-10 found and closed "
    "TWO real defects (the id-0 collision with the null-reference "
    "convention — a first-insert goal id of 0 read back as 'no reference', "
    "now the engine starts at id 1 with a named rejection; the unchecked "
    "actor->owner-country reference in the integrity checker, now checked "
    "with an 11th corruption fixture) plus one review-derived rule (the "
    "30-day grace window before the no-plans violation fires — the "
    "forced-survival reflex legitimately opens a goal before the monthly "
    "planner pass). P04 now stands at 63/83; the remaining 20 tasks are "
    "the AIC observation/commands block (7, WBS-034036..034042) and the "
    "EVT block (13).",
    "WBS-034027, WBS-034028, WBS-034029, WBS-034030, WBS-034031, "
    "WBS-034032, WBS-034033, WBS-034034, WBS-034035",
    "P04/AIC: the AI schema and its serializer contract are now a frozen "
    "public surface (AIC_API_VERSION=1, AIC_STATE_SCHEMA_VERSION=1) — the "
    "observation/commands block (the seeded PRNG actor streams, the "
    "KNW-views-only observation adapter, the command-bus submission, the "
    "query API, the no-world-read lint rule — WBS-034036..034042) and the "
    "P24 domain AI modules build on these tables and validators; the "
    "6-chunk registration is the second real domain save after KNW and "
    "the template for EVT. The 2 remaining P02 tasks still need the "
    "reference Windows machine.",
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
    assert updated == 9, f"expected 9 task rows updated, got {updated}"

    cl = wb["12_CHANGELOG"]
    cl.append(list(CHANGELOG))
    wb.save(WB)
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; CHG-025 appended")


if __name__ == "__main__":
    main()
