#!/usr/bin/env python3
"""One-off ledger update for P04 wave 11 (CHG-026) — the AIC
observation/commands block: WBS-034036..034042 (7 tasks) -> COMPLETED &
VERIFIED, with evidence, review verdicts (P04-RV-11) and the changelog
row. Consistent with the CHG-015..025 practice."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-034036": (
        "TC-0079 green in repo suite (6 tests, tests/ai/actor-streams.test."
        "ts) + src/ai/rng/actorStreams.ts: ONE seeded Philox stream per "
        "actor derived from the world seed through the kernel's level-2 "
        "formula createSystemStream(worldSeed, 'AIC').entityStream("
        "'actor', actorId) — the spec's KRN.derive(worldSeed, 'AIC', "
        "actorId); the derivation choices (system code 'AIC' from the "
        "40-code registry, entity tag 'actor') are AIC-owned and frozen by "
        "the reproducibility test; streamFor is a PURE derivation (no "
        "hidden module state — the host owns progressive state via "
        "getState/fromState, KRN#PRNG rule 3); actor ids outside u32 "
        "reject with a named error. Acceptance locked: same seed + actor "
        "-> identical first 1000 draws in 20 of 20 runs; 64 actors x 256 "
        "words share ZERO u64 words; two sources from one seed derive "
        "identical streams; 0 unseeded-random uses in ai/ (the TC-0083 "
        "lint sweep over the whole src/ai tree — 0 errors).",
        "P04-RV-11 PASS: the derivation was cross-checked against the "
        "kernel API directly (64 draws bit-equal to createSystemStream."
        "entityStream) so the AIC wrapper cannot drift from KRN.",
        "",
    ),
    "WBS-034037": (
        "TC-0080 green in repo suite (5 tests, tests/ai/observe-adapter."
        "ts) + src/ai/observe/adapter.ts: the ONE observation adapter "
        "between AI hooks and the world — a strict 4-field request shape "
        "(observerId/subjectId/topicCode/asOfDay; boundary takes unknown "
        "like the bus's schedule, the precedent for foreign hook code) "
        "delegating purely to queryKnowledgeView through the KNW public "
        "API anchor; the adapter adds NO information rules of its own "
        "(KNW owns visibility/staleness). Acceptance locked: accepted "
        "requests return EXACTLY the KNW view result (the frozen 4-field "
        "contract or the L0 {known:false} class, deep-equal to "
        "queryKnowledgeView); 100% of 25 forbidden-field requests reject "
        "with named AIC-OBSERVE-* codes (8 escape-hatch extras incl. "
        "truth/raw/store, 4 missing, 4 wrong types, 3 non-objects, 2 "
        "out-of-u32, 4 combined); ZERO world-state handles (exactly one "
        "own member 'view', plain Object.prototype, no property equals "
        "the store/config); read-only sweep of 200 queries leaves every "
        "store row bit-identical.",
        "P04-RV-11 PASS: the surface audit was corrected during review — "
        "an object literal keeps Object.prototype, so the audit asserts "
        "exactly one own member + the plain prototype instead of walking "
        "prototype method names.",
        "",
    ),
    "WBS-034038": (
        "TC-0081 green in repo suite (6 tests, tests/ai/commands-submit."
        "ts) + src/ai/commands/submit.ts: AI command submission through "
        "the ONE Command Bus — the 9-field draft (the 10-field envelope "
        "minus issuerKind) with the issuerKind='AI' stamp UNFORGEABLE (a "
        "draft carrying it rejects with AIC-SUBMIT-ISSUER-KIND before the "
        "bus is touched; player/script forgery included), delegating to "
        "bus.schedule — the scheduled path the player uses; value checks "
        "stay with the bus's single validator (one catalogue, one "
        "pipeline, no AI-only types anywhere in the registration API). "
        "Acceptance locked: 30 paired fixtures (3 hook sets x 10 "
        "scenarios: valid/priority/targets/payload/causeRef/day-order/"
        "issuer variants) run AI and player through IDENTICAL boundary "
        "outcomes and IDENTICAL applyDue result records (status/stage/"
        "code/effectiveness/explanationRef/rescheduledDay); the "
        "unregistered-type case produces DEEP-EQUAL full result records "
        "for both issuers (R-SCHEMA-TYPE at pipeline stage 1); the "
        "bounded queue (R-QUEUE-FULL) and the unique commandId "
        "(R-SCHEMA-FIELD) treat both issuers identically; causeRef "
        "defaults to ''.",
        "P04-RV-11 PASS after one correction: the unregistered-type "
        "rejection is PIPELINE stage 1 (applyDue), not the schedule "
        "boundary — the paired fixture was upgraded to deep-compare the "
        "full result records, a stronger identity than code equality.",
        "",
    ),
    "WBS-034039": (
        "TC-0082 green in repo suite (7 tests, tests/ai/api-queries.test."
        "ts) + src/ai/api/queries.ts: the observer-filtered query API — "
        "4 read-only total functions (queryCurrentGoal, queryGoalHistory, "
        "queryLastDecision, queryTopFactors) over AicStateTables; goal "
        "episodes carry no hidden fields (the announced/inferable "
        "strategic direction, explanation factor 8), the decision/factor "
        "views return the player-summary explanation level (3 top factors "
        "+ remainder + 2..4 examined alternatives); pathology flags are a "
        "read-only UI view (AIC#UI); the closed hidden-intel table "
        "AIC_HIDDEN_INTEL_FIELDS (raw personality, learning accumulators, "
        "raw pressure channels, the review-scheduling counters) reaches "
        "ONLY the owner branch of queryCurrentGoal; history sorts by "
        "(fromDay asc, goalId asc) — ties break by the smaller id "
        "(AIC#Determinism rule 2). Acceptance locked: 0 queries return "
        "hidden-intel fields for a non-owner observer in 20 tests (4 "
        "functions x 5 scenarios, key-absence on the serialised results + "
        "visibility='public' + internals=null); the owner gets the "
        "internals block with the identical public payload; unknown "
        "actors and malformed ids answer the total unknown-actor status; "
        "a goal-less actor reports goalEpisode null and a decision-less "
        "actor the no-decision status — never invented data.",
        "P04-RV-11 PASS: the owner/public comparison strips exactly the "
        "two designed differences (internals + the visibility marker) — "
        "everything else is deep-equal.",
        "",
    ),
    "WBS-034040": (
        "TC-0083 green in repo suite (4 tests, tests/ai/no-world-read."
        "test.ts) + eslint-rules/no-world-read-in-ai.mjs wired into "
        "eslint.config.js (scoped to packages/sim-core/src/ai/** plus "
        "the fixture scope) and eslint-rules/index.mjs: the static rule "
        "rejecting world-state imports from the ai package — banned "
        "families: kernel/soa, kernel/registry (EntityStore; the pure "
        "id/index utilities StableIdAllocator/DenseIndexRegistry stay "
        "importable BY NAME — the AI's own table engine builds on them, "
        "WBS-034027), kernel/ledger/**, kernel/modifiers/**, "
        "kernel/views/**, kernel/api(/**) (its queries group hands out "
        "raw store rows/ledger balances), knowledge/store; the custom "
        "rule catches EVERY import form — named, default, namespace, "
        "side-effect and re-exports (export {...} from / export * from). "
        "5 seeded mutation fixtures (one family each) under packages/"
        "sim-core/fixtures/lint/. Acceptance locked: the rule fails 100% "
        "of the 5 seeded forbidden imports (farmandeh/no-world-read-in-ai "
        "+ LINT-AIC-WORLD-READ tag); 0 violations in the current ai/ tree "
        "(the whole src/ai tree lints clean — also 0 unseeded-random "
        "uses, closing 034036's lint-clean half); the rule runs in the CI "
        "lint stage (the lintText probe under a real src/ai path fires; "
        "the product run is `eslint .` with the fixtures globally "
        "ignored).",
        "P04-RV-11 PASS after one real design finding: the first "
        "implementation used eslint's no-restricted-imports patterns, "
        "but BOTH importNames and allowImportNames leave the "
        "namespace-import hole open (import * as … reaches EntityStore "
        "silently) — replaced with the local farmandeh rule, which also "
        "covers side-effect imports and re-exports. The registry module "
        "cannot be banned wholesale (the wave-10 table engine depends on "
        "its utilities), hence the name allowlist for that one module.",
        "",
    ),
    "WBS-034041": (
        "TC-0084 green in repo suite (4 tests, tests/ai/api-anchor.test."
        "ts) + src/ai/api/index.ts: the AIC.API anchor — the block's ONE "
        "import surface exporting exactly the 4 public groups (rng-streams: "
        "createActorStreamSource + the locked derivation constants; "
        "observation: createObservationAdapter + "
        "validateObservationRequest; commands: aiSubmitCommand + "
        "validateAiCommandDraft + AI_ISSUER_KIND; queries: the 4 query "
        "functions + AIC_HIDDEN_INTEL_FIELDS), the contract stamp "
        "AIC_FRAMEWORK_API_VERSION=1 (separate from the schema block's "
        "AIC_API_VERSION of WBS-034035 and from the plug-in contract's "
        "semver '1.0.0' that arrives with the P24 host) and the anchor "
        "record aicApiAnchor() closing over the 5 upstream tasks with "
        "their group links. Acceptance locked: the anchor reports 5 of 5 "
        "upstream tasks closed and complete=true; every named export is "
        "live; a micro-smoke per group runs end to end; the API suite is "
        "100% green with 0 skipped tests (the 32 new tests of TC-0079.."
        "TC-0084 across the 6 block suites).",
        "P04-RV-11 PASS: the anchor's group->task links mirror the "
        "workbook rows exactly (rng-streams/034036, observation/034037, "
        "commands/034038, queries/034039).",
        "",
    ),
    "WBS-034042": (
        "docs/modules/aic-api.md (the first docs/modules file, following "
        "docs/kernel/README.md's structure): the AIC API module document "
        "with the plug-in contract — the 5 typed hooks table (observe/"
        "propose/score/act/explain with their inputs/outputs and the API "
        "group each consumes), the 4 public API groups table with file "
        "paths and owner tasks, the view rules (the two fairness paths + "
        "the strict 4-field request + the 25/25 escape-hatch rejections), "
        "the command submission rules (the unforgeable issuer stamp, the "
        "30/30 paired-fixture identity, one catalogue), the RNG usage "
        "rules (pure derivation, zero shared words, host-owned state) and "
        "TWO worked examples (a domain act-hook reading a view + rolling "
        "its actor stream + submitting a player-catalogue command with "
        "causeRef; a UI panel querying a foreign country's decision state "
        "through the observer filter). Acceptance locked: the document "
        "covers 5 hooks, 4 API groups and 2 examples; the 7-item block "
        "checklist is 100% checked with 0 open markers; the doc link "
        "checker passes (212 internal references, 0 broken).",
        "P04-RV-11 PASS: every cited path exists (the checker re-ran "
        "green); the examples use only the exported API surface.",
        "",
    ),
}

CHANGELOG = (
    "CHG-026",
    "P04 wave 11 — the AIC observation/commands block (WBS-034036..034042, "
    "7 tasks): the seeded per-actor decision streams on the KRN PRNG "
    "(pure level-2 derivation, 20/20 bit-exact reproducibility, zero "
    "shared words across 64 actors), the observation adapter that reads "
    "ONLY KNW views (strict 4-field boundary, 25/25 escape hatches "
    "rejected, zero world-state handles), the AI command submission "
    "through the ONE Command Bus (issuerKind unforgeable, 30/30 paired "
    "fixtures identical to the player, no AI-only types), the "
    "observer-filtered query API (4 total functions, 0 hidden-intel "
    "fields for non-owners in 20 tests, owner internals block), the "
    "no-world-read lint rule + mutation test (custom farmandeh rule "
    "closing the namespace/side-effect/re-export holes the standard "
    "no-restricted-imports leaves open; 5/5 seeded imports fire, 0 "
    "violations in the tree, live in the CI lint stage) and the AIC.API "
    "anchor + module doc (4 public groups, framework contract version 1, "
    "5-hook plug-in contract, 2 examples). 32 new tests in 6 suites "
    "(TC-0079..TC-0084); verify 6-stage green in 3 consecutive runs; "
    "sim-core coverage 91.0 lines / 83.0 branches (gate 80/70); sim-core "
    "total 390 tests in 64 files. Review P04-RV-11 closed one real "
    "design defect (the namespace-import hole — the standard lint rule "
    "was replaced with the local farmandeh/no-world-read-in-ai rule) and "
    "four bring-up findings (the unregistered-type rejection is pipeline "
    "stage 1 not the schedule boundary — the paired fixture now "
    "deep-compares full result records; the abandoned-episode fixture "
    "must carry the aligned end reason; the adapter surface audit walks "
    "own members, an object literal keeps Object.prototype; the wave-10 "
    "anchor scan forbids even comment mentions of the unseeded-random "
    "global in src/ai). P04 now stands at 70/83; the remaining 13 tasks "
    "are the EVT block (WBS-036019..036031).",
    "WBS-034036, WBS-034037, WBS-034038, WBS-034039, WBS-034040, "
    "WBS-034041, WBS-034042",
    "P04/AIC: the AI framework is now a frozen public surface "
    "(AIC_FRAMEWORK_API_VERSION=1) — the P24 domain AI modules "
    "(WBS-034047+ plug-in host, DOM.AI) plug into exactly these four "
    "groups, and the fairness contract is statically enforced (the "
    "lint rule) on top of the runtime KNW no-leak invariant. The EVT "
    "block (13 tasks, WBS-036019..036031) is the last P04 block; its "
    "event records feed the pressure channels and the reactive "
    "replanning triggers. The 2 remaining P02 tasks still need the "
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
    assert updated == 7, f"expected 7 task rows updated, got {updated}"

    cl = wb["12_CHANGELOG"]
    cl.append(list(CHANGELOG))
    wb.save(WB)
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; CHG-026 appended")


if __name__ == "__main__":
    main()
