#!/usr/bin/env python3
"""One-off ledger update for P04 wave 9 (CHG-024) — the KNOWLEDGE block:
WBS-035014..WBS-035024 (11 tasks) -> COMPLETED & VERIFIED, with evidence,
review verdicts (P04-RV-9) and the changelog row. Consistent with the
CHG-015..023 practice."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-035014": (
        "TC-0060 green in repo suite (7 tests, tests/knowledge.records.test.ts) "
        "+ src/knowledge/records.ts + src/knowledge/store.ts: the knowledge "
        "record type has EXACTLY 5 frozen fields (estimate float64, confidence "
        "as the [low, high] pair, timestamp int32 day, source {class, u32 ref}, "
        "delay int32 days) over a CLOSED 6-class source table with u8 code "
        "round-trip; the store keys records by (observerId, subjectId, "
        "topicCode) on typed-array SoA columns (AUTO-049) with stable u32 ids "
        "never reused (kernel StableIdAllocator + DenseIndexRegistry), "
        "validates FIRST and writes SECOND (a rejected record changes "
        "nothing), refuses observer==subject (edge case 9: own data is owner "
        "truth), and serves latestFor with AS-OF-DAY semantics (max timestamp "
        "<= asOfDay, ties by higher id — a view never sees a record from "
        "after its day; swap-remove keeps rows consistent; insertRestored "
        "preserves ORIGINAL ids in ascending order for the SAV rebuild). "
        "Acceptance locked: 30/30 incomplete/malformed fixtures rejected "
        "(missing fields, extra fields, wrong types); 0 Date/Math.random "
        "references (source scan of all 11 knowledge + SAV-wiring files, on "
        "top of the repo ESLint determinism rules).",
        "P04-RV-9 PASS after one fix: latestFor gained the as-of-day filter "
        "(the original picked the globally-freshest record regardless of the "
        "query day, so an earlier-day view could read a future timestamp and "
        "trip a negative age) — caught by the TC-0060/TC-0065 suites, locked "
        "by as-of assertions (day 60 -> the older record; day 49 -> L0).",
        "",
    ),
    "WBS-035015": (
        "TC-0061 green in repo suite (3 tests, tests/knowledge.observers."
        "ts) + src/knowledge/observers.ts: EXACTLY 3 observer classes "
        "(own-government, foreign-government, player — the frozen spec table) "
        "and 6 visibility levels L0..L5 (the spec's minimum is 5), with "
        "visibilityRank as the ceiling-comparison key; unknown values reject "
        "with TYPED boundary errors (KNW-OBSERVER-CLASS / KNW-VISIBILITY-"
        "LEVEL), never a silent default. maxVisibilityFor: own subject -> "
        "L5-direct (owner truth, class 1 — never a knowledge record), "
        "foreign subject -> the config ceiling (player/AI parity, AUTO-042). "
        "Acceptance locked: 20/20 unknown values rejected (10 observer + 10 "
        "level, incl. case variants and non-strings); the closed tables "
        "accept exactly their own members.",
        "P04-RV-9 PASS: the enum tables carry their L-numbers in the string "
        "form (\"L4-official\") so display code can never confuse rank order "
        "with registration order; the ceiling helper revalidates BOTH its "
        "enum arguments at the boundary.",
        "",
    ),
    "WBS-035016": (
        "TC-0062 green in repo suite (4 tests, tests/knowledge.validators."
        "ts) + src/knowledge/validators.ts: THREE validator families with "
        "named issue codes — the confidence interval must be a valid "
        "covering pair (low <= estimate <= high; inverted, non-covering and "
        "non-finite pairs rejected), delay >= 0 as int32 days, timestamp an "
        "int32 day not after the current game day — PLUS int32 column "
        "ceilings (KNW-TIMESTAMP-RANGE / KNW-DELAY-RANGE) so a beyond-2^31 "
        "value can never silently truncate in the Int32Array storage column "
        "(review defect 2, closed with a regression test incl. the valid "
        "boundary at exactly 2^31-1). Acceptance locked: 60/60 out-of-range "
        "fixtures rejected with a matching named code (6 families x 10); "
        "40/40 valid fixtures accepted — 0 false rejections — including the "
        "boundaries (timestamp == today, delay == 0, point intervals low == "
        "estimate == high, negative quantities, the SC-01 shape); the FULL "
        "issue list is reported, not just the first problem. HONEST NOTE: "
        "the workbook wording 'confidence in 0 to 1' conflicts with the "
        "frozen spec (confidence = the interval pair in the quantity's own "
        "unit; KNW.SC-01: 120k personnel with CI [90k, 160k]); the frozen "
        "spec governs — the same honest-conflict pattern as OQ-KNW-03 — and "
        "the interval-VALIDITY rule is what shipped.",
        "P04-RV-9 PASS after one fix: delay and timestamp lacked int32 "
        "upper bounds — a delay of e.g. 2^40 passed the >= 0 check and then "
        "SILENTLY WRAPPED in the Int32Array column (corruption, not "
        "validation). Both families now carry the named ceiling; the "
        "regression test pins rejection at 2^31 and validity at exactly "
        "2^31-1.",
        "",
    ),
    "WBS-035017": (
        "TC-0063 green in repo suite (6 tests, tests/knowledge.serialization."
        "test.ts) + src/save/domains/knw.ts: the FIRST real domain chunk on "
        "the SaveRegistry — \"KNW/records\" with all 6 mandatory registry "
        "fields + the execution appendix (serialize/reconstruct/soaLayout), "
        "registered by the SAV composition layer so the knowledge package "
        "itself imports ONLY from kernel (the frozen P04 import direction); "
        "payload = u32 domain-layout version prefix + the generic SoA body "
        "(serializeSoaChunk, ascending id order) so the domain layout "
        "versions independently of the SoA FORMAT version; reconstruct = "
        "clearAll + insertRestored replay with ORIGINAL ids preserved and "
        "every row revalidated at the save's day. Acceptance locked: 500 "
        "seeded records round-trip through the REAL container (pack + read "
        "+ registry resolver) — identical output in 100% of cases, 0 "
        "dropped fields (ids, keys, all 5 fields incl. source class + ref); "
        "two saves of the same state are byte-identical files; "
        "registerKnowledgeChunk.reconstruct replaces the LIVE store in "
        "place (only after full verification); corrupted payloads reject "
        "typed and whole (negative-delay payload surgery -> KNW-DELAY-"
        "NEGATIVE, wrong stamp -> ERR_CHUNK_STAMP, truncation -> ERR_SOA_"
        "TRUNCATED/ERR_TRUNCATED — never a partial application); the "
        "empty-store round-trip and post-restore id continuity are locked; "
        "duplicate registration rejects ERR_DUPLICATE_CHUNK_ID.",
        "P04-RV-9 PASS: the domain-version-prefix design keeps the chunk's "
        "registry schemaVersion (the container's stamp check) decoupled "
        "from SAVE_SOA_SCHEMA_VERSION, so a future KNW layout change is a "
        "real migration slot instead of a silent reinterpretation; the "
        "wiring file sets the template for every later domain chunk (AIC, "
        "EVT).",
        "",
    ),
    "WBS-035018": (
        "TC-0064 green in repo suite (4 tests, tests/knowledge.invariants."
        "ts) + src/knowledge/invariants.ts: the no-truth-leak invariant as "
        "THREE named checks over every live record in ascending id order — "
        "CEILING (the record's source level must not exceed the foreign "
        "ceiling; a stored L5 record IS a truth leak because L5 is the "
        "owner's own records), INTERVAL (every record carries a valid "
        "covering pair — an estimate without one is an estimate-free fact), "
        "AGE (timestamp <= the check day); registered on the kernel "
        "invariant registry as INV-KNW-001 (owner KNW, daily, S2 = record + "
        "debug-halt + release-flag, the spec's failure case 3 reaction) and "
        "NEVER writes state (auto-repair forbidden in 100% of paths). "
        "Acceptance locked: 0 violations over 10 000 random valid records "
        "across 20 stores; 50/50 injected leaks detected (25 ceiling leaks "
        "via a drifted lowered ceiling — exact record-id sets match — and "
        "25 future-timestamp leaks via a rolled-back check day, both clean "
        "again under the correct config/day); every known view result "
        "carries a covering interval and a defined age with EXACTLY the 4 "
        "contract fields.",
        "P04-RV-9 PASS: the sweep does not trust config validation — a "
        "hand-broken config (e.g. a source mapped to L5, which the config "
        "validator rejects) still produces per-record leak findings when "
        "swept, so the invariant is defense in depth, not a re-run of the "
        "loader.",
        "",
    ),
    "WBS-035019": (
        "TC-0065 green in repo suite (4 tests, tests/knowledge.views.test."
        "ts) + src/knowledge/views.ts: the read-only knowledge view query "
        "returns EXACTLY 4 fields for known keys (estimate, uncertainty "
        "pair, ageDays, staleness) — no ground-truth accessor, no raw "
        "columns, no write path; unknown observers/subjects/topics return "
        "the EMPTY result { known: false } (the L0 'unknown' class — never "
        "a raw error, never zero; failure case 9); the freshest record "
        "AS-OF the query day wins (max timestamp <= asOfDay, ties by higher "
        "id). Acceptance locked: the 4 contract fields for 100% of 200 "
        "subjects; 0 state writes across 1000 queries (the full chunk "
        "payload — a pure function of the store state — is byte-identical "
        "before/after, unknown-key queries included); pre-history queries "
        "return L0 rather than negative ages; a rolled-back as-of day reads "
        "the older record as the freshest known.",
        "P04-RV-9 PASS: the as-of filter lives in latestFor (one code "
        "path), so the view can never assemble a future-dated result; the "
        "negative-age guard in classifyStaleness stays as defense in depth "
        "and is unit-locked separately.",
        "",
    ),
    "WBS-035020": (
        "TC-0069 green in repo suite (3 tests, tests/knowledge.anchor.test."
        "ts) + src/knowledge/index.ts: knowledgeSchemaAnchor() reports 4 of "
        "4 linked tasks complete (WBS-035014 record type, 035015 observer "
        "enums, 035016 validators, 035017 SAV round-trip) with the "
        "validator suite re-run green over its fixture set inside the "
        "anchor test; KNW_API_VERSION = 1 stamps the public surface.",
        "P04-RV-9 PASS: the anchor is a mechanical self-check, not a "
        "promise — the linked-task table is asserted task-by-task in the "
        "test.",
        "",
    ),
    "WBS-035021": (
        "TC-0066 green in repo suite (5 tests, tests/knowledge.noise.test."
        "ts) + src/knowledge/noise.ts: seeded estimate noise PER (observer, "
        "subject, topic) on the kernel three-level PRNG (system stream "
        "\"KNW\", entity tag carrying subject+topic, entity id the "
        "observer) — symmetric multiplicative noise bounded by noiseBound * "
        "|value| with the interval half-width as a SEPARATE knob (the truth "
        "may legitimately fall outside the published CI — scenario KNW.SC-01 "
        "semantics); biased noise models excluded (WBS-035021 DESC). "
        "Acceptance locked: within the configured bound in 100% of 10 000 "
        "draws across 7 magnitudes; replay of 10 seeds reproduces identical "
        "sequences (and different seeds actually differ); streams are "
        "independent per observer/subject/topic; degenerate cases valid "
        "(value 0 -> point interval, zero bound -> exact value, zero width "
        "-> degenerate covering interval).",
        "P04-RV-9 PASS after one fix: the bounded-error assertion lacked "
        "rounding slack — the three-step float64 chain (bound*(2u-1) -> +1 "
        "-> value*factor) could land a few ULPs outside the exact bound on "
        "adversarial magnitudes and false-fire over a 50-year run. A "
        "relative ULP slack (|value|*1e-12 + MIN_VALUE) was added and "
        "locked by an adversarial sweep over every power-of-two magnitude "
        "2^-40..2^43 with 64 draws each (5376 draws).",
        "",
    ),
    "WBS-035022": (
        "TC-0067 green in repo suite (3 tests, tests/knowledge.delay.test."
        "ts) + src/knowledge/delay.ts: informationDelay(channel, distance) "
        "= baseDays[channel] + distanceDays[distance] — EXACTLY 3 channels "
        "(news 1 / official-statistics 30 / diplomatic-report 7 game days, "
        "all (proposed) per the spec's publication profiles) x 3 distance "
        "classes (near 0 / mid 2 / far 5, (proposed) until GEO classifies "
        "pairs in P05+), all in validated config data (OQ-KNW-04); unknown "
        "channels/distance classes and broken models reject with typed "
        "errors. Acceptance locked: delay >= 0 for 200/200 seeded pairs "
        "AND the exact 9/9 cross product equals base + distance; the "
        "calibration profile (news < diplomatic < official) matches the "
        "spec's Public information rows 1 and 8.",
        "P04-RV-9 PASS: cadence scheduling stays with TIM (P06) and "
        "per-feed application with P24 (WBS-035025..035029) — this module "
        "is the pure model the feeds call, exactly the task's scope line.",
        "",
    ),
    "WBS-035023": (
        "TC-0068 green in repo suite (3 tests, tests/knowledge.staleness."
        "test.ts) + src/knowledge/staleness.ts: fresh / aging / stale from "
        "the record's age against config thresholds ((proposed) 30/90 days, "
        "mirroring the AUTO-051 monthly/quarterly cadence ladder), "
        "inclusive upper bounds on both thresholds; freshness is DERIVED at "
        "read time and never stored (the spec's derived-display rule). "
        "Acceptance locked: correct class for 100% of 300 fixtures (294 "
        "seeded + the 6 exact boundaries: age == freshMax -> fresh, +1 -> "
        "aging, age == agingMax -> aging, +1 -> stale); negative ages and "
        "broken thresholds (fresh >= aging empties the aging class) reject "
        "with typed errors.",
        "P04-RV-9 PASS: confidence recomputation from age stays with the "
        "P24 KNW.TICK task (WBS-035030) — the module only classifies, per "
        "the task's scope line.",
        "",
    ),
    "WBS-035024": (
        "TC-0069 green in repo suite (3 tests, tests/knowledge.anchor.test."
        "ts) + src/knowledge/index.ts: knowledgeViewApiAnchor() reports 5 "
        "of 5 linked tasks complete (WBS-035019 view query, 035018 no-leak "
        "invariant, 035021 noise, 035022 delay, 035023 staleness) and the "
        "API surface exports ZERO ground-truth accessors — the mechanical "
        "check enumerates every export name against the accessor patterns "
        "(groundTruth/rawState/getTruth/truthStore/readTruth/exposeTruth) "
        "and finds none (the ANTI-leak machinery checkNoTruthLeak/"
        "findKnowledgeLeaks is the enforcement, not a leak); the known view "
        "result carries EXACTLY the 4 contract fields at runtime.",
        "P04-RV-9 PASS: the surface is version-stamped (KNW_API_VERSION = "
        "1) and re-export-only, mirroring the kernel/save anchors "
        "(WBS-002044/004025); tick integration and the level-threshold "
        "queries are P24 anchors, out of this surface by design.",
        "",
    ),
}

CHANGELOG = (
    "CHG-024",
    "2026-12-28",
    "v1.14",
    "Wave completion",
    "P04 wave 9 complete — the KNOWLEDGE block lands at 11/11 (WBS-035014 "
    "..WBS-035024, all COMPLETED & VERIFIED): the observer-relative "
    "knowledge layer of the frozen KNW spec. The record type with EXACTLY 5 "
    "fields over a closed 6-class source table on a typed-array SoA store "
    "(stable u32 ids, validate-first-write-second, no self-records); 3 "
    "observer classes + 6 visibility levels with typed boundary rejection; "
    "three validator families (covering interval, non-negative int32 delay, "
    "no-future int32 timestamp) plus int32 column ceilings; the FIRST real "
    "domain chunk on the SaveRegistry (KNW/records — domain-versioned SoA "
    "payload, byte-identical double saves, in-place reconstruct with "
    "original ids, typed whole-payload corruption rejection) registered by "
    "the SAV composition layer so knowledge imports only from kernel; the "
    "no-leak invariant INV-KNW-001 (S2) sweeping ceiling/interval/age over "
    "every record — 0 violations on 10 000 random records, 50/50 injected "
    "leaks detected; the read-only 4-field view query with as-of-day "
    "semantics (a view never sees the future) and 0 state writes across "
    "1000 queries; seeded per-observer-subject-topic noise with bounded "
    "error and a separate interval-width knob; the 3x3 delay model and the "
    "3-class staleness classifier on (proposed) config data; two anchors "
    "closing 4/4 and 5/5 linked tasks with 0 ground-truth accessors on the "
    "version-stamped surface (KNW_API_VERSION=1). 42 new tests in 10 "
    "suites (sim-core total 308 in 49 files), verify 6-stage green in 3 "
    "consecutive runs, sim-core coverage 90.8 lines / 82.0 branches (gate "
    "80/70). Review P04-RV-9 found and closed TWO real defects (the noise "
    "bounded-error assertion lacked ULP slack — the float64 rounding chain "
    "could false-fire over a 50-year run; delay/timestamp lacked int32 "
    "ceilings — a beyond-2^31 value passed validation then silently "
    "truncated in the Int32Array column) plus one coverage gap (the "
    "empty-store round-trip). P04 now stands at 54/83; the remaining 29 "
    "tasks are the AIC (16) and EVT (13) blocks, which build on KNW's "
    "views.",
    "WBS-035014, WBS-035015, WBS-035016, WBS-035017, WBS-035018, "
    "WBS-035019, WBS-035020, WBS-035021, WBS-035022, WBS-035023, "
    "WBS-035024",
    "P04/KNW: the knowledge schema and view API are now a frozen public "
    "surface (KNW_API_VERSION=1) — AIC (the P24 decision inputs, "
    "WBS-034037) and EVT (the observer-relative news filter, WBS-036027) "
    "code against the view query and the no-leak invariant; the "
    "domain-chunk registration template (save/domains/) is the pattern for "
    "all later domain saves (AIC, EVT, and the P06+ domains). P04's "
    "remaining 29 tasks sit on a now-complete KRN+SAV+KNW foundation. The "
    "2 remaining P02 tasks still need the reference Windows machine.",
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
    assert updated == 11, f"expected 11 task rows updated, got {updated}"

    cl = wb["12_CHANGELOG"]
    cl.append(list(CHANGELOG))
    wb.save(WB)
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; CHG-024 appended")


if __name__ == "__main__":
    main()
