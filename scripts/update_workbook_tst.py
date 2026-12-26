#!/usr/bin/env python3
"""Record TST wave (WBS-006021..006039) in the roadmap workbook:
- 19 tasks -> COMPLETED & VERIFIED with per-task evidence, review for H-risk
- changelog CHG-014 row
Run from game-v2/: python3 ../../scripts/update_workbook_tst.py (or in place)
"""
import openpyxl

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
wb = openpyxl.load_workbook(PATH)
ws = wb["02_WBS_MASTER"]
hdr = [str(c.value).split("\n")[0].strip() if c.value else "" for c in ws[1]]
idx = {h: i + 1 for i, h in enumerate(hdr)}  # 1-based col numbers

DONE_STATUS = "☑ COMPLETED & VERIFIED"

EVIDENCE = {
    "WBS-006021": "TC-0001 green in repo suite (76 tests): same seed -> identical 1000-value sequence 3/3 runs (0 differences); seed line in test output; 0 Math.random in package (LINT-DET-RAND fires on seeded fixture, lint-rule-check.json); mulberry32 + FNV-1a, frozen DEFAULT_TEST_SEED=20261226.",
    "WBS-006022": "TC-0002 green: base config is the repo-wide runner (16 test files, one seed line per file via the seed reporter, 0 missing); testTimeout=30s; FARMANDEH_TEST_SEED env override validated (valid/invalid). vitest 5.1.2 + fast-check 5.0.1 + @vitest/coverage-v8 5.1.2 exact-pinned at root (check-workspace 12 members PASS).",
    "WBS-006023": "TC-0003 green: 10 valid fixtures accepted + 10 malformed rejected, each with the named code (MISSING_FIELD/UNKNOWN_FIELD/WRONG_TYPE); 2000 seeded mutations all classified, 0 silently mutated; strict schema - an unknown field never loads.",
    "WBS-006024": "TC-0004 green: duplicate ids rejected in 20/20 cases (0 accepted); version stamp mandatory X.Y.Z (0 entries without); 1000-random-registry property green (seeded 20261226, awaited per fast-check 5 promise API).",
    "WBS-006025": "TC-0005 green: 10000 random key orders -> identical hash (0 mismatches); 1000/1000 single-field mutations change the hash; first-difference path exact (provinces.Tehran.population style); non-serialisable values rejected loudly. KRN boundary: test hasher only, sim never imports it (MONO-E).",
    "WBS-006026": "TC-0006 green: unapproved golden update rejected 10/10 (named UnapprovedGoldenUpdateError: no approval / empty reviewer / wrong diffHash / malformed); accepted update stores reviewerId + diffHash record and logs the LG line.",
    "WBS-006027": "TC-0007 green: 5/5 injected failures log seed BEFORE the run and report the shrunk counterexample + numShrinks; default 1000 cases; [10,100000] bounds enforced synchronously. fast-check 5 adaptation: promise-based assert + capture plugin (noDefaultPlugins/noGlobalPlugins), config errors stay sync.",
    "WBS-006028": "TC-0008 green: registry loads 8/8 TST.003 family stubs (owner + cadence, idempotent); duplicate invariant names rejected 5/5; 0 invariants without owner; unknown family/cadence rejected.",
    "WBS-006029": "TC-0009 green: injector produces 10 defect variants and the attached test detects 10/10 (0 escapes); unmodified pipeline passes 10/10; defects deterministic. Isolation: test-utils is a dev-only leaf - MONO-E01..E117 forbid every product package from importing it.",
    "WBS-006030": "build/ci/test-fast.yml + scripts/run-fast-tests.mjs (+ unit-test-fast.mjs proof): 10/10 injected red suites fail the stage (exit 1, 0 ignored); green suite passes; budget breach fails the stage even when green (BUDGET BREACH path); run record tests/artifacts/fast-test-run.json; CI job 'fast-test' wired in ci.yml; verify fast-test stage green.",
    "WBS-006031": "build/ci/coverage.config.json + scripts/coverage-gate.mjs + run-coverage.mjs (+ unit-coverage-gate.mjs): line and branch percentage per package always reported; sim-core gate 80/70 (proposed); injected low-coverage sample fails 1/1 (6 gate cases green, coverage-gate-check.json); real run: test-utils 94.4/80.2, tools 94-100%, empty shells skipped; CI job 'coverage' wired.",
    "WBS-006032": "TC-0011 green: 5-rerun classification marks mixed results flaky (1/1 synthetic case); always-fail is NOT flaky; 10/10 quarantine entries carry owner + bugId + expiry (0 without); deterministic classes (C-REPLAY..C-SAVE) never quarantined per AUTO-050; horizon <= 5 working days; nightly policy rate 2%/50 implemented.",
    "WBS-006033": "TC-0012 green: manifest verification passes 20/20 clean bundles; tampered file detected 1/1 (named hash-mismatch, 0 undetected) + seeded 2000-case property (ANY change to ANY file breaks verification); manifest self-hash catches manifest edits; evidence codes within the frozen 14, one line per code.",
    "WBS-006034": "TC-0013 green: 30/30 sample tasks emit one checklist line per evidence code (0 missing); literal snapshots match exactly; generator never sets ticks (only '- [ ]'); unknown codes and code-less fields rejected by name.",
    "WBS-006035": "TC-0014 green: 10/10 seeded missing-tag cases FAIL; 10/10 linked cases pass (0 misclassified); the three recorded exception categories (doc-only/visual/deprecated) pass visibly with reason+approver; broken exception records are named failures.",
    "WBS-006036": ".github/ISSUE_TEMPLATE/bug.yml + .github/labels.yml: required fields for repro steps, evidence codes (frozen 14) and fixed-by regression test id (convention regression/<BUG-ID>-<slug>); 4 severity labels (S1..S4) + 6 state labels (new/triaged/fixing/awaiting retest/closed/reopened) exactly matching TST#bug-workflow.",
    "WBS-006037": "TC-0015 green: 50/50 sample metadata files listed with id, layer, evidence code and requirement id (0 missing fields); malformed headers reported as named problems (8 kinds), never silently skipped; duplicate TC ids rejected; anti-drift: all 16 real repo test files carry complete @tst-* headers.",
    "WBS-006038": "TC-0010 green: 3/3 measurement types per sample (measured op, memory MB, wall time); 8-hook TST.013 catalogue with fixed units; 1000-call overhead microbenchmark 1.12% median-of-5 + warm-up, under the 5% proposed budget (tests/artifacts/perf-hooks-bench.json); memory re-read at cadence 16 (per-call read measured 6.9% overhead - over budget); PB benchmark skips under coverage instrumentation by design.",
    "WBS-006039": "TC-0016 green: runtime export snapshot matches FROZEN_TEST_API exactly (67 names: 0 unexported helpers, 0 silent additions); 29 frozen type exports imported by name so tsc fails on any rename/removal; one representative per TST.021-038 module verified present. Frozen contract documented in index.ts; changes need a CHG record.",
}

