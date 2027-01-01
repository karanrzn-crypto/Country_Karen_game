#!/usr/bin/env node
/**
 * scripts/check-workspace.mjs — structural test for the pnpm monorepo
 * scaffold (WBS-001056 acceptance; amended WBS-006021..006039 and by the
 * P05 wave 1 ADR-0002 amendment 2026-12-28):
 *   1. pnpm-workspace.yaml lists EXACTLY the 13 members of ADR-0002
 *      (7 product/scaffold members + 5 P03/TST dev-only leaf members +
 *      the sim-data/geo data package);
 *   2. every member has package.json and a tsconfig.json extending the base;
 *   3. member-to-member dependencies are workspace:* links and match the
 *      ADR-0002 allowed-direction matrix (zero forbidden edges, zero cycles);
 *   4. root dependencies are within the pinned stack set (ADR-0001 tools +
 *      the P02 spike libraries recorded by WBS-038038 + the P03/TST test
 *      toolchain recorded by WBS-006022); member shells carry
 *      no external dependencies at all;
 *   5. every version everywhere is exact — no ^ ~ > < ranges (CS-12).
 * Exit 0 = structure OK; 1 = violations; 2 = usage error.
 */
import { readFileSync, existsSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;

// ---- 1. workspace file ------------------------------------------------
const ws = readFileSync(ROOT + "pnpm-workspace.yaml", "utf8");
const members = [...ws.matchAll(/^\s+-\s+((?:apps|packages)\/[a-z-]+(?:\/[a-z-]+)*)\s*$/gm)].map((m) => m[1]);
const EXPECTED = [
  "apps/desktop", "packages/contracts", "packages/sim-core", "packages/render-map",
  "packages/ui", "packages/data-scenario", "packages/tools/perf",
  // P03/TST dev-only leaf members (ADR-0002 amendment, WBS-006021..006039)
  "packages/test-utils", "packages/tools/flaky", "packages/tools/evidence",
  "packages/tools/regression", "packages/tools/catalog",
  // P05 wave 1 (ADR-0002 amendment 2026-12-28): the geo data package
  "packages/sim-data/geo",
  // P05 wave 7 (ADR-0002 amendment 2026-12-29): the geo diagnostics tool
  "packages/tools/geo",
];
const errors = [];
if (members.length !== 14) errors.push(`workspace lists ${members.length} packages, expected exactly 14`);
for (const m of EXPECTED) if (!members.includes(m)) errors.push(`workspace missing member ${m}`);
for (const m of members) if (!EXPECTED.includes(m)) errors.push(`workspace has unexpected member ${m}`);

// ---- 2. shells --------------------------------------------------------
for (const m of members) {
  if (!existsSync(ROOT + m + "/package.json")) errors.push(`${m}: no package.json`);
  if (!existsSync(ROOT + m + "/tsconfig.json")) errors.push(`${m}: no tsconfig.json`);
  else {
    const ts = JSON.parse(readFileSync(ROOT + m + "/tsconfig.json", "utf8"));
    if (!/tsconfig\.base\.json$/.test(ts.extends ?? "")) errors.push(`${m}: tsconfig does not extend the base`);
  }
}

// ---- 3. dependency directions (ADR-0002 matrix) -----------------------
const ALLOWED = {
  "@farmandeh/contracts": [],
  "@farmandeh/sim-core": ["@farmandeh/contracts", "@farmandeh/geo"],
  "@farmandeh/render-map": ["@farmandeh/contracts"],
  "@farmandeh/ui": ["@farmandeh/contracts", "@farmandeh/render-map"],
  "@farmandeh/data-scenario": ["@farmandeh/contracts"],
  "@farmandeh/perf": ["@farmandeh/contracts", "@farmandeh/sim-core", "@farmandeh/render-map", "@farmandeh/ui", "@farmandeh/geo"],
  "@farmandeh/desktop": ["@farmandeh/contracts", "@farmandeh/sim-core", "@farmandeh/render-map", "@farmandeh/ui", "@farmandeh/data-scenario", "@farmandeh/perf", "@farmandeh/geo"],
  // P03/TST dev-only leaves: allowed to import nothing (test code only —
  // product packages must never depend on them, ADR-0002 amendment).
  "@farmandeh/test-utils": [],
  "@farmandeh/flaky": [],
  "@farmandeh/evidence": [],
  "@farmandeh/regression": [],
  "@farmandeh/catalog": [],
  // P05 wave 1 (ADR-0002 amendment 2026-12-28): the geo data package is a
  // LEAF (zero workspace deps); readable by sim-core (INF spatial service),
  // the perf harness and the desktop app.
  "@farmandeh/geo": [],
  // P05 wave 7 (ADR-0002 amendment 2026-12-29): the dev-only geo
  // diagnostics tool reads exactly ONE product package — @farmandeh/geo
  // (WBS-008041); nothing ever imports the tool itself.
  "@farmandeh/geotools": ["@farmandeh/geo"],
};
const RANGE = /[\^~><]| \*$/;

for (const m of members) {
  const pkg = JSON.parse(readFileSync(ROOT + m + "/package.json", "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const [name, ver] of Object.entries(deps)) {
    if (ver !== "workspace:*") {
      errors.push(`${m}: non-workspace dependency ${name}@${ver} (empty shells carry no external deps)`);
      continue;
    }
    if (!(ALLOWED[pkg.name] ?? []).includes(name)) {
      errors.push(`${m}: forbidden dependency edge ${pkg.name} -> ${name} (ADR-0002 matrix)`);
    }
  }
}

// ---- 4+5. root deps within pinned stack, exact versions ---------------
const root = JSON.parse(readFileSync(ROOT + "package.json", "utf8"));
const PINNED_RUNTIME = new Set(["earcut", "lightweight-charts", "maplibre-gl", "pixi.js", "react", "react-dom", "uplot", "zustand"]); // WBS-038038 decision set (react-dom = same-version React companion used by the shell spike)
const PINNED_TOOLS = new Set([
  // ADR-0001 tool baseline
  "@eslint/js", "dependency-cruiser", "esbuild", "eslint", "typescript",
  // ESLint toolchain (WBS-001044): babel-based TS parser for lint + Node
  // globals table. typescript-eslint is NOT installable here: 8.77.0 peers
  // typescript <6.1.0 while ADR-0001 pins 7.1.2 (would break MONO-002).
  "@babel/core", "@babel/eslint-parser", "globals",
  // P03/TST test toolchain (WBS-006022): Vitest runner + fast-check
  // property engine + the v8 coverage provider, all exact-pinned.
  // @types/node (WBS-006039 type-check stage): the test toolchain's own
  // type surface — test code legitimately uses node:fs/node:crypto/process;
  // enabled ONLY in the dev-only leaf packages' tsconfigs, never in
  // sim-core/contracts/data-scenario (the sim keeps types: []).
  "vitest", "fast-check", "@vitest/coverage-v8", "@types/node",
  // P05 wave 19 (WBS-038039): the type companions of the PINNED_RUNTIME
  // react/react-dom (the same-version DefinitelyTyped surface the React
  // shell's .tsx sources type-check against; react ships no bundled types).
  // Same rule as @types/node: enabled ONLY where the runtime dep is
  // consumed — packages/ui and apps/desktop tsconfigs, never in the sim
  // packages (sim-core/contracts/data-scenario keep types: []).
  "@types/react", "@types/react-dom",
]);
for (const [name, ver] of Object.entries({ ...root.dependencies, ...root.devDependencies })) {
  if (RANGE.test(ver)) errors.push(`root: floating version range ${name}@${ver} (CS-12)`);
  // Workspace links of repo members are NOT external dependencies — they
  // carry no version discipline (the link is exact by construction) and no
  // ADR-0002 edge (the root is not a product member; direction rules apply
  // to the 12 member packages above). Shared dev tooling like
  // @farmandeh/test-utils (P04 wave 1: domain tests consume the frozen test
  // API from the root link) is therefore exempt from the pinned stacks.
  if (name.startsWith("@farmandeh/") && ver === "workspace:*") continue;
  if (!PINNED_RUNTIME.has(name) && !PINNED_TOOLS.has(name)) {
    errors.push(`root: dependency ${name} outside the pinned stack lists (ADR-0001 / WBS-038038)`);
  }
}

// ---- report -----------------------------------------------------------
console.log(`workspace check: ${members.length} members, ${Object.keys(ALLOWED).length} in matrix`);
if (errors.length) {
  console.error(`WORKSPACE VIOLATIONS: ${errors.length}`);
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}
console.log("workspace check: structure OK — PASS (14 members, matrix-clean, deps within pinned stack, exact versions only)");
