#!/usr/bin/env node
/**
 * scripts/test-lint-rules.mjs — unit test for the ESLint determinism rules
 * (WBS-001044 acceptance: "no-Date and no-Math.random rules fire on 2 seeded
 * violation fixtures; 0 errors on clean fixture"; extended WBS-006021:
 * LINT-DET-RAND also fires inside packages/test-utils).
 *
 * Runs the ESLint Node API over the fixtures with ignore:false (they
 * are globally ignored for the product lint run — they are test inputs) and
 * asserts:
 *   - no-date-violation.fixture.ts  -> >=1 error carrying LINT-DET-DATE message
 *   - no-random-violation.fixture.ts -> >=1 error carrying LINT-DET-RAND message
 *   - clean.fixture.ts              -> 0 errors
 *   - test-utils-no-random.fixture.ts (WBS-006021) -> >=1 LINT-DET-RAND error
 * Writes the lint run log (JSON) to tests/artifacts/lint-rule-check.json.
 * Exit 0 = rules verified; 1 = assertion failure; 2 = runner crash.
 */
import { ESLint } from "eslint";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const FIXTURE_DIR = join(ROOT, "packages/sim-core/fixtures/lint");
const TESTUTILS_FIXTURE = join(ROOT, "packages/test-utils/fixtures/lint/test-utils-no-random.fixture.ts");

const CASES = [
  { file: join(FIXTURE_DIR, "no-date-violation.fixture.ts"), expectRule: "no-restricted-globals", expectTag: "LINT-DET-DATE", minErrors: 1 },
  { file: join(FIXTURE_DIR, "no-random-violation.fixture.ts"), expectRule: "no-restricted-properties", expectTag: "LINT-DET-RAND", minErrors: 1 },
  { file: join(FIXTURE_DIR, "clean.fixture.ts"), expectRule: null, expectTag: null, minErrors: 0 },
  { file: TESTUTILS_FIXTURE, expectRule: "no-restricted-properties", expectTag: "LINT-DET-RAND", minErrors: 1 },
];

try {
  const eslint = new ESLint({ cwd: ROOT, ignore: false });
  const log = { ranAt: new Date().toISOString(), cases: [] };
  let failures = 0;

  for (const c of CASES) {
    const results = await eslint.lintFiles([c.file]);
    const errors = results[0]?.messages.filter((m) => m.severity === 2) ?? [];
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

  mkdirSync(join(ROOT, "tests/artifacts"), { recursive: true });
  writeFileSync(join(ROOT, "tests/artifacts/lint-rule-check.json"), JSON.stringify(log, null, 2) + "\n");

  if (failures > 0) {
    console.error(`LINT RULE TEST: ${failures} fixture assertion(s) failed`);
    process.exit(1);
  }
  console.log("LINT RULE TEST: 3 seeded violations fire (2 sim-core + 1 test-utils) + clean fixture 0 errors — PASS");
  process.exit(0);
} catch (e) {
  console.error("LINT RULE TEST CRASHED:", e);
  process.exit(2);
}
