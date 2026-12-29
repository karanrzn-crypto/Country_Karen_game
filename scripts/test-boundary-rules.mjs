#!/usr/bin/env node
/**
 * scripts/test-boundary-rules.mjs — unit test for the dependency-cruiser
 * boundary rules (WBS-001045 acceptance: "3 fixture violations detected;
 * 0 false positives on 2 clean fixtures" and rule count == 117 forbidden
 * edges of the ADR-0002 matrix — 12 members since the P03/TST amendment,
 * WBS-006021..006039; EXTENDED by the P05 wave 1 amendment of 2026-12-28:
 * 13 members -> 138 forbidden edges, fixture suite grown to 4 violations
 * + 3 clean — the two new fixtures validate the sim-data/geo leaf edges;
 * EXTENDED by the P05 wave 7 amendment of 2026-12-29: 14 members ->
 * 163 forbidden edges, fixture suite grown to 5 violations + 4 clean —
 * the two new fixtures validate the tools/geo dev-only member edges).
 *
 * Runs depcruise over the fixture directories (packages/ui/fixtures/boundary,
 * packages/render-map/fixtures/boundary, packages/sim-data/geo/fixtures/boundary
 * and packages/sim-core/fixtures/boundary — 4 seeded violations + 3 clean),
 * parses the JSON report and asserts:
 *   - the .dependency-cruiser.cjs rule set has exactly 163 rules (MONO-E01..E163);
 *   - exactly 5 violations fire, one per seeded fixture, each with a MONO-E* rule;
 *   - neither clean fixture appears in the violations.
 * Writes the run log to tests/artifacts/boundary-rule-check.json.
 * Exit 0 = rules verified; 1 = assertion failure; 2 = runner crash.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const DEPCRUISE = join(ROOT, "node_modules", ".bin", "depcruise");
const CONFIG = join(ROOT, ".dependency-cruiser.cjs");
const FIXTURE_DIRS = [
  "packages/ui/fixtures/boundary/**/*.ts",
  "packages/render-map/fixtures/boundary/**/*.ts",
  "packages/sim-data/geo/fixtures/boundary/**/*.ts",
  "packages/sim-core/fixtures/boundary/**/*.ts",
  "packages/tools/geo/fixtures/boundary/**/*.ts",
];

const EXPECTED_VIOLATIONS = [
  "v-ui-to-simcore.fixture.ts",
  "v-ui-to-data-scenario.fixture.ts",
  "v-rendermap-to-ui.fixture.ts",
  "v-geo-to-simcore.fixture.ts",
  "v-geotools-to-simcore.fixture.ts",
];
const EXPECTED_CLEAN = [
  "c-ui-to-contracts.fixture.ts",
  "c-rendermap-to-contracts.fixture.ts",
  "c-simcore-to-geo.fixture.ts",
  "c-geotools-to-geo.fixture.ts",
];

try {
  // ---- rule count check (matrix-derived, see .dependency-cruiser.cjs) -----
  const cfg = (await import(CONFIG)).default ?? (await import(CONFIG));
  const ruleCount = cfg.forbidden.length;
  const ruleNames = cfg.forbidden.map((r) => r.name);
  const countOk = ruleCount === 163
    && ruleNames[0] === "MONO-E01"
    && ruleNames[ruleNames.length - 1] === "MONO-E163";

  // ---- fixture run (glob args — depcruise does not expand bare dirs) -----
  let raw = "";
  try {
    raw = execFileSync(DEPCRUISE, [...FIXTURE_DIRS, "--config", CONFIG, "--output-type", "json"], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (e) {
    // depcruise exits non-zero when violations are found — the report is on stdout
    raw = e.stdout ?? "";
    if (!raw) throw e;
  }
  const report = JSON.parse(raw);
  const allViolations = (report.summary?.violations ?? []).filter(
    (v) => v.rule?.severity === "error" && String(v.rule?.name ?? "").startsWith("MONO-E"),
  );
  const violations = allViolations.map((v) => ({
    from: String(v.from).replace(/^.*\//, ""),
    to: String(v.to).replace(/^.*\//, ""),
    rule: v.rule.name,
  }));

  const fired = EXPECTED_VIOLATIONS.filter((f) => violations.some((v) => v.from === f));
  const falsePositives = EXPECTED_CLEAN.filter((f) => violations.some((v) => v.from === f));
  const extraViolations = violations.filter((v) => !EXPECTED_VIOLATIONS.includes(v.from));
  const cruised = report.summary?.totalCruised ?? 0;
  const cruisedFiles = (report.modules ?? []).map((m) => String(m.source).replace(/^.*\//, ""));
  const allFixturesCruised = [...EXPECTED_VIOLATIONS, ...EXPECTED_CLEAN].every((f) => cruisedFiles.includes(f));

  const ok = countOk && allFixturesCruised && fired.length === 5 && falsePositives.length === 0 && extraViolations.length === 0;

  const log = {
    ranAt: new Date().toISOString(),
    ruleCount, ruleNames, totalCruised: cruised, allFixturesCruised,
    violations, fired, falsePositives, extraViolations,
    ok,
  };
  mkdirSync(join(ROOT, "tests/artifacts"), { recursive: true });
  writeFileSync(join(ROOT, "tests/artifacts/boundary-rule-check.json"), JSON.stringify(log, null, 2) + "\n");

  console.log(`rule set: ${ruleCount} rules (expected 163) — ${countOk ? "OK" : "FAIL"}`);
  console.log(`modules cruised: ${cruised} (7 fixtures + followed targets); all 7 fixtures present: ${allFixturesCruised}`);
  console.log(`violations fired: ${fired.length}/5 — ${fired.join(", ") || "none"}`);
  console.log(`false positives on clean fixtures: ${falsePositives.length}${falsePositives.length ? " (" + falsePositives.join(", ") + ")" : ""}`);
  console.log(`unexpected extra violations: ${extraViolations.length}`);
  if (!ok) {
    console.error("BOUNDARY RULE TEST FAILED");
    process.exit(1);
  }
  console.log("BOUNDARY RULE TEST: 5/5 violations detected + 4/4 clean fixtures pass — PASS");
  process.exit(0);
} catch (e) {
  console.error("BOUNDARY RULE TEST CRASHED:", e);
  process.exit(2);
}
