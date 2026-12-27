/**
 * @tst-id TC-0083
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034040
 * @tst-wbs WBS-034040
 * @tst-owner AIC
 * @tst-status active
 *
 * The no-world-read lint rule + mutation test (WBS-034040 acceptance):
 *  - the rule (farmandeh/no-world-read-in-ai, wired into the CI lint
 *    stage via eslint.config.js for src/ai + the fixture scope) FAILS
 *    100% of the 5 seeded forbidden imports (raw SoA, entity registry,
 *    truth ledger, modifier engine, raw KNW store);
 *  - the rule is ACTIVE for the product tree: a virtual src/ai file
 *    carrying a banned import reports through lintText under a real
 *    src/ai path (the CI lint stage configuration proof);
 *  - 0 violations in the current ai/ tree: the whole src/ai product
 *    tree lints clean — which also proves 0 uses of Math.random in ai/
 *    (LINT-DET-RAND fires on any use inside sim-core — WBS-034036's
 *    lint-clean acceptance);
 *  - the mutation fixtures stay OUT of the product lint run (globally
 *    ignored — they are test inputs, exactly the WBS-002034 pattern).
 */
import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
// packages/sim-core/tests/ai -> the repo root (the eslint config's cwd)
const ROOT = join(HERE, "..", "..", "..", "..");
const FIXTURE_DIR = join(ROOT, "packages/sim-core/fixtures/lint");
const AI_SRC = join(ROOT, "packages/sim-core/src/ai");

/** The 5 seeded forbidden imports (one banned module family each). */
const MUTATION_FIXTURES = [
  "ai-world-read-01-soa.fixture.ts",
  "ai-world-read-02-registry.fixture.ts",
  "ai-world-read-03-ledger.fixture.ts",
  "ai-world-read-04-modifiers.fixture.ts",
  "ai-world-read-05-knw-store.fixture.ts",
] as const;

/** Shared lint engines (lazy — one cold start each, warm config cache). */
let withIgnored: ESLint | undefined;
let productWay: ESLint | undefined;
function eslintIncludingIgnored(): ESLint {
  withIgnored ??= new ESLint({ cwd: ROOT, ignore: false });
  return withIgnored;
}
function eslintProductWay(): ESLint {
  productWay ??= new ESLint({ cwd: ROOT });
  return productWay;
}

/** Every .ts file of the src/ai product tree (subdirectories included). */
function aiTreeFiles(): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(AI_SRC, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      for (const sub of readdirSync(join(AI_SRC, entry.name))) {
        if (sub.endsWith(".ts")) files.push(join(AI_SRC, entry.name, sub));
      }
    } else if (entry.name.endsWith(".ts")) {
      files.push(join(AI_SRC, entry.name));
    }
  }
  return files;
}

describe("TC-0083 no-world-read lint rule + mutation test (WBS-034040)", () => {
  it("fails 100% of the 5 seeded forbidden imports with the tagged rule error", async () => {
    const eslint = eslintIncludingIgnored();
    let fired = 0;
    for (const fixture of MUTATION_FIXTURES) {
      const results = await eslint.lintFiles([join(FIXTURE_DIR, fixture)]);
      expect(results).toHaveLength(1);
      const messages = (results[0]?.messages ?? []).filter((m) => m.severity === 2);
      const tagged = messages.filter((m) => m.ruleId === "farmandeh/no-world-read-in-ai" && m.message.includes("LINT-AIC-WORLD-READ"));
      expect(tagged.length, `${fixture} must fire farmandeh/no-world-read-in-ai`).toBeGreaterThanOrEqual(1);
      fired++;
    }
    expect(fired).toBe(5); // 5 of 5 = 100%
  }, 120_000);

  it("is active for the product tree: a virtual src/ai probe file reports", async () => {
    const results = await eslintIncludingIgnored().lintText(
      'import { SoaStore } from "../../kernel/soa.ts";\nexport const probe = typeof SoaStore;\n',
      { filePath: join(AI_SRC, "rng", "__lint-probe__.ts") },
    );
    const tagged = (results[0]?.messages ?? []).filter(
      (m) => m.ruleId === "farmandeh/no-world-read-in-ai" && m.message.includes("LINT-AIC-WORLD-READ"),
    );
    expect(tagged.length).toBeGreaterThanOrEqual(1); // the CI lint step runs this rule over src/ai
  }, 120_000);

  it("shows 0 violations in the current ai/ tree (and 0 Math.random uses)", async () => {
    const files = aiTreeFiles();
    expect(files.length).toBeGreaterThanOrEqual(14); // 8 schema + save + the 5 new block modules
    const results = await eslintIncludingIgnored().lintFiles(files);
    const errors = results.flatMap((r) => r.messages.filter((m) => m.severity === 2));
    expect(errors).toEqual([]); // 0 violations — includes 0 Math.random (LINT-DET-RAND) and 0 world reads
  }, 120_000);

  it("keeps the mutation fixtures out of the product lint run (ignored test inputs)", async () => {
    // the product lint stage runs `eslint .` — the fixtures match the
    // globalIgnores pattern; passing one explicitly produces only the
    // ignored warning, never lint errors
    const results = await eslintProductWay().lintFiles([join(FIXTURE_DIR, "ai-world-read-01-soa.fixture.ts")]);
    expect(results).toHaveLength(1);
    const messages = results[0]?.messages ?? [];
    expect(messages.filter((m) => m.severity === 2)).toHaveLength(0); // 0 errors reach the product run
    expect(messages.some((m) => m.message.includes("ignored"))).toBe(true); // ignored, exactly like `eslint .`
  }, 120_000);
});
