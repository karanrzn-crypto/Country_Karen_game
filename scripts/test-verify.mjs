#!/usr/bin/env node
/**
 * scripts/test-verify.mjs — unit test for the developer verify script
 * (WBS-001046 acceptance: "Script runs 4 stages in fixed order; seeded
 * failure in each stage gives non-zero exit; clean run exits 0").
 *
 * For each of the 4 stages it seeds a REAL failure, runs verify.mjs, asserts
 * a non-zero exit, then removes the seed:
 *   type-check — temp .ts file with a genuine type error in packages/contracts/src
 *   lint       — temp .ts file using Math.random() in packages/sim-core/src (LINT-DET-RAND)
 *   boundary   — temp .ts file with a forbidden import (contracts -> ui, MONO-E)
 *   unit       — temp scripts/unit-__seed-fail.mjs exiting 1 (picked up by the unit stage)
 * Finally runs the clean verify and asserts exit 0.
 * Writes the log to tests/artifacts/verify-check.json.
 * Exit 0 = verify semantics proven; 1 = failure; 2 = crash.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const VERIFY = join(ROOT, "scripts/verify.mjs");

const SEEDS = [
  {
    stage: "type-check",
    files: { "packages/contracts/src/__seed_type_fail.ts": "export const seedTypeFail: number = \"not a number\";\n" },
  },
  {
    stage: "lint",
    files: { "packages/sim-core/src/__seed_lint_fail.ts": "export function seedLintFail(): number {\n  return Math.random(); // LINT-DET-RAND violation\n}\n" },
  },
  {
    stage: "boundary",
    files: { "packages/contracts/src/__seed_boundary_fail.ts": "// contracts -> ui is forbidden by ADR-0002 (MONO-E rule); the named import is\n// type-clean so the failure surfaces in the BOUNDARY stage, not type-check\nimport * as seededUiImport from \"../../ui/src/index.ts\";\nexport const seededBoundaryProbe = seededUiImport;\n" },
  },
  {
    stage: "unit",
    files: { "scripts/unit-__seed_fail.mjs": "console.error(\"seeded unit failure (WBS-001046 test)\");\nprocess.exit(1);\n" },
  },
];

function runVerify() {
  const r = spawnSync(process.execPath, [VERIFY], { cwd: ROOT, encoding: "utf8", timeout: 600_000 });
  return { status: r.status, tail: (r.stdout + r.stderr).split("\n").filter(Boolean).slice(-3).join(" | ") };
}

try {
  const log = { ranAt: new Date().toISOString(), seeds: [] };
  let failures = 0;

  for (const seed of SEEDS) {
    for (const [file, content] of Object.entries(seed.files)) {
      writeFileSync(join(ROOT, file), content);
    }
    const r = runVerify();
    const ok = r.status !== 0;
    if (!ok) failures++;
    log.seeds.push({ stage: seed.stage, seededExit: r.status, ok, tail: r.tail });
    console.log(`${ok ? "PASS" : "FAIL"} seeded ${seed.stage} failure -> verify exit ${r.status} (non-zero expected)`);
    for (const file of Object.keys(seed.files)) rmSync(join(ROOT, file));
  }

  // sanity: seeds removed -> clean run
  const clean = runVerify();
  const cleanOk = clean.status === 0;
  if (!cleanOk) failures++;
  log.cleanRun = { status: clean.status, ok: cleanOk, tail: clean.tail };
  console.log(`${cleanOk ? "PASS" : "FAIL"} clean run -> verify exit ${clean.status} (zero expected)`);

  mkdirSync(join(ROOT, "tests/artifacts"), { recursive: true });
  writeFileSync(join(ROOT, "tests/artifacts/verify-check.json"), JSON.stringify(log, null, 2) + "\n");

  if (failures > 0) {
    console.error(`VERIFY SCRIPT TEST: ${failures} assertion(s) failed`);
    process.exit(1);
  }
  console.log("VERIFY SCRIPT TEST: 4/4 seeded failures non-zero + clean run zero — PASS");
  process.exit(0);
} catch (e) {
  // never leave seeds behind on crash
  for (const seed of SEEDS) for (const file of Object.keys(seed.files)) rmSync(join(ROOT, file), { force: true });
  console.error("VERIFY SCRIPT TEST CRASHED:", e);
  process.exit(2);
}
