#!/usr/bin/env node
/**
 * scripts/unit-test-fast.mjs — end-to-end proof of the fast test stage gate
 * (WBS-006030 acceptance: "fails the build on 100 percent of injected red
 * tests (0 ignored)" and the budget enforcement).
 *
 * Builds throwaway vitest configs in a temp dir (never touching the repo
 * tree) and runs scripts/run-fast-tests.mjs against them:
 *   case 1: SEEDED RED suite (10 red test files, 1 test each)  -> exit != 0
 *           for 10 of 10 injected red files — 0 ignored;
 *   case 2: green suite                                         -> exit 0;
 *   case 3: green suite under an absurdly small budget           -> exit != 0
 *           (budget breach fails the stage even when tests are green).
 * Writes the run log to tests/artifacts/test-fast-check.json.
 * Exit 0 = gate proven; 1 = failure; 2 = crash.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RUNNER = join(ROOT, "scripts/run-fast-tests.mjs");
const log = { cases: [] };

let failures = 0;
function check(name, ok, detail) {
  log.cases.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

function buildSuite(kind) {
  // inside node_modules (gitignored): "vitest" resolves from here on every
  // walk-up, and the suite never touches the tracked tree
  const dir = join(ROOT, "node_modules", ".tmp-fast-check", `${kind}-${process.pid}-${Math.floor(performance.now() * 1000)}`);
  const testsDir = join(dir, "tests");
  mkdirSync(testsDir, { recursive: true });
  const red = kind.startsWith("red");
  writeFileSync(
    join(dir, "vitest.config.ts"),
    [
      'import { fileURLToPath } from "node:url";',
      "export default {",
      "  // anchor the suite to this throwaway dir, not the runner's cwd",
      "  root: fileURLToPath(new URL(\".\", import.meta.url)),",
      '  test: { include: ["tests/**/*.test.ts"], reporters: ["default"], timeout: 10_000 },',
      "};",
      "",
    ].join("\n"),
  );
  const files = [];
  const count = kind === "red-many" ? 10 : 1;
  for (let i = 0; i < count; i++) {
    const file = join(testsDir, `case-${i}.test.ts`);
    writeFileSync(
      file,
      [
        'import { describe, expect, it } from "vitest";',
        `describe("seeded ${kind} ${i}", () => {`,
        '  it("must be counted by the gate", () => {',
        red
          ? `    expect(${i}).toBe(-1); // injected red test`
          : `    expect(${i}).toBe(${i}); // green`,
        "  });",
        "});",
        "",
      ].join("\n"),
    );
    files.push(file);
  }
  return { dir, config: join(dir, "vitest.config.ts"), files };
}

function runStage(args) {
  const run = spawnSync(process.execPath, [RUNNER, ...args], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
  });
  return { status: run.status ?? 2, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

try {
  // case 1 — 10 of 10 injected red tests fail the stage (0 ignored)
  {
    let redCaught = 0;
    const statuses = [];
    for (let i = 0; i < 10; i++) {
      // a fresh suite with exactly ONE red test file (the i-th injection)
      const suite = buildSuite("red");
      const run = runStage(["--config", suite.config]);
      statuses.push(run.status);
      if (run.status !== 0) redCaught += 1;
      rmSync(suite.dir, { recursive: true, force: true });
    }
    check(
      "10 of 10 injected red suites fail the stage (0 ignored)",
      redCaught === 10,
      `failures=${redCaught}/10, exit codes=[${statuses.join(",")}]`,
    );
  }

  // case 2 — a green suite passes within the default budget
  {
    const suite = buildSuite("green");
    const run = runStage(["--config", suite.config]);
    check("green suite passes within the budget", run.status === 0, `exit=${run.status}`);
    rmSync(suite.dir, { recursive: true, force: true });
  }

  // case 3 — budget breach fails the stage even when green
  {
    const suite = buildSuite("green");
    const run = runStage(["--config", suite.config, "--budget-minutes", "0.000001"]);
    const breached = run.status !== 0 && (run.stderr + run.stdout).includes("BUDGET BREACH");
    check("green suite under a 0.000001-minute budget fails with BUDGET BREACH", breached, `exit=${run.status}`);
    rmSync(suite.dir, { recursive: true, force: true });
  }

  mkdirSync(join(ROOT, "tests/artifacts"), { recursive: true });
  writeFileSync(
    join(ROOT, "tests/artifacts/test-fast-check.json"),
    JSON.stringify({ suite: "unit-test-fast", cases: log.cases, failures }, null, 2) + "\n",
  );

  if (failures > 0) {
    console.error(`FAST STAGE TEST: ${failures} case(s) failed`);
    process.exit(1);
  }
  console.log("FAST STAGE TEST: 10/10 injected red tests fail the stage, green passes, budget breach fails — PASS");
  process.exit(0);
} catch (error) {
  console.error("FAST STAGE TEST CRASHED:", error);
  process.exit(2);
}
