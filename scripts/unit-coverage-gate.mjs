#!/usr/bin/env node
/**
 * scripts/unit-coverage-gate.mjs — unit test of the coverage threshold gate
 * (WBS-006031 acceptance: "gate fails on an injected low-coverage sample
 * in 1 of 1 cases").
 *
 * Seeded summaries, all asserted:
 *   1. INJECTED LOW-COVERAGE SAMPLE (the acceptance case): a sim-core
 *      summary at 50% lines / 40% branches against the 80/70 thresholds
 *      -> the gate FAILS (1 of 1, zero false passes);
 *   2. a clean sample at 100/100 -> PASS;
 *   3. a boundary sample exactly at 80/70 -> PASS (>= threshold passes);
 *   4. an empty-shell package (type-only files, no coverable statements)
 *      -> skipped, never a failure;
 *   5. a package without configured thresholds -> reported, not gated;
 *   6. every package row always carries BOTH percentages (the report
 *      requirement), even when a metric is not gated.
 * Writes the assertion log to tests/artifacts/coverage-gate-check.json.
 * Exit 0 = all assertions green; 1 = failure; 2 = crash.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyCoverageThresholds } from "./coverage-gate.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const log = { cases: [] };

function fileRow(linesCovered, linesTotal, branchesCovered, branchesTotal) {
  return {
    lines: { total: linesTotal, covered: linesCovered, pct: linesTotal === 0 ? 0 : (linesCovered / linesTotal) * 100 },
    branches: { total: branchesTotal, covered: branchesCovered, pct: branchesTotal === 0 ? 0 : (branchesCovered / branchesTotal) * 100 },
    functions: { total: linesTotal, covered: linesCovered, pct: linesTotal === 0 ? 0 : (linesCovered / linesTotal) * 100 },
    statements: { total: linesTotal, covered: linesCovered, pct: linesTotal === 0 ? 0 : (linesCovered / linesTotal) * 100 },
  };
}

const CONFIG = {
  members: ["packages/sim-core", "packages/test-utils"],
  thresholds: {
    default: { lines: null, branches: null },
    packages: {
      "packages/sim-core": { lines: 80, branches: 70 },
    },
  },
};

let failures = 0;
function check(name, ok, detail) {
  log.cases.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

try {
  // 1 — THE ACCEPTANCE CASE: injected low-coverage sample fails 1 of 1
  {
    const summary = {
      "packages/sim-core/src/kernel.ts": fileRow(50, 100, 8, 20),
      total: fileRow(50, 100, 8, 20),
    };
    const gate = applyCoverageThresholds(summary, CONFIG);
    const row = gate.rows.find((r) => r.package === "packages/sim-core");
    const ok = !gate.ok
      && row?.failures.length === 2
      && row?.failures.some((f) => f.metric === "lines" && f.actual === 50 && f.threshold === 80)
      && row?.failures.some((f) => f.metric === "branches" && f.actual === 40 && f.threshold === 70);
    check("injected low-coverage sample fails the gate (1 of 1)", ok, row ? `lines=${row.linesPct}% branches=${row.branchesPct}% failures=${row.failures.length}` : "row missing");
  }

  // 2 — clean sample passes
  {
    const summary = {
      "packages/sim-core/src/kernel.ts": fileRow(100, 100, 20, 20),
      total: fileRow(100, 100, 20, 20),
    };
    const gate = applyCoverageThresholds(summary, CONFIG);
    check("clean 100/100 sample passes", gate.ok && gate.rows.length === 1);
  }

  // 3 — boundary: exactly at the threshold passes (>= semantics)
  {
    const summary = {
      "packages/sim-core/src/kernel.ts": fileRow(80, 100, 14, 20),
      total: fileRow(80, 100, 14, 20),
    };
    const gate = applyCoverageThresholds(summary, CONFIG);
    const row = gate.rows[0];
    check("boundary 80.0/70.0 passes (>= threshold)", gate.ok && row?.linesPct === 80 && row?.branchesPct === 70);
  }

  // 4 — empty shell (type-only file, 0 statements) is skipped, not failed
  {
    const summary = {
      "packages/sim-core/src/contracts.d.ts-ish.ts": fileRow(0, 0, 0, 0),
      total: fileRow(0, 0, 0, 0),
    };
    const gate = applyCoverageThresholds(summary, CONFIG);
    const row = gate.rows[0];
    check("empty shell package is skipped", gate.ok && row?.skipped === true && row?.failures.length === 0);
  }

  // 5 — ungated package is reported but never fails
  {
    const summary = {
      "packages/test-utils/src/seed.ts": fileRow(1, 100, 0, 10),
      total: fileRow(1, 100, 0, 10),
    };
    const gate = applyCoverageThresholds(summary, CONFIG);
    const row = gate.rows[0];
    check("ungated package reports without failing (default thresholds null)", gate.ok && row?.package === "packages/test-utils" && row?.failures.length === 0);
  }

  // 6 — both percentages always present per row
  {
    const summary = {
      "packages/sim-core/src/a.ts": fileRow(10, 20, 1, 4),
      "packages/sim-core/src/b.ts": fileRow(10, 20, 1, 4),
      total: fileRow(20, 40, 2, 8),
    };
    const gate = applyCoverageThresholds(summary, CONFIG);
    const row = gate.rows[0];
    const ok = gate.rows.every(
      (r) => typeof r.linesPct === "number" && typeof r.branchesPct === "number",
    );
    check("every row carries lines% AND branches% (aggregated across files)", ok && row?.linesPct === 50 && row?.branchesPct === 25 && row?.files === 2);
  }

  mkdirSync(join(ROOT, "tests/artifacts"), { recursive: true });
  writeFileSync(
    join(ROOT, "tests/artifacts/coverage-gate-check.json"),
    JSON.stringify({ suite: "unit-coverage-gate", cases: log.cases, failures }, null, 2) + "\n",
  );

  if (failures > 0) {
    console.error(`COVERAGE GATE TEST: ${failures} assertion(s) failed`);
    process.exit(1);
  }
  console.log("COVERAGE GATE TEST: 6 cases green — injected low-coverage sample fails 1 of 1, clean/boundary/empty/ungated classified correctly");
  process.exit(0);
} catch (error) {
  console.error("COVERAGE GATE TEST CRASHED:", error);
  process.exit(2);
}
