// بستهٔ شواهد اعتبارسنجی سناریو (SCN-009) — خروجی: docs/evidence/scenario-report.json
import { newGame } from "./engine";
import { validateScenario, PROVENANCE, MISSING_DATA_POLICY } from "./scenarioValidate";
import { runSimTests } from "./sim/tests";
import { writeFileSync, mkdirSync, readFileSync } from "fs";
import { createHash } from "crypto";

const s = newGame("IRN", 20251220);
const rep = validateScenario(s);
const tests = runSimTests();
const report = {
  generatedAt: new Date().toISOString(),
  scenario: rep.scenario,
  seed: rep.seed,
  saveVersion: s.saveVersion,
  countries: Object.keys(s.countries).length,
  provinces: Object.values(s.provinces).reduce((a, p) => a + p.length, 0),
  wars: s.wars.length,
  validation: { passed: rep.passed, total: rep.total, errors: rep.errors, warnings: rep.warnings },
  provenance: PROVENANCE,
  missingDataPolicy: MISSING_DATA_POLICY,
  simTests: { pass: tests.filter(t => t.ok).length, total: tests.length, results: tests },
  worldJsonSha256: (() => {
    try { return createHash("sha256").update(readWorldJson()).digest("hex"); } catch { return "unavailable"; }
  })(),
};
function readWorldJson(): string {
  try { return readFileSync("public/world.json", "utf8"); } catch { try { return readFileSync("game/public/world.json", "utf8"); } catch { return ""; } }
}
mkdirSync("docs/evidence", { recursive: true });
writeFileSync("docs/evidence/scenario-report.json", JSON.stringify(report, null, 1));
console.log("evidence pack written:", rep.passed + "/" + rep.total, "rules passed,", report.simTests.pass + "/" + report.simTests.total, "sim tests passed");
process.exit(rep.errors.length === 0 && report.simTests.pass === report.simTests.total ? 0 : 1);
