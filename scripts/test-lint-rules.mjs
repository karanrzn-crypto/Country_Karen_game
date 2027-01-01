#!/usr/bin/env node
/**
 * scripts/test-lint-rules.mjs — unit test for the ESLint determinism rules
 * (WBS-001044 acceptance: "no-Date and no-Math.random rules fire on 2 seeded
 * violation fixtures; 0 errors on clean fixture"; extended WBS-006021:
 * LINT-DET-RAND also fires inside packages/test-utils; extended
 * WBS-002034: the 5 forbidden constructs each fire on their fixture, 20
 * approved fixtures stay clean, and the sim-core product baseline is
 * 0-error at the M02 milestone).
 *
 * Runs the ESLint Node API over the fixtures with ignore:false (they
 * are globally ignored for the product lint run — they are test inputs) and
 * asserts:
 *   - no-date-violation.fixture.ts            -> >=1 error carrying LINT-DET-DATE
 *   - no-random-violation.fixture.ts          -> >=1 error carrying LINT-DET-RAND
 *   - performance-now-violation.fixture.ts    -> >=1 error carrying LINT-DET-DATE (construct 3)
 *   - map-set-iteration-violation.fixture.ts  -> >=1 error carrying LINT-DET-ORDER (construct 4)
 *   - float-reduction-violation.fixture.ts    -> >=1 error carrying LINT-DET-ORDER (construct 5)
 *   - clean.fixture.ts                        -> 0 errors
 *   - approved-01..20 (the approved patterns) -> 0 errors each (no false positives)
 *   - test-utils-no-random.fixture.ts (WBS-006021) -> >=1 LINT-DET-RAND error
 *   - packages/sim-core/src product baseline  -> 0 errors (WBS-002034 M02 baseline)
 *   Extended WBS-038061: the UIX raw-number rule fires on its violation
 *   fixture (>=4 errors) and stays silent on the approved patterns (0
 *   errors — the formatter call path, labels, placeholders, attribute
 *   containers).
 * Writes the lint run log (JSON) to tests/artifacts/lint-rule-check.json.
 * Exit 0 = rules verified; 1 = assertion failure; 2 = runner crash.
 */
import { ESLint } from "eslint";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const FIXTURE_DIR = join(ROOT, "packages/sim-core/fixtures/lint");
const APPROVED_DIR = join(FIXTURE_DIR, "approved");
const TESTUTILS_FIXTURE = join(ROOT, "packages/test-utils/fixtures/lint/test-utils-no-random.fixture.ts");
const SIM_CORE_SRC = join(ROOT, "packages/sim-core/src");
const UI_FIXTURE_DIR = join(ROOT, "packages/ui/fixtures/lint");

const CASES = [
  // WBS-001044 seeded violations
  { file: join(FIXTURE_DIR, "no-date-violation.fixture.ts"), expectRule: "no-restricted-globals", expectTag: "LINT-DET-DATE", minErrors: 1 },
  { file: join(FIXTURE_DIR, "no-random-violation.fixture.ts"), expectRule: "no-restricted-properties", expectTag: "LINT-DET-RAND", minErrors: 1 },
  { file: join(FIXTURE_DIR, "clean.fixture.ts"), expectRule: null, expectTag: null, minErrors: 0 },
  { file: TESTUTILS_FIXTURE, expectRule: "no-restricted-properties", expectTag: "LINT-DET-RAND", minErrors: 1 },
  // WBS-002034 — the remaining 3 of the 5 forbidden constructs
  { file: join(FIXTURE_DIR, "performance-now-violation.fixture.ts"), expectRule: "no-restricted-globals", expectTag: "LINT-DET-DATE", minErrors: 1 },
  { file: join(FIXTURE_DIR, "map-set-iteration-violation.fixture.ts"), expectRule: "farmandeh/no-unordered-collection-iteration", expectTag: "LINT-DET-ORDER", minErrors: 2 },
  { file: join(FIXTURE_DIR, "float-reduction-violation.fixture.ts"), expectRule: "farmandeh/no-unordered-float-reduction", expectTag: "LINT-DET-ORDER", minErrors: 1 },
  // WBS-038061 — the UIX raw-number rendering ban
  { file: join(UI_FIXTURE_DIR, "raw-number-violation.fixture.tsx"), expectRule: "farmandeh/no-raw-number-rendering", expectTag: "LINT-UIX-RAW-NUMBER", minErrors: 4 },
  { file: join(UI_FIXTURE_DIR, "raw-number-approved.fixture.tsx"), expectRule: null, expectTag: null, minErrors: 0 },
];

