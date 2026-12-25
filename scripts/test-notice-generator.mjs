#!/usr/bin/env node
/**
 * scripts/test-notice-generator.mjs — unit test for the NOTICE generator
 * (WBS-001051 acceptance: "On a seeded fixture with 3 packages and 1 asset,
 * output has 4 entries; missing licence field makes generator exit non-zero;
 * 0 entries without licence").
 *
 *   1. seeded fixture (3 packages + 1 asset) -> NOTICE has exactly 4 entries;
 *   2. every entry carries a licence (0 without);
 *   3. a fixture with one missing licence field -> generator exits non-zero
 *      and writes NO file;
 *   4. reproducibility (LIC-002): two runs over the same fixture produce
 *      byte-identical output.
 * Writes the log to tests/artifacts/notice-generator-check.json.
 * Exit 0 = generator verified; 1 = failure; 2 = crash.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const GEN = join(ROOT, "tools/notice/generate-notice.mjs");
const TMP = join(ROOT, "tests/artifacts/notice-fixture");

const DEPS_OK = [
  { name: "maplibre-gl", version: "6.22.0", licence: "BSD-3-Clause" },
  { name: "react", version: "19.2.9", licence: "MIT" },
  { name: "zustand", version: "5.1.0", licence: "MIT" },
];
const ASSET_OK = [
  { name: "world-boundaries-110m", kind: "data", version: "5.1.1", licence: "CC0-1.0", source: "Natural Earth" },
];
const DEPS_MISSING = [
  { name: "maplibre-gl", version: "6.22.0", licence: "BSD-3-Clause" },
  { name: "mystery-pkg", version: "1.0.0", licence: null },
];

function runGen(depsFile, assetsFile, outFile) {
  const r = spawnSync(process.execPath, [GEN, "--deps", depsFile, "--assets", assetsFile, "--out", outFile], {
    cwd: ROOT, encoding: "utf8", timeout: 120_000,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

try {
  mkdirSync(TMP, { recursive: true });
  const depsOk = join(TMP, "deps-ok.json");
  const assetsOk = join(TMP, "assets-ok.json");
  const depsMissing = join(TMP, "deps-missing.json");
  const outA = join(TMP, "NOTICE.a");
  const outB = join(TMP, "NOTICE.b");
  const outMissing = join(TMP, "NOTICE.missing");
  writeFileSync(depsOk, JSON.stringify(DEPS_OK));
  writeFileSync(assetsOk, JSON.stringify(ASSET_OK));
  writeFileSync(depsMissing, JSON.stringify(DEPS_MISSING));

  const log = { ranAt: new Date().toISOString(), checks: [] };
  let failures = 0;
  const check = (name, ok, detail) => { log.checks.push({ name, ok, detail }); if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };

  // 1+2: seeded fixture -> 4 entries, all with licence
  const runA = runGen(depsOk, assetsOk, outA);
  const body = existsSync(outA) ? readFileSync(outA, "utf8") : "";
  const entryLines = body.split("\n").filter((l) => /^\[(dependency|data|asset)\]/.test(l));
  const withoutLicence = entryLines.filter((l) => !/—\s+\S+/.test(l));
  check("seeded fixture (3 packages + 1 asset) produces exactly 4 entries", runA.status === 0 && entryLines.length === 4, `exit ${runA.status}, entries ${entryLines.length}`);
  check("0 entries without licence", withoutLicence.length === 0, `${withoutLicence.length} without`);

  // 3: missing licence -> non-zero, no file written
  const runMissing = runGen(depsMissing, assetsOk, outMissing);
  check("missing licence field -> generator exits non-zero", runMissing.status === 1, `exit ${runMissing.status}`);
  check("missing licence -> no NOTICE file written", !existsSync(outMissing));

  // 4: reproducibility (LIC-002)
  const runB = runGen(depsOk, assetsOk, outB);
  const hashA = createHash("sha256").update(readFileSync(outA)).digest("hex");
  const hashB = createHash("sha256").update(readFileSync(outB)).digest("hex");
  check("reproducible output (LIC-002): two runs byte-identical", runB.status === 0 && hashA === hashB, `sha256 ${hashA.slice(0, 12)} vs ${hashB.slice(0, 12)}`);

  writeFileSync(join(ROOT, "tests/artifacts/notice-generator-check.json"), JSON.stringify(log, null, 2) + "\n");
  if (failures > 0) { console.error(`NOTICE GENERATOR TEST: ${failures} check(s) failed`); process.exit(1); }
  console.log("NOTICE GENERATOR TEST: 4 entries + licence-complete + fail-on-missing + reproducible — PASS");
  process.exit(0);
} catch (e) {
  rmSync(TMP, { recursive: true, force: true });
  console.error("NOTICE GENERATOR TEST CRASHED:", e);
  process.exit(2);
}
