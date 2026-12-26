/**
 * @tst-id TC-0015
 * @tst-layer unit
 * @tst-class C-GOLDEN
 * @tst-evidence UT
 * @tst-requirement WBS-006037
 * @tst-wbs WBS-006037
 * @tst-owner TST
 * @tst-status active
 *
 * Test catalogue generator (WBS-006037 acceptance): lists 50 of 50 sample
 * test files with layer, evidence code and requirement id (0 missing
 * fields); catalogue output matches the 50/50 sample references (the
 * reference table below pins each sample's expected row); malformed
 * samples are reported as named problems, never silently skipped; and the
 * repo's own test files all carry complete headers (anti-drift rule of
 * TST#test-catalogue).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generateCatalog, parseTestMetadata } from "../src/index.ts";
import type { CatalogScenarioClass, TestLayer } from "../src/index.ts";

const LAYERS: TestLayer[] = [
  "unit", "integration", "data-validation", "ai-behaviour", "economic-reconciliation",
  "long-run", "ui-workflows", "save-load", "performance", "user-acceptance",
];
const CLASSES: CatalogScenarioClass[] = [
  "C-REPLAY", "C-GOLDEN", "C-PROPERTY", "C-CHAIN", "C-RECON",
  "C-SAVE", "C-AI", "C-LR", "C-E2E", "C-PERF",
];

/** Deterministically build one sample file source from an index 0..49. */
function sampleSource(index: number): string {
  const layer = LAYERS[index % LAYERS.length];
  const scenarioClass = CLASSES[(index * 3) % CLASSES.length];
  const codes = index % 2 === 0 ? "UT" : "UT,PT";
  const requirement = index % 5 === 0 ? "|P39.02|" : `WBS-0060${20 + (index % 20)}`;
  return [
    "/**",
    ` * @tst-id TC-0${String(100 + index)}`,
    ` * @tst-layer ${layer}`,
    ` * @tst-class ${scenarioClass}`,
    ` * @tst-evidence ${codes}`,
    ` * @tst-requirement ${requirement}`,
    ` * @tst-owner OWNER-${index % 7}`,
    " * @tst-status active",
    " *",
    " * Sample body comment.",
    " */",
    "import { describe } from \"vitest\";",
    `describe("sample ${index}", () => {});`,
    "",
  ].join("\n");
}

function expectedRow(index: number) {
  return {
    testId: `TC-0${100 + index}`,
    layer: LAYERS[index % LAYERS.length],
    scenarioClass: CLASSES[(index * 3) % CLASSES.length],
    evidenceCodes: index % 2 === 0 ? ["UT"] : ["UT", "PT"],
    requirements: [index % 5 === 0 ? "P39.02" : `WBS-0060${20 + (index % 20)}`],
    owner: `OWNER-${index % 7}`,
    status: "active",
  };
}

