#!/usr/bin/env node
/**
 * scripts/run-fast-tests.mjs — fast test stage runner (WBS-006030).
 *
 * Runs the UT + PT suites per the stage definition in
 * build/ci/test-fast.yml and ENFORCES the time budget:
 *   - any red test            -> non-zero exit (vitest exit code, 0 ignored);
 *   - budget breach           -> non-zero exit even when all tests are green;
 *   - writes the run record   -> tests/artifacts/fast-test-run.json (LG).
 *
 * Usage:
 *   node scripts/run-fast-tests.mjs [--config <vitest.config.ts>]
 *                                   [--budget-minutes <n>]
 * Overrides exist so scripts/unit-test-fast.mjs can prove the gate on
 * seeded red / green / slow suites (the default config and budget come
 * from the stage definition file and are what CI uses).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STAGE_DEF = join(ROOT, "build/ci/test-fast.yml");

function fail(message) {
  console.error(`fast-test: ${message}`);
  process.exit(2);
}

// ---- parse the flat stage definition (no YAML dependency) ----------------
function parseStageDefinition(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const stripped = line.trim();
    if (stripped === "" || stripped.startsWith("#")) continue;
    const match = stripped.match(/^([a-z_]+):\s*(.+)$/);
    if (!match) fail(`unparsable line in stage definition: "${stripped}"`);
    const [, key, value] = match;
    if (!key || !value) fail(`unparsable line in stage definition: "${stripped}"`);
    out[key] = value.trim();
  }
  return out;
}

if (!existsSync(STAGE_DEF)) fail(`missing stage definition: ${STAGE_DEF}`);
const stage = parseStageDefinition(readFileSync(STAGE_DEF, "utf8"));
if (stage.stage !== "fast-test") fail(`stage definition is for "${stage.stage}", expected "fast-test"`);
if (stage.fail_on !== "any-red-test") fail(`unsupported fail_on policy: ${stage.fail_on}`);
const defaultBudgetMinutes = Number.parseFloat(stage.budget_minutes);
if (!Number.isFinite(defaultBudgetMinutes) || defaultBudgetMinutes <= 0) {
  fail(`budget_minutes must be a positive number, got ${stage.budget_minutes}`);
}

// ---- CLI overrides ---------------------------------------------------------
const argv = process.argv.slice(2);
function argValue(flag) {
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  if (value === undefined) fail(`${flag} needs a value`);
  return value;
}
const configOverride = argValue("--config");
const budgetOverride = argValue("--budget-minutes");
const budgetMinutes = budgetOverride !== undefined ? Number.parseFloat(budgetOverride) : defaultBudgetMinutes;
if (!Number.isFinite(budgetMinutes) || budgetMinutes <= 0) {
  fail(`budget must be a positive number of minutes, got ${budgetOverride}`);
}
const vitestConfig = configOverride ?? "packages/test-utils/vitest.config.ts";
const vitestConfigPath = isAbsolute(vitestConfig) ? vitestConfig : join(ROOT, vitestConfig);
if (!existsSync(vitestConfigPath)) fail(`vitest config not found: ${vitestConfig}`);

// ---- run the suites, budgeted ----------------------------------------------
const startedAt = Date.now();
const run = spawnSync("./node_modules/.bin/vitest", ["run", "--config", vitestConfigPath], {
  cwd: ROOT,
  stdio: ["ignore", "inherit", "inherit"],
});
const durationMs = Date.now() - startedAt;
const testExit = run.status ?? 2;
const budgetMs = budgetMinutes * 60_000;
const withinBudget = durationMs <= budgetMs;

// ---- run record (LG artifact) ----------------------------------------------
const record = {
  stage: "fast-test",
  command: `vitest run --config ${vitestConfig}`,
  include: stage.include,
  exitCode: testExit,
  durationMs,
  budgetMinutes,
  withinBudget,
  verdict: testExit === 0 && withinBudget ? "PASS" : "FAIL",
  failureReasons: [
    ...(testExit === 0 ? [] : [`red tests (exit ${testExit}) — fail_on: any-red-test, 0 ignored`]),
    ...(withinBudget ? [] : [`budget breach: ${durationMs}ms > ${budgetMs}ms (${budgetMinutes} min)`]),
  ],
};
const artifactDir = join(ROOT, "tests/artifacts");
mkdirSync(artifactDir, { recursive: true });
writeFileSync(join(artifactDir, "fast-test-run.json"), JSON.stringify(record, null, 2) + "\n");

console.log(`fast-test: exit=${testExit} duration=${(durationMs / 1000).toFixed(1)}s budget=${budgetMinutes}min verdict=${record.verdict}`);
if (testExit !== 0) process.exit(testExit === -1 ? 2 : testExit);
if (!withinBudget) {
  console.error(`fast-test: BUDGET BREACH — the stage exceeded its ${budgetMinutes}-minute budget; a slow suite is a red suite`);
  process.exit(1);
}
process.exit(0);
