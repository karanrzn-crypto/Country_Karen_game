/**
 * .dependency-cruiser.cjs — package boundary rules (WBS-001045;
 * amended WBS-006021..006039, then by the P05 wave 1 ADR-0002 amendment
 * of 2026-12-28).
 *
 * Rule set = EXACTLY the 163 forbidden edges of the ADR-0002 dependency
 * matrix (14 members -> 182 ordered pairs - 19 allowed = 163 forbidden; see
 * scripts/test-boundary-rules.mjs for the fixture suite: 5 violations +
 * 4 clean cases). One rule per forbidden edge, named MONO-E01..E163.
 * The 5 P03/TST dev-only members (test-utils, tools/flaky, tools/evidence,
 * tools/regression, tools/catalog) are leaves with zero allowed workspace
 * edges: product packages can never import them, which is what keeps
 * test-only helpers (seeded PRNG, mutation injector, golden workflow) out
 * of the shipped sim build (WBS-006029 isolation requirement). The 13th
 * member sim-data/geo (@farmandeh/geo) is a data leaf readable only by
 * sim-core, tools/perf and apps/desktop.
 *
 * Main product run (scripts/verify.mjs boundary stage):
 *   depcruise <13 package src dirs> --config .dependency-cruiser.cjs
 * Fixture run (scripts/test-boundary-rules.mjs):
 *   depcruise packages/ui/fixtures/boundary packages/render-map/fixtures/boundary
 *             --config .dependency-cruiser.cjs   (expects the 3 seeded edges)
 *
 * Generated from the matrix: contracts -> none | sim-core -> contracts, geo |
 * render-map -> contracts | ui -> contracts, render-map | data-scenario ->
 * contracts | perf -> contracts, sim-core, render-map, ui, geo | desktop ->
 * all | test-utils/flaky/evidence/regression/catalog -> none (dev-only
 * leaves) | geo -> none (data leaf) | geotools -> geo (dev-only tool).
 */
const P = {
  contracts: "^packages/contracts",
  "sim-core": "^packages/sim-core",
  "render-map": "^packages/render-map",
  ui: "^packages/ui",
  "data-scenario": "^packages/data-scenario",
  perf: "^packages/tools/perf",
  desktop: "^apps/desktop",
  "test-utils": "^packages/test-utils",
  flaky: "^packages/tools/flaky",
  evidence: "^packages/tools/evidence",
  regression: "^packages/tools/regression",
  catalog: "^packages/tools/catalog",
  geo: "^packages/sim-data/geo",
  geotools: "^packages/tools/geo",
};
const ALLOWED = {
  contracts: [],
  "sim-core": ["contracts", "geo"],
  "render-map": ["contracts"],
  ui: ["contracts", "render-map"],
  "data-scenario": ["contracts"],
  perf: ["contracts", "sim-core", "render-map", "ui", "geo"],
  desktop: ["contracts", "sim-core", "render-map", "ui", "data-scenario", "perf", "geo"],
  "test-utils": [],
  flaky: [],
  evidence: [],
  regression: [],
  catalog: [],
  geo: [],
  // P05 wave 7 (ADR-0002 amendment 2026-12-29): the dev-only geo
  // diagnostics tool reads exactly one product package — geo (WBS-008041).
  geotools: ["geo"],
};

const forbidden = [];
let n = 0;
for (const [from, tos] of Object.entries(ALLOWED)) {
  for (const to of Object.keys(ALLOWED)) {
    if (to === from || tos.includes(to)) continue;
    n++;
    forbidden.push({
      name: `MONO-E${String(n).padStart(2, "0")}`,
      severity: "error",
      comment: `ADR-0002 matrix forbids ${from} -> ${to}`,
      from: { path: P[from] },
      to: { path: P[to] },
    });
  }
}
if (n !== 163) throw new Error(`matrix generation bug: expected 163 forbidden edges, got ${n}`);

module.exports = {
  forbidden,
  options: {
    doNotFollow: { path: "node_modules" },
    // NOTE: no tsConfig option — the shared tsconfig.base.json intentionally
    // has no include/files (each package owns its own), and passing a config
    // without a file list makes dep-cruiser's TS resolver resolve nothing.
    // Default enhanced-resolve handles .ts/.tsx fine for these boundary rules.
  },
};
