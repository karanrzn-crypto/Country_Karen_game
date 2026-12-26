#!/usr/bin/env node
/**
 * scripts/unit-kernel-report.mjs — committed kernel system-report checker
 * (WBS-002045, P04 wave 5; runs inside the verify "unit" stage).
 *
 * Validates that tests/kernel/system-report.json — the WBS-002045 evidence
 * artifact — is present, internally consistent and complete:
 *   1. the report exists and parses;
 *   2. verdict is PASS with acceptance failures === 0 and skipped === 0;
 *   3. task coverage is 100 percent (30/30 P04 KRN tasks, all COMPLETED &
 *      VERIFIED) and the id set equals the KRN P04 set of the plan
 *      (docs/plan/wbs_all.json) — no silent drift;
 *   4. every evidence artifact the report names exists on disk;
 *   5. the raw vitest evidence (tests/artifacts/kernel-system-vitest.json)
 *      exists and its totals match the report's suite block.
 *
 * Regenerate with: node scripts/run-kernel-system.mjs
 * Exit 0 = report valid; non-zero = the evidence anchor is broken.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(HERE, "..");
const REPORT = join(ROOT, "tests/kernel/system-report.json");
const RAW = join(ROOT, "tests/artifacts/kernel-system-vitest.json");
const WBS_JSON = join(ROOT, "docs/plan/wbs_all.json");

const problems = [];
function check(condition, message) {
  if (!condition) problems.push(message);
}

if (!existsSync(REPORT)) {
  console.error("unit-kernel-report: tests/kernel/system-report.json is missing — run: node scripts/run-kernel-system.mjs");
  process.exit(1);
}

let report;
try {
  report = JSON.parse(readFileSync(REPORT, "utf8"));
} catch (e) {
  console.error(`unit-kernel-report: the report does not parse as JSON: ${e.message}`);
  process.exit(1);
}

// ---- 2. verdict + acceptance invariants
check(report.task === "WBS-002045", `report.task must be WBS-002045, got ${JSON.stringify(report.task)}`);
check(report.verdict === "PASS", `report.verdict must be PASS, got ${JSON.stringify(report.verdict)}`);
check(report.acceptance?.failures === 0, "acceptance.failures must be 0");
check(report.acceptance?.skipped === 0, "acceptance.skipped must be 0 (a skipped kernel test hides a regression)");
check(report.acceptance?.seeds?.replaySeeds === 200, "acceptance.seeds.replaySeeds must be 200 (the frozen replay plan)");
check(report.suite?.failures === 0, "suite.failures must be 0");
check(report.suite?.skipped === 0, "suite.skipped must be 0");
check(report.suite?.tests > 0, "suite.tests must be positive");
check(report.suite?.testFiles > 0, "suite.testFiles must be positive");

// ---- 3. task coverage: 30/30, all verified, id set == plan
const tasks = Array.isArray(report.tasks) ? report.tasks : [];
check(tasks.length === 30, `the report must list 30 P04 KRN tasks, got ${tasks.length}`);
check(report.taskCoverage?.total === 30 && report.taskCoverage?.completed === 30 && report.taskCoverage?.percent === 100, "taskCoverage must be 30/30 = 100 percent");
for (const t of tasks) {
  check(t.status === "COMPLETED & VERIFIED", `${t.wbs}: status must be COMPLETED & VERIFIED, got ${JSON.stringify(t.status)}`);
  check(typeof t.wbs === "string" && /^WBS-0020(1[6-9]|2[0-9]|3[0-9]|4[0-5])$/.test(t.wbs), `${JSON.stringify(t.wbs)}: not a P04 KRN WBS id`);
}
const wbsAll = JSON.parse(readFileSync(WBS_JSON, "utf8"));
const planIds = new Set(wbsAll.filter((t) => t.System === "KRN" && t.Phase === "P04").map((t) => t.WBS));
const reportIds = new Set(tasks.map((t) => t.wbs));
for (const id of planIds) check(reportIds.has(id), `plan task ${id} missing from the report`);
for (const id of reportIds) check(planIds.has(id), `report lists ${id} which is not a P04 KRN plan task`);

// ---- 4. evidence artifacts exist
for (const t of tasks) {
  if (t.evidence === "tests/kernel/system-report.json") continue; // self
  const inTests = join(ROOT, "packages/sim-core/tests", t.evidence);
  const atRoot = join(ROOT, t.evidence);
  check(existsSync(inTests) || existsSync(atRoot), `${t.wbs}: evidence artifact not found: ${t.evidence}`);
}

// ---- 5. raw vitest evidence present + totals agree
if (!existsSync(RAW)) {
  problems.push("tests/artifacts/kernel-system-vitest.json (raw suite evidence) is missing — rerun scripts/run-kernel-system.mjs");
} else {
  try {
    const raw = JSON.parse(readFileSync(RAW, "utf8"));
    check(raw.numFailedTests === 0, "raw vitest evidence has failing tests");
    check((raw.numPendingTests ?? 0) + (raw.numTodoTests ?? 0) === 0, "raw vitest evidence has skipped/todo tests");
    check(raw.numTotalTests === report.suite.tests, `raw vitest total (${raw.numTotalTests}) != report suite.tests (${report.suite.tests}) — regenerate the report`);
    check(raw.testResults?.length === report.suite.testFiles, `raw vitest file count (${raw.testResults?.length}) != report suite.testFiles (${report.suite.testFiles}) — regenerate the report`);
  } catch (e) {
    problems.push(`raw vitest evidence does not parse: ${e.message}`);
  }
}

if (problems.length > 0) {
  console.error("unit-kernel-report: FAILED");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`unit-kernel-report: OK — PASS verdict, 0 failures / 0 skipped, 30/30 P04 KRN tasks, evidence present, raw totals agree (${report.suite.tests} tests / ${report.suite.testFiles} files)`);
