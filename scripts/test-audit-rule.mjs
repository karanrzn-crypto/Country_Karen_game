#!/usr/bin/env node
/**
 * scripts/test-audit-rule.mjs — unit test for the dependency-audit gate
 * (WBS-001052 acceptance: "Step fails on 1 seeded high-severity fixture and
 * passes on clean fixture; threshold equals FND.033 value" — FND.033 is the
 * vulnerability-threshold policy recorded in ADR-0011: high/critical fails).
 *
 *   1. CONFIG CHECK — .github/workflows/security.yml runs the audit with
 *      `--audit-level high` (the ADR-0011 threshold) as a failing step.
 *   2. SEEDED FIXTURE — a temp package pinned to node-serialize@0.0.4
 *      (critical RCE advisory, GHSA-3jfq-g458-7qrw) must make
 *      `pnpm audit --audit-level high` exit non-zero.
 *   3. CLEAN FIXTURE — the repo's own lockfile must pass the same command
 *      (0 production high/critical findings).
 * Writes the log to tests/artifacts/audit-rule-check.json.
 * Exit 0 = gate verified; 1 = failure; 2 = crash.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const FIXTURE = "/tmp/audit-seed-fixture";

function pnpm(args, cwd) {
  return spawnSync("pnpm", args, { cwd, encoding: "utf8", timeout: 180_000, env: process.env });
}

try {
  const log = { ranAt: new Date().toISOString(), checks: [] };
  let failures = 0;
  const check = (name, ok, detail) => { log.checks.push({ name, ok, detail }); if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };

  // ---- 1. workflow config check ------------------------------------------
  const yml = readFileSync(join(ROOT, ".github/workflows/security.yml"), "utf8");
  check("security.yml gates with --audit-level high (ADR-0011/FND.033 threshold)",
    /pnpm audit --audit-level high --prod/.test(yml) && !/audit-level (moderate|low)/.test(yml));

  // ---- 2. seeded high-severity fixture ------------------------------------
  rmSync(FIXTURE, { recursive: true, force: true });
  mkdirSync(FIXTURE, { recursive: true });
  writeFileSync(join(FIXTURE, "package.json"), JSON.stringify({
    name: "audit-seed-fixture", private: true,
    dependencies: { "node-serialize": "0.0.4" }, // known critical advisory
  }, null, 2));
  const install = pnpm(["install", "--ignore-scripts"], FIXTURE);
  check("seeded fixture installs (lockfile created)", install.status === 0, `pnpm install exit ${install.status}`);
  const seeded = pnpm(["audit", "--audit-level", "high"], FIXTURE);
  check("seeded high-severity fixture fails the audit gate",
    seeded.status !== 0 && /critical|high/i.test(seeded.stdout + seeded.stderr),
    `exit ${seeded.status}`);
  rmSync(FIXTURE, { recursive: true, force: true });

  // ---- 3. clean fixture (the repo lockfile) --------------------------------
  const clean = pnpm(["audit", "--audit-level", "high", "--prod"], ROOT);
  check("clean fixture (repo production deps) passes the audit gate", clean.status === 0, `exit ${clean.status}`);

  mkdirSync(join(ROOT, "tests/artifacts"), { recursive: true });
  writeFileSync(join(ROOT, "tests/artifacts/audit-rule-check.json"), JSON.stringify(log, null, 2) + "\n");

  if (failures > 0) { console.error(`AUDIT RULE TEST: ${failures} check(s) failed`); process.exit(1); }
  console.log("AUDIT RULE TEST: threshold configured + seeded fixture fails + clean passes — PASS");
  process.exit(0);
} catch (e) {
  rmSync(FIXTURE, { recursive: true, force: true });
  console.error("AUDIT RULE TEST CRASHED:", e);
  process.exit(2);
}
