#!/usr/bin/env node
/**
 * scripts/verify.mjs — developer verify script (WBS-001046).
 *
 * Runs ALL local checks in one fixed order; first failing stage aborts with
 * a non-zero exit. CI reuses this script (WBS-001047+) without adding extra
 * checks here.
 *
 *   1. type-check  — tsc --noEmit over all 7 workspace packages (strict base)
 *   2. lint        — eslint over the product tree (fixtures/spikes excluded)
 *   3. boundary    — dependency-cruiser MONO-E01..E27 over package src dirs
 *   4. unit        — repo unit suite (lint-rule fixtures, boundary fixtures,
 *                    workspace structure, doc links, scripts/unit-*.mjs)
 *
 * Usage: node scripts/verify.mjs   (or: pnpm verify)
 * Exit 0 = all stages green; non-zero = first failing stage's exit code.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const BIN = (name) => join(ROOT, "node_modules", ".bin", name);

const PACKAGES = [
  "apps/desktop", "packages/contracts", "packages/sim-core", "packages/render-map",
  "packages/ui", "packages/data-scenario", "packages/tools/perf",
];

const UNIT_SCRIPTS = [
  "scripts/test-lint-rules.mjs",
  "scripts/test-boundary-rules.mjs",
  "scripts/check-workspace.mjs",
  "scripts/check-docs-links.mjs",
  ...readdirSync(join(ROOT, "scripts"))
    .filter((f) => f.startsWith("unit-") && f.endsWith(".mjs"))
    .map((f) => "scripts/" + f),
];

function runStage(name, commands) {
  console.log(`\n=== verify: ${name} ===`);
  for (const cmd of commands) {
    const r = spawnSync(cmd.bin, cmd.args, { cwd: ROOT, stdio: "inherit", shell: false, env: process.env });
    if (r.status !== 0) {
      console.error(`verify: stage "${name}" FAILED (exit ${r.status}) — stopping (fixed stage order)`);
      process.exit(r.status ?? 1);
    }
  }
  console.log(`=== verify: ${name} OK ===`);
}

// 1. type-check (fixed order: leaves first — contracts, then dependents)
runStage("type-check", PACKAGES.map((p) => ({ bin: BIN("tsc"), args: ["-p", p] })));

// 2. lint
runStage("lint", [{ bin: BIN("eslint"), args: ["."] }]);

// 3. boundary rules (product code only; fixtures are the rule-test suite's own inputs)
runStage("boundary", [{
  bin: BIN("depcruise"),
  args: [
    ...PACKAGES.map((p) => `${p}/src/**/*.ts`),
    "--config", ".dependency-cruiser.cjs",
  ],
}]);

// 4. unit tests
const missingUnits = UNIT_SCRIPTS.filter((s) => !existsSync(join(ROOT, s)));
if (missingUnits.length) {
  console.error(`verify: unit stage misconfigured — missing scripts: ${missingUnits.join(", ")}`);
  process.exit(2);
}
runStage("unit", UNIT_SCRIPTS.map((s) => ({ bin: process.execPath, args: [s] })));

console.log("\nverify: ALL 4 STAGES GREEN (type-check, lint, boundary, unit)");
process.exit(0);
