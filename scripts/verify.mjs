#!/usr/bin/env node
/**
 * scripts/verify.mjs — developer verify script (WBS-001046;
 * stages extended by WBS-006030/WBS-006031).
 *
 * Runs ALL local checks in one fixed order; first failing stage aborts with a
 * non-zero exit. CI reuses this script (WBS-001047+) without adding extra
 * checks here.
 *
 *   1. type-check  — tsc --noEmit over all 13 workspace packages (strict base)
 *   2. lint        — eslint over the product tree (fixtures/spikes excluded)
 *   3. boundary    — dependency-cruiser MONO-E01..E138 over package src dirs
 *   4. unit        — repo unit suite (lint-rule fixtures, boundary fixtures,
 *                    workspace structure, doc links, scripts/unit-*.mjs)
 *   5. fast-test   — Vitest UT+PT suites with the time budget from
 *                    build/ci/test-fast.yml (WBS-006030; any red test fails
 *                    the stage; budget breach fails the stage)
 *   6. coverage    — Vitest coverage run + per-package threshold gate from
 *                    build/ci/coverage.config.json (WBS-006031)
 *
 * Usage: node scripts/verify.mjs [--stages type-check,lint,boundary,unit,fast-test,coverage]
 *   (or: pnpm verify) — no --stages = all 6 in fixed canonical order.
 * CI jobs select a stage subset with --stages (WBS-001047/001048); the
 * canonical order always applies regardless of argument order.
 * Exit 0 = all selected stages green; non-zero = first failing stage's exit.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const BIN = (name) => join(ROOT, "node_modules", ".bin", name);

const CANONICAL_STAGES = ["type-check", "lint", "boundary", "unit", "fast-test", "coverage"];
const stagesIdx = process.argv.indexOf("--stages");
const selected = stagesIdx >= 0
  ? process.argv[stagesIdx + 1].split(",").map((s) => s.trim())
  : CANONICAL_STAGES;
const unknownStages = selected.filter((s) => !CANONICAL_STAGES.includes(s));
if (unknownStages.length) {
  console.error(`verify: unknown stage(s): ${unknownStages.join(", ")} (valid: ${CANONICAL_STAGES.join(", ")})`);
  process.exit(2);
}
// fixed canonical order regardless of the order given on the command line
const STAGES = CANONICAL_STAGES.filter((s) => selected.includes(s));

const PACKAGES = [
  "apps/desktop", "packages/contracts", "packages/sim-core", "packages/render-map",
  "packages/ui", "packages/data-scenario", "packages/tools/perf",
  // P03/TST dev-only members (ADR-0002 amendment, WBS-006021..006039)
  "packages/test-utils", "packages/tools/flaky", "packages/tools/evidence",
  "packages/tools/regression", "packages/tools/catalog",
  // P05 wave 1 (ADR-0002 amendment 2026-12-28): the geo data package
  "packages/sim-data/geo",
  // P05 wave 7 (ADR-0002 amendment 2026-12-29): the geo diagnostics tool
  "packages/tools/geo",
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

const STAGE_SCRIPTS = {
  "fast-test": "scripts/run-fast-tests.mjs",
  "coverage": "scripts/run-coverage.mjs",
};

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

// The six stages in fixed canonical order; each runs only if selected.
if (STAGES.includes("type-check")) {
  // fixed order: leaves first — contracts, then dependents
  runStage("type-check", PACKAGES.map((p) => ({ bin: BIN("tsc"), args: ["-p", p] })));
}

if (STAGES.includes("lint")) {
  runStage("lint", [{ bin: BIN("eslint"), args: ["."] }]);
}

if (STAGES.includes("boundary")) {
  // product code only; fixtures are the rule-test suite's own inputs.
  // P05 wave 19: .tsx sources (the React shell, packages/ui) join the
  // cruise with the same matrix — the file-pattern extension, not a rule
  // change (the ADR-0002 forbidden edges are path-based, format-blind).
  runStage("boundary", [{
    bin: BIN("depcruise"),
    args: [
      ...PACKAGES.map((p) => `${p}/src/**/*.ts`),
      "packages/ui/src/**/*.tsx",
      "--config", ".dependency-cruiser.cjs",
    ],
  }]);
}

if (STAGES.includes("unit")) {
  const missingUnits = UNIT_SCRIPTS.filter((s) => !existsSync(join(ROOT, s)));
  if (missingUnits.length) {
    console.error(`verify: unit stage misconfigured — missing scripts: ${missingUnits.join(", ")}`);
    process.exit(2);
  }
  runStage("unit", UNIT_SCRIPTS.map((s) => ({ bin: process.execPath, args: [s] })));
}

for (const stage of ["fast-test", "coverage"]) {
  if (!STAGES.includes(stage)) continue;
  const script = STAGE_SCRIPTS[stage];
  if (!existsSync(join(ROOT, script))) {
    console.error(`verify: ${stage} stage misconfigured — missing runner: ${script}`);
    process.exit(2);
  }
  runStage(stage, [{ bin: process.execPath, args: [script] }]);
}

console.log(`\nverify: ALL ${STAGES.length} SELECTED STAGE(S) GREEN (${STAGES.join(", ")})`);
process.exit(0);