describe("TC-0015 test catalogue generator (WBS-006037)", () => {
  it("lists 50 of 50 sample test files with layer, evidence code and requirement id — 0 missing fields, output matches the references", () => {
    const files = Array.from({ length: 50 }, (_, index) => ({
      path: `samples/sample-${index}.test.ts`,
      source: sampleSource(index),
    }));
    const catalog = generateCatalog(files);
    expect(catalog.problems).toEqual([]);
    expect(catalog.entries.length).toBe(50);
    expect(catalog.summary.total).toBe(50);
    // entries sorted by id; each matches its pinned reference row
    for (let index = 0; index < 50; index++) {
      const entry = catalog.entries.find((e) => e.testId === `TC-0${100 + index}`);
      expect(entry, `sample ${index} must be listed`).toBeDefined();
      const expected = expectedRow(index);
      expect(entry).toMatchObject({ ...expected, file: `samples/sample-${index}.test.ts` });
      // the three acceptance fields, checked explicitly per entry:
      expect(entry?.layer).toBeTruthy();
      expect(entry?.evidenceCodes.length).toBeGreaterThan(0);
      expect(entry?.requirements.length).toBeGreaterThan(0);
    }
    // summary counts are consistent with the sample design
    expect(catalog.summary.byLayer["unit"]).toBe(5); // 50 / 10 layers
    expect(catalog.summary.byStatus["active"]).toBe(50);
  });

  it("malformed samples are reported with named problems — never silently skipped", () => {
    const files = [
      { path: "bad/no-header.test.ts", source: "import { describe } from \"vitest\";\ndescribe(\"x\", () => {});\n" },
      { path: "bad/bad-id.test.ts", source: sampleSource(0).replace("TC-0100", "test-1") },
      { path: "bad/bad-layer.test.ts", source: sampleSource(1).replace("@tst-layer integration", "@tst-layer miscellaneous") },
      { path: "bad/bad-class.test.ts", source: sampleSource(2).replace("@tst-class C-AI", "@tst-class C-WAT") },
      { path: "bad/bad-code.test.ts", source: sampleSource(3).replace("@tst-evidence UT", "@tst-evidence XX") },
      { path: "bad/bad-status.test.ts", source: sampleSource(4).replace("@tst-status active", "@tst-status done") },
      { path: "bad/bad-requirement.test.ts", source: sampleSource(5).replace(/@tst-requirement .*/, "@tst-requirement chapter-3") },
      { path: "bad/no-owner.test.ts", source: sampleSource(6).replace(/@tst-owner .*/, "@tst-owner ") },
    ];
    const catalog = generateCatalog(files);
    expect(catalog.entries.length).toBe(0);
    expect(catalog.problems.map((p) => p.kind)).toEqual([
      "missing-header",
      "bad-test-id",
      "bad-layer",
      "bad-class",
      "bad-evidence-code",
      "bad-status",
      "missing-field",
      "missing-field",
    ]);
    for (const problem of catalog.problems) {
      expect(problem.file.startsWith("bad/")).toBe(true);
      expect(problem.detail.length).toBeGreaterThan(0);
    }
  });

  it("duplicate test ids are rejected — ids are unique and never recycled", () => {
    const catalog = generateCatalog([
      { path: "a.test.ts", source: sampleSource(10) },
      { path: "b.test.ts", source: sampleSource(10).replace("@tst-owner OWNER-3", "@tst-owner OTHER") },
    ]);
    expect(catalog.entries.length).toBe(1); // first wins, duplicate reported
    expect(catalog.problems.map((p) => p.kind)).toEqual(["duplicate-test-id"]);
    expect(catalog.problems[0]?.detail).toContain("already used by");
  });

  it("parseTestMetadata reads the real header format (block comments with furniture lines)", () => {
    const metadata = parseTestMetadata(sampleSource(0));
    expect(metadata).toEqual({
      testId: "TC-0100",
      layer: "unit",
      scenarioClass: "C-REPLAY",
      evidenceCodes: ["UT"],
      requirements: ["|P39.02|"],
      owner: "OWNER-0",
      status: "active",
    });
    expect(parseTestMetadata("const x = 1;")).toBeNull();
  });

  it("anti-drift: every real test file in the repo carries a complete metadata header (catalogue never drifts from the tests)", () => {
    const packagesRoot = fileURLToPath(new URL("../../../", import.meta.url)); // packages/tools/catalog/tests/ → packages/
    const realFiles: { path: string; source: string }[] = [];
    const roots = [
      join(packagesRoot, "test-utils/tests"),
      join(packagesRoot, "tools/flaky/tests"),
      join(packagesRoot, "tools/evidence/tests"),
      join(packagesRoot, "tools/regression/tests"),
      join(packagesRoot, "tools/catalog/tests"),
    ];
    for (const root of roots) {
      for (const name of readdirSync(root)) {
        if (name.endsWith(".test.ts")) {
          realFiles.push({ path: join(root, name), source: readFileSync(join(root, name), "utf8") });
        }
      }
    }
    expect(realFiles.length).toBeGreaterThanOrEqual(15); // the wave's real suite
    const catalog = generateCatalog(realFiles);
    expect(catalog.problems, "every real test must carry a complete @tst-* header").toEqual([]);
    expect(catalog.entries.length).toBe(realFiles.length);
    const ids = catalog.entries.map((e) => e.testId);
    expect(new Set(ids).size).toBe(ids.length); // TC ids unique across the repo
  });
});