REVIEW = {
    "WBS-006025": "P03-RV-3 PASS: canonicalisation independently re-derived (recursive key sort, arrays ordered, bigint->string, NaN/undefined/symbol/function rejected); boundary to KRN state-hash documented and machine-enforced (depcruise leaf rule).",
    "WBS-006029": "P03-RV-3 PASS: injector isolation verified structurally - 117 forbidden edges include every product->test-utils edge, so no injected variant can reach the sim build; variants reviewed one by one (all structural, zero randomness).",
    "WBS-006033": "P03-RV-3 PASS: tamper detection reviewed against truncation (byte length), edit (sha256), manifest forgery (self-hash), smuggling (unlisted files) and code drift (frozen 14); each path has a named problem kind and a test.",
    "WBS-006039": "P03-RV-3 PASS: API surface reviewed against TST.021-038 module list; value snapshot + type-import + representative checks give three independent drift detectors; changes now require a CHG record.",
}

PROBLEMS = {
    "WBS-006022": "fast-check 5.0.1 removed fc.check and made assert promise-based - wrapper rewritten on the capture-plugin API; two fixtures tests were calling fc.assert un-awaited (vacuous-pass hole) - now awaited; vitest 5 moved the timeout option to testTimeout and coverage config under test.coverage.",
    "WBS-006030": "run-fast-tests needed absolute-config path handling for the proof harness; the 10/10 red proof runs throwaway suites inside node_modules/.tmp-fast-check (gitignored, root-anchored configs).",
    "WBS-006031": "@types/node was missing from the pinned stack (tests legitimately use node:fs/crypto) - added exact 24.19.5, enabled ONLY in the 5 dev-only leaf tsconfigs (sim side keeps types:[]); coverage summary paths are absolute - gate normalises via root strip + longest-member match.",
    "WBS-006038": "per-call process.memoryUsage() measured 2.9us and, next to an inlined workload, deoptimised the wrapped path to 6.9% overhead (over the 5% budget) - fixed by memory sampling at cadence 16 (1.12%) documented in the module header; microbenchmark skips under coverage instrumentation (it would time the instrumenter).",
}

targets = [f"WBS-0060{n:02d}" for n in range(21, 40)]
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
assert updated == 19, f"expected 19 rows updated, got {updated}"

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
    "v1.5",
    "Wave completion",
    "P03/TST wave complete (WBS-006021..006039, 19 tasks COMPLETED & VERIFIED): test-utils frozen API (seeded PRNG, fixture loader + registry, canonical state hash, golden workflow, property wrapper on fast-check 5, invariant registry 8 families, mutation injector 10 variants, perf hooks) + 4 dev-only tool packages (flaky detection + quarantine, evidence bundle + checklist, regression linkage, test catalogue) + fast-test CI stage with 10-min budget + coverage stage with sim-core 80/70 gate (proposed) + bug template with 4 severity/6 state labels. Workspace 12 members, depcruise 117 edges, verify 6 stages green (76 tests + 6 gate cases + 10/10 red-proof). Independent review P03-RV-3 (4 PASS on risk-H items). ADR-0002 amendment recorded in pnpm-workspace + check-workspace + depcruise comments.",
    "WBS-006021..WBS-006039",
    "Test harness foundations, CI test pipeline, evidence and triage tooling (P03 remaining TST scope); unblocks WBS-001048/001057 dependents and the P04 domain test wave.",
    "Claude (autonomous, changeable)",
    "Applied",
])

wb.save(PATH)
print(f"workbook updated: {updated} tasks -> {DONE_STATUS}; changelog {new_id} appended")