try {
  const eslint = new ESLint({ cwd: ROOT, ignore: false });
  const log = { ranAt: new Date().toISOString(), cases: [], baseline: null };
  let failures = 0;

  const lintErrors = async (file) => {
    const results = await eslint.lintFiles([file]);
    return (results[0]?.messages ?? []).filter((m) => m.severity === 2);
  };

  for (const c of CASES) {
    const errors = await lintErrors(c.file);
    const tagged = c.expectTag ? errors.filter((m) => String(m.message).includes(c.expectTag)) : [];
    const ok = errors.length >= c.minErrors
      && (c.expectRule === null
        ? errors.length === 0
        : tagged.length >= 1 && errors.some((m) => m.ruleId === c.expectRule));
    if (!ok) failures++;
    log.cases.push({
      file: c.file.replace(ROOT + "/", ""), ok,
      errorCount: errors.length,
      rules: errors.map((m) => m.ruleId),
      messages: errors.map((m) => `${m.ruleId}: ${m.message.split(" ").slice(0, 8).join(" ")}...`),
    });
    console.log(`${ok ? "PASS" : "FAIL"} ${c.file.replace(ROOT + "/", "")}: ${errors.length} error(s)${c.expectTag ? ` [${c.expectTag} fired: ${tagged.length >= 1}]` : " (expected clean)"}`);
  }

  // WBS-002034: 20 approved fixtures — 0 false positives
  const approvedFiles = readdirSync(APPROVED_DIR)
    .filter((f) => f.endsWith(".fixture.ts"))
    .sort();
  if (approvedFiles.length !== 20) {
    console.error(`LINT RULE TEST: expected 20 approved fixtures, found ${approvedFiles.length}`);
    failures++;
  }
  for (const f of approvedFiles) {
    const file = join(APPROVED_DIR, f);
    const errors = await lintErrors(file);
    const ok = errors.length === 0;
    if (!ok) failures++;
    log.cases.push({
      file: file.replace(ROOT + "/", ""), ok,
      errorCount: errors.length,
      rules: errors.map((m) => m.ruleId),
      messages: errors.map((m) => `${m.ruleId}: ${m.message.split(" ").slice(0, 8).join(" ")}...`),
    });
    if (!ok || process.env.VERBOSE_LINT) {
      console.log(`${ok ? "PASS" : "FAIL"} ${file.replace(ROOT + "/", "")}: ${errors.length} error(s) (approved pattern)`);
    }
  }

  // WBS-002034: the sim-core product baseline is 0-error at M02
  const srcResults = await eslint.lintFiles([`${SIM_CORE_SRC}/**/*.ts`]);
  const srcErrors = srcResults
    .map((r) => ({ file: r.filePath.replace(ROOT + "/", ""), count: r.errorCount }))
    .filter((r) => r.count > 0);
  const baselineOk = srcErrors.length === 0;
  if (!baselineOk) {
    failures++;
    for (const r of srcErrors) {
      console.log(`FAIL baseline ${r.file}: ${r.count} error(s)`);
    }
  }
  log.baseline = { ok: baselineOk, files: srcResults.length, withErrors: srcErrors };
  console.log(`${baselineOk ? "PASS" : "FAIL"} sim-core src baseline: ${srcResults.length} file(s), ${srcErrors.length} with errors (M02 baseline)`);

  mkdirSync(join(ROOT, "tests/artifacts"), { recursive: true });
  writeFileSync(join(ROOT, "tests/artifacts/lint-rule-check.json"), JSON.stringify(log, null, 2) + "\n");

  if (failures > 0) {
    console.error(`LINT RULE TEST: ${failures} fixture assertion(s) failed`);
    process.exit(1);
  }
  console.log("LINT RULE TEST: 5 seeded violations fire (Date.now, Math.random, performance.now, Map/Set iteration, float reduction) + clean fixture 0 errors + 20/20 approved patterns 0 false positives + sim-core M02 baseline 0 errors + UIX raw-number violation 4+ fires / approved 0 errors (WBS-038061) — PASS");
  process.exit(0);
} catch (e) {
  console.error("LINT RULE TEST CRASHED:", e);
  process.exit(2);
}
